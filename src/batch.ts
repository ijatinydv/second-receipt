import { AgentWorkflowRunner, defineWorkflow, OmegaRuntime, tool, ToolRegistry, toolStep } from '@future-agi/omega-core';
import { runCase } from './campaign.js';

/** Run up to count cases serially, stopping at the deadline or the first control failure. */
export async function runBatch(
  dir: string,
  start: number,
  count: number,
  deadline: number,
  onResult: (r: Awaited<ReturnType<typeof runCase>>) => void | Promise<void>,
): Promise<void> {
  const registry = new ToolRegistry();
  registry.register(tool({
    name: 'explore',
    description: `Run the requested bounded batch of HTTP cases (${dir}).`,
    inputSchema: {},
    async execute() {
      for (let offset = 0; offset < count && Date.now() < deadline; offset += 1) {
        const result = await runCase(start + offset);
        await onResult(result);
        if (!result.controlOk) break;
      }
      return { done: true };
    },
  }));
  const runtime = new OmegaRuntime({ tools: registry });
  const { workflow } = defineWorkflow({
    name: 'phase-8-omega-batch',
    steps: [toolStep('explore', 'explore')],
  });
  const output = await new AgentWorkflowRunner({ runtime }).run(workflow, { input: {} });
  if (output.status !== 'succeeded') throw new Error(`Batch workflow ${output.status}`);
}
