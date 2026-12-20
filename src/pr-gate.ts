const REPOSITORY = 'ijatinydv/second-receipt';
const SONAR_PROJECT = 'ijatinydv_second-receipt';
const API_BASE = `https://api.github.com/repos/${REPOSITORY}`;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_FINDINGS = 20;
const MAX_RULE_LENGTH = 120;
const MAX_MESSAGE_LENGTH = 500;

interface PullRequestResponse {
  state?: unknown;
  draft?: unknown;
  base?: { ref?: unknown; sha?: string; repo?: { full_name?: unknown } };
  head?: { sha?: unknown; repo?: { full_name?: unknown } };
}

interface CheckRunsResponse {
  check_runs?: Array<{
    name?: unknown;
    head_sha?: unknown;
    status?: unknown;
    conclusion?: unknown;
    app?: { slug?: unknown };
  }>;
}

interface IssuesResponse {
  issues?: Array<{ rule?: unknown; message?: unknown }>;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

function boundedText(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  return value.slice(0, limit);
}

async function readFindings(number: number): Promise<string[]> {
  const params = new URLSearchParams({
    componentKeys: SONAR_PROJECT,
    pullRequest: String(number),
    resolved: 'false',
  });
  try {
    const result = await fetchJson<IssuesResponse>(
      `https://sonarcloud.io/api/issues/search?${params.toString()}`,
    );
    if (!Array.isArray(result.issues)) return [];
    return result.issues.slice(0, MAX_FINDINGS).map((issue) => {
      const rule = boundedText(issue?.rule, MAX_RULE_LENGTH);
      const message = boundedText(issue?.message, MAX_MESSAGE_LENGTH);
      return rule ? `${rule}: ${message}` : message;
    }).filter((finding) => finding.length > 0);
  } catch {
    return [];
  }
}

export async function readPrGate(
  number: number,
  sha: string,
  base?: string,
): Promise<{ status: string; findings: string[] }> {
  if (!Number.isSafeInteger(number) || number <= 0 || !/^[0-9a-f]{40}$/i.test(sha)) {
    return { status: 'STALE', findings: [] };
  }

  try {
    const pr = await fetchJson<PullRequestResponse>(`${API_BASE}/pulls/${number}`);
    const validPr = pr.state === 'open' && pr.draft === true && pr.base?.ref === 'main' &&
      pr.base.repo?.full_name === REPOSITORY && pr.head?.repo?.full_name === REPOSITORY;
    if (!validPr || pr.head?.sha !== sha || (base && pr.base?.sha !== base)) return { status: 'STALE', findings: [] };

    const checks = await fetchJson<CheckRunsResponse>(
      `${API_BASE}/commits/${encodeURIComponent(sha)}/check-runs`,
    );
    const sonar = Array.isArray(checks.check_runs)
      ? checks.check_runs.find((check) => check.name === 'SonarCloud Code Analysis' &&
        check.app?.slug === 'sonarqubecloud' && check.head_sha === sha)
      : undefined;

    if (!sonar) return { status: 'PENDING', findings: [] };
    if (sonar.status !== 'completed') return { status: 'PENDING', findings: [] };
    if (sonar.conclusion === 'success') return { status: 'OK', findings: [] };
    if (sonar.conclusion === null || sonar.conclusion === undefined) {
      return { status: 'PENDING', findings: [] };
    }
    return { status: 'ERROR', findings: await readFindings(number) };
  } catch {
    return { status: 'UNKNOWN', findings: [] };
  }
}
