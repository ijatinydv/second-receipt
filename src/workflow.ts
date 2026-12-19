import { rename, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  AgentWorkflowRunner,
  type AgentWorkflowCheckpoint,
  defineWorkflow,
  toolStep,
  tool,
  ToolRegistry,
  OmegaRuntime,
} from '@future-agi/omega-core';

const stepNames = ['investigator', 'reproducer', 'repair', 'reviewer'] as const;
const checkpointPathName = 'checkpoint.json';

/** Execute the durable, sequential workflow, resuming its latest Omega checkpoint when present. */
export async function runWorkflow(
  dir: string,
  perform: (step: string) => Promise<void>,
): Promise<void> {
  const registry = new ToolRegistry();
  for (const name of stepNames) {
    registry.register(tool({
      name,
      description: `Perform the ${name} workflow action.`,
      inputSchema: {},
      async execute() {
        await perform(name);
        return { done: true };
      },
    }));
  }
  const runtime = new OmegaRuntime({ tools: registry });
  const { workflow } = defineWorkflow({
    name: 'durable-phase-5',
    steps: stepNames.map((name) => toolStep(name, name)),
  });
  const checkpointPath = join(dir, checkpointPathName);
  const runner = new AgentWorkflowRunner({
    runtime,
    onCheckpoint: async (checkpoint) => {
      const temporaryPath = `${checkpointPath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temporaryPath, JSON.stringify(checkpoint), { encoding: 'utf8', flag: 'wx', flush: true });
      await rename(temporaryPath, checkpointPath);
    },
  });

  let checkpoint: unknown;
  try {
    checkpoint = JSON.parse(await readFile(checkpointPath, 'utf8')) as unknown;
  } catch (error) {
    if (isMissingFile(error)) {
      const output = await runner.run(workflow, { input: {} });
      assertSucceeded(output);
      return;
    }
    throw new Error('Unable to read workflow checkpoint', { cause: error });
  }
  if (!isCheckpoint(checkpoint)) throw new Error('Corrupt workflow checkpoint');
  if (checkpoint.phase === 'finished') return;
  const output = await runner.resume(workflow, { input: checkpoint.state.input ?? {} }, { checkpoint });
  assertSucceeded(output);
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

function isCheckpoint(value: unknown): value is AgentWorkflowCheckpoint {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<AgentWorkflowCheckpoint>;
  return typeof candidate.phase === 'string' && Array.isArray(candidate.nextNodeIds) && typeof candidate.state === 'object' && candidate.state !== null &&
    'input' in candidate.state;
}

function assertSucceeded(output: { status: string }): void {
  if (output.status !== 'succeeded') throw new Error(`Workflow ${output.status}`);
}
