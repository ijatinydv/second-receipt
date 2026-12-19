import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MAX_SQL_BYTES = 4096;
const VALID_REPAIR = /^CREATE\s+UNIQUE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_[a-z0-9_]{1,60}\s+ON\s+refunds\s*\(\s*merchant_id\s*,\s*refund_id\s*\)\s*;\s*$/i;

export function validateRepair(sql: string): string {
  if (Buffer.byteLength(sql, 'utf8') > MAX_SQL_BYTES || !VALID_REPAIR.test(sql)) {
    throw new TypeError('repair SQL must contain only the approved refunds idempotency index statement');
  }
  return sql.trim();
}

export async function draftRepair(dir: string, evidence: string): Promise<string> {
  const destination = join(dir, 'repair.sql');
  try {
    return validateRepair(await readFile(destination, { encoding: 'utf8', flag: 'r' }));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  const directory = await mkdtemp(join(tmpdir(), 'tirion-repair-'));
  try {
    const prompt = [
      'Create exactly one file, repair.sql, in the current empty workspace using apply_patch. Do not create or modify any other file.',
      'Author one SQLite CREATE UNIQUE INDEX IF NOT EXISTS migration for this defect. End with semicolon. Simple unquoted index name beginning idx_, no comments, no other statements.',
      'This index provides merchant-scoped refund idempotency. A paired insert uses ON CONFLICT(merchant_id,refund_id) DO NOTHING.',
      'The synthetic database schema is refunds(row_id INTEGER PRIMARY KEY, refund_id TEXT, merchant_id TEXT, order_id TEXT, amount_cents INTEGER).',
      'Use the supplied synthetic evidence only to inform this repair; do not execute SQL.',
      `Synthetic evidence:\n${evidence}`,
    ].join('\n\n');
    const windows = process.platform === 'win32';
    const executable = windows
      ? join(process.env.LOCALAPPDATA ?? '', 'Programs', 'tirion', 'tirion.exe')
      : 'tirion';
    await new Promise<void>((resolve, reject) => {
      const child = execFile(executable, [
        '--access', 'workspace', '--prompt-permission-mode', 'fail-on-ask',
        '--allow-network=deny', '--timeout', '150', '--prompt', '-',
      ], { cwd: directory, shell: false, timeout: 155_000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' }, error => {
        if (error) reject(error);
        else resolve();
      });
      child.stdin?.on('error', reject).end(prompt);
    });

    const sqlPath = join(directory, 'repair.sql');
    const stat = await import('node:fs/promises').then(fs => fs.stat(sqlPath));
    if (stat.size > MAX_SQL_BYTES) throw new TypeError('repair SQL exceeds the size limit');
    const sql = validateRepair(await readFile(sqlPath, { encoding: 'utf8' }));
    const temporary = join(dir, `.repair.sql-${process.pid}-${Date.now()}.tmp`);
    try {
      await writeFile(temporary, sql, { encoding: 'utf8', flag: 'wx' });
      try {
        await rename(temporary, destination);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST' && (error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
        return validateRepair(await readFile(destination, 'utf8'));
      }
    } finally {
      await rm(temporary, { force: true });
    }
    return sql;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
