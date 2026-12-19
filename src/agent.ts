import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OmegaRuntime, ProviderRegistry, type AgentSpec, type ModelProvider } from '@future-agi/omega-core';


const spec: AgentSpec = {
  id: 'omega-investigator',
  name: 'Omega Investigator',
  instructions: 'Analyze only the supplied synthetic source risk summary. Propose one deterministic unsigned 32-bit integer seed that can replay an investigation, with a concise explanation for choosing it. Do not use tools. Return raw JSON only, exactly an object with numeric seed and string reason; no markdown or other text.',
  model: '',
  tools: [],
};

export async function planInvestigation(provider: ModelProvider, summary: string): Promise<{ seed: number; reason: string }> {
  const runtime = new OmegaRuntime({ providers: new ProviderRegistry().register(provider) });
  const result = await runtime.run({ ...spec, model: provider.id }, { input: summary });
  const raw = typeof result.content === 'string' ? result.content : '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new TypeError('investigator response must be raw JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('investigator response must be a JSON object');
  }
  const value = parsed as Record<string, unknown>;
  if (Object.keys(value).length !== 2 || !Object.hasOwn(value, 'seed') || !Object.hasOwn(value, 'reason') ||
      typeof value.seed !== 'number' || !Number.isInteger(value.seed) || value.seed < 0 || value.seed > 0xffffffff ||
      typeof value.reason !== 'string' || value.reason.trim().length === 0) {
    throw new TypeError('investigator response must contain only a uint32 seed and non-empty reason');
  }
  return { seed: value.seed, reason: value.reason.trim() };
}

export function createTirionProvider(): ModelProvider {
  return {
    id: 'tirion',
    supports: ['text'],
    async generate(request) {
      const prompt = [
        'Follow the request instructions. Return only the requested response.',
        ...(request.messages ?? []).map(message => `${message.role}: ${typeof message.content === 'string' ? message.content : JSON.stringify(message.content)}`),
      ].join('\n\n');
      const directory = await mkdtemp(join(tmpdir(), 'tirion-investigator-'));
      try {
        const windows = process.platform === 'win32';
        const executable = windows
          ? join(process.env.LOCALAPPDATA ?? '', 'Programs', 'tirion', 'tirion.exe')
          : 'tirion';
        const { stdout } = await new Promise<{ stdout: string }>((resolve, reject) => {
          const child = execFile(executable, [
            '--prompt-permission-mode', 'fail-on-ask', '--allow-network=deny', '--prompt', '-',
          ], { cwd: directory, shell: false, timeout: 90_000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' }, (error, out) => {
            if (error) reject(error);
            else resolve({ stdout: out });
          });
          child.stdin?.on('error', reject).end(prompt);
        });
        return { content: stdout.trim() };
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}
