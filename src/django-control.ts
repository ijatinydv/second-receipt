import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export type DjangoControlResult = {
  refunds: 4;
  skipped: 12;
  refundedCents: 10000;
  remainingCents: 0;
};

const expected: DjangoControlResult = {
  refunds: 4,
  skipped: 12,
  refundedCents: 10000,
  remainingCents: 0,
};

export function validateDjangoControlResult(value: unknown): DjangoControlResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Django control returned an invalid result');
  }
  const result = value as Record<string, unknown>;
  if (Object.keys(result).length !== 4 ||
      result.refunds !== expected.refunds || result.skipped !== expected.skipped ||
      result.refundedCents !== expected.refundedCents || result.remainingCents !== expected.remainingCents) {
    throw new Error('Django control returned an invalid result');
  }
  return { ...expected };
}

export async function djangoControl(trace: string): Promise<DjangoControlResult> {
  if (typeof trace !== 'string' || !/^[A-D]{16}$/.test(trace)) {
    throw new TypeError('trace must contain exactly 16 A-D characters');
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const python = process.platform === 'win32'
    ? path.resolve(here, '../../../payments-env/Scripts/python.exe')
    : path.resolve(here, '../../../payments-env/bin/python');
  const script = path.resolve(here, '../../scripts/django-control.py');
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(python, [script], {
      cwd: path.dirname(here),
      windowsHide: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    let errors = '';
    let size = 0;
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Django control timed out'));
    }, 20_000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      size += Buffer.byteLength(chunk);
      if (size > 16 * 1024) {
        child.kill();
        reject(new Error('Django control output exceeded limit'));
      } else output += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      if (Buffer.byteLength(errors) < 16 * 1024) errors += chunk;
    });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`Django control failed (${code}): ${errors.slice(0, 1000)}`));
      else resolve(output);
    });
    child.stdin.on('error', reject);
    child.stdin.end(trace);
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    throw new Error('Django control returned non-JSON output');
  }
  return validateDjangoControlResult(parsed);
}
