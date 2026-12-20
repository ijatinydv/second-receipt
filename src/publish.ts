import { execFile } from 'node:child_process';
import { parseProposal } from './candidate.js';
const REPOSITORY = 'ijatinydv/second-receipt';
const executable = process.platform === 'win32' ? 'C:\\Program Files\\GitHub CLI\\gh.exe' : '/usr/bin/gh';
const MAIN_REF = `repos/${REPOSITORY}/git/ref/heads/main`;
const BRANCH_PATTERN = /^second-receipt\/[a-z0-9-]+$/;
const SHA_PATTERN = /^[a-fA-F0-9]{40}$/;

interface GitRef { object: { sha: string } }
interface GitCommit { sha: string; parents: Array<{ sha: string }>; tree: { sha: string } }
interface GitTree { truncated: boolean; tree: Array<{ path: string; type: string; sha: string; mode: string }> }
interface PullRequest {
  number: number;
  html_url: string;
  state: string;
  draft: boolean;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string };
}

async function gh<T>(endpoint: string, method = 'GET', input?: unknown): Promise<T> {
      const args = ['api', '--hostname','github.com', endpoint, '-X', method];
      if (input !== undefined) args.push('--input', '-');
      const result = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
        const child = execFile(executable, args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
          if (error) reject(new Error(`gh api failed: ${stderr.trim() || error.message}`));
          else resolve({ stdout, stderr });
        });
        child.stdin?.on('error',reject).end(input === undefined ? undefined : JSON.stringify(input));
      });
      return result.stdout.trim() ? JSON.parse(result.stdout) as T : undefined as T;
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && /HTTP 404|Not Found| 404\b/i.test(error.message);
}

async function getRef(branch: string): Promise<GitRef | undefined> {
  try { return await gh<GitRef>(`repos/${REPOSITORY}/git/ref/heads/${branch}`); }
  catch (error) { if (isNotFound(error)) return undefined; throw error; }
}

async function getCommit(sha: string): Promise<GitCommit> {
  return gh<GitCommit>(`repos/${REPOSITORY}/git/commits/${sha}`);
}

async function isAllowedHead(head: string, base: string, source: string): Promise<boolean> {
  if (head === base) return true;
  const commit = await getCommit(head);
  if (commit.parents.length !== 1 || commit.parents[0]?.sha !== base) return false;
  const parent = await getCommit(base);
  const [parentTree, headTree] = await Promise.all([
    gh<GitTree>(`repos/${REPOSITORY}/git/trees/${parent.tree.sha}?recursive=1`),
    gh<GitTree>(`repos/${REPOSITORY}/git/trees/${commit.tree.sha}?recursive=1`),
  ]);
  if (parentTree.truncated || headTree.truncated) return false;
  const before = new Map(parentTree.tree.map(entry => [entry.path, entry]));
  const after = new Map(headTree.tree.map(entry => [entry.path, entry]));
  const changed = new Set([...before.keys(), ...after.keys()]);
  if (before.has('src/proposal.ts') || after.get('src/proposal.ts')?.mode !== '100644') return false;
  changed.delete('src'); // directory hash changes with its new child
  for (const path of [...changed]) {
    const a = before.get(path); const b = after.get(path);
    if (a?.sha === b?.sha && a?.mode === b?.mode && a?.type === b?.type) changed.delete(path);
  }
  if (changed.size !== 1 || !changed.has('src/proposal.ts')) return false;
  const file = await gh<{ content: string; encoding: string }>(`repos/${REPOSITORY}/contents/src/proposal.ts?ref=${head}`);
  return file.encoding === 'base64' && Buffer.from(file.content.replace(/\n/g, ''), 'base64').toString('utf8') === source;
}

export async function reviseDraft(branch: string, previous: string, source: string) {
  parseProposal(source);
  if (!BRANCH_PATTERN.test(branch) || !SHA_PATTERN.test(previous)) throw new Error('Invalid revision target');
  const pr = await findExistingPullRequest(branch);
  if (!pr) throw new Error('No open draft');
  if (pr.head.sha !== previous) {
    const commit = await getCommit(pr.head.sha);
    const file = await gh<{content:string}>(`repos/${REPOSITORY}/contents/src/proposal.ts?ref=${pr.head.sha}`);
    const changes = await gh<{files:{filename:string}[]}>(`repos/${REPOSITORY}/commits/${pr.head.sha}`);
    if (commit.parents.length !== 1 || commit.parents[0]?.sha !== previous ||
        changes.files.length !== 1 || changes.files[0]?.filename !== 'src/proposal.ts' ||
        Buffer.from(file.content,'base64').toString() !== source) throw new Error('Draft changed externally');
    return pr.head.sha;
  }
  const url = `repos/${REPOSITORY}/contents/src/proposal.ts`;
  const file = await gh<{sha:string}>(url + '?ref=' + previous);
  const result = await gh<{commit: GitCommit}>(url,'PUT',{
    branch, sha:file.sha, message:'Revise the scoped migration after Sonar review',
    content:Buffer.from(source).toString('base64'),
  });
  if (result.commit.parents[0]?.sha !== previous) throw new Error('Concurrent branch update');
  return result.commit.sha;
}

async function findExistingPullRequest(branch: string): Promise<PullRequest | undefined> {
  const requests = await gh<PullRequest[]>(`repos/${REPOSITORY}/pulls?state=all&head=ijatinydv:${branch}`);
  const matching = requests.filter(pr => pr.head.ref === branch);
  if (!matching.length) return undefined;
  if (matching.length !== 1) throw new Error('Ambiguous pull requests for branch');
  const pr = matching[0]!;
  if (pr.state !== 'open' || !pr.draft || pr.head.repo?.full_name !== REPOSITORY || pr.base.ref !== 'main') {
    throw new Error('Existing pull request is closed, non-draft, forked, or targets a different base');
  }
  return pr;
}

export async function publishDraft(base: string, branch: string, source: string, body: string): Promise<{ number: number; url: string; sha: string }> {
  if (!SHA_PATTERN.test(base)) throw new TypeError('base must be a 40-character hexadecimal SHA');
  if (!BRANCH_PATTERN.test(branch)) throw new TypeError('invalid branch name');
  if (typeof source !== 'string' || typeof body !== 'string') throw new TypeError('source and body must be strings');

  parseProposal(source);
  const main = await gh<GitRef>(MAIN_REF);
  if (main.object.sha.toLowerCase() !== base.toLowerCase()) throw new Error('base is not the latest main commit');

  let ref = await getRef(branch);
  if (!ref) {
    try {
      await gh(`repos/${REPOSITORY}/git/refs`, 'POST', { ref: `refs/heads/${branch}`, sha: base });
    } catch (error) {
      // A competing invocation may have created the ref; always inspect its resulting value.
      ref = await getRef(branch);
      if (!ref) throw error;
    }
    ref ??= await getRef(branch);
  }
  if (!ref) throw new Error('branch ref was not created');
  if (!(await isAllowedHead(ref.object.sha, base, source))) throw new Error('branch has diverged or proposal content does not match');

  let commitSha = ref.object.sha;
  if (commitSha === base) {
    const result = await gh<{ commit: { sha: string } }>(`repos/${REPOSITORY}/contents/src/proposal.ts`, 'PUT', {
      message: 'Enforce merchant-scoped refund uniqueness in the synthetic candidate', content: Buffer.from(source, 'utf8').toString('base64'), branch,
    });
    commitSha = result.commit.sha;
    if (!(await isAllowedHead(commitSha,base,source))) throw new Error('Unexpected commit contents');
  }
  const currentRef = await getRef(branch);
  if (!currentRef || currentRef.object.sha !== commitSha) throw new Error('branch head changed while publishing');

  const existing = await findExistingPullRequest(branch);
  if (existing) {
    if (existing.head.sha !== commitSha) throw new Error('existing pull request head does not match published commit');
    return { number: existing.number, url: existing.html_url, sha: commitSha };
  }
  const created = await gh<PullRequest>(`repos/${REPOSITORY}/pulls`, 'POST', {
    title: 'Prevent duplicate partial refunds in the synthetic SQLite candidate', head: branch, base: 'main', body, draft: true,
  });
  if (created.state !== 'open' || !created.draft || created.head.repo?.full_name !== REPOSITORY || created.base.ref !== 'main' || created.head.sha !== commitSha) {
    throw new Error('created pull request did not satisfy draft repository/head constraints');
  }
  const confirmed = await getRef(branch);
  if (!confirmed || confirmed.object.sha !== commitSha) throw new Error('branch head changed after pull request creation');
  return { number: created.number, url: created.html_url, sha: commitSha };
}
