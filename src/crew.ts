import { OmegaRuntime, ProviderRegistry, type AgentSpec, type ModelProvider } from '@future-agi/omega-core';
import { investigate, type InvestigationReport } from './investigate.js';

const MAX_INPUT_LENGTH = 12_000;
const MAX_OUTPUT_LENGTH = 2_000;

function runtimeFor(provider: ModelProvider): OmegaRuntime {
  return new OmegaRuntime({ providers: new ProviderRegistry().register(provider) });
}

function spec(model: string, id: string, name: string, instructions: string): AgentSpec {
  return { id, name, instructions, model, tools: [] };
}

export async function reproduce(
  provider: ModelProvider,
  plan: { seed: number; reason: string },
): Promise<{ report: InvestigationReport; diagnosis: string }> {
  if (!Number.isInteger(plan.seed) || plan.seed < 0 || plan.seed > 0xffffffff) {
    throw new TypeError('seed must be a uint32');
  }
  if (typeof plan.reason !== 'string' || plan.reason.trim().length === 0 || plan.reason.length > 1000) {
    throw new TypeError('reason must be non-empty and at most 1000 characters');
  }
  const report = await investigate(plan.seed);
  const input = JSON.stringify({ plan: { seed: plan.seed, reason: plan.reason.trim() }, report });
  if (input.length > MAX_INPUT_LENGTH) throw new RangeError('reproducer input exceeds limit');
  const result = await runtimeFor(provider).run(spec(
    provider.id, 'omega-reproducer',
    'Omega Reproducer',
    'Analyze only the supplied measured investigation report. In short plain text, explain the failure and propose one regression test. Do not use tools. Return no JSON, markdown, or unrelated text.',
  ), { input });
  const diagnosis = typeof result.content === 'string' ? result.content.trim() : '';
  if (!diagnosis || diagnosis.length > MAX_OUTPUT_LENGTH) {
    throw new TypeError('reproducer response must be non-empty plain text of at most 2000 characters');
  }
  return { report, diagnosis };
}

export async function review(
  provider: ModelProvider,
  evidence: string,
  checksPassed: boolean,
): Promise<{ decision: 'approve' | 'hold'; reason: string }> {
  if (typeof evidence !== 'string' || evidence.trim().length === 0 || evidence.length > MAX_INPUT_LENGTH) {
    throw new TypeError('evidence must be non-empty and at most 12000 characters');
  }
  if (typeof checksPassed !== 'boolean') throw new TypeError('checksPassed must be a boolean');
  const result = await runtimeFor(provider).run(spec(
    provider.id, 'omega-reviewer',
    'Omega Reviewer',
    'Review only the supplied evidence and checksPassed value. Return raw JSON only, exactly an object with decision equal to "approve" or "hold" and a non-empty string reason. Never approve when checksPassed is false. Do not use tools or return markdown.',
  ), { input: JSON.stringify({ evidence: evidence.trim(), checksPassed }) });
  const raw = typeof result.content === 'string' ? result.content : '';
  if (raw.length > MAX_OUTPUT_LENGTH) throw new TypeError('reviewer response exceeds 2000 characters');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new TypeError('reviewer response must be raw JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('reviewer response must be a JSON object');
  }
  const value = parsed as Record<string, unknown>;
  if (Object.keys(value).length !== 2 || !Object.hasOwn(value, 'decision') || !Object.hasOwn(value, 'reason') ||
      (value.decision !== 'approve' && value.decision !== 'hold') ||
      typeof value.reason !== 'string' || value.reason.trim().length === 0) {
    throw new TypeError('reviewer response must contain only a valid decision and non-empty reason');
  }
  if (!checksPassed && value.decision === 'approve') {
    return { decision: 'hold', reason: 'Checks failed; approval is prohibited.' };
  }
  return { decision: value.decision, reason: value.reason.trim() };
}
