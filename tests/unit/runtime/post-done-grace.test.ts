import { describe, expect, it } from 'vitest';
import { ActiveRuns } from '../../../src/bot/active-runs';
import { ProcessPool } from '../../../src/bot/process-pool';
import type { RunPolicyAllow } from '../../../src/policy/run-policy';
import { RunExecutor } from '../../../src/runtime/run-executor';
import { FakeAgentAdapter } from '../../helpers/fake-agent';

/**
 * An agent that hasn't exited by the time the grace window closes is one that
 * is still doing work the user asked for — a backgrounded build, a monitor
 * loop. Killing it there is the bug these tests pin down.
 */
describe('post-done exit grace', () => {
  it('force-stops an agent that overstays a finite grace', async () => {
    const agent = new FakeAgentAdapter({
      events: [{ type: 'done', terminationReason: 'normal' }],
      waitForExit: false, // never exits on its own
    });
    const executor = makeExecutor(agent, 5);

    const execution = await executor.submit({ scopeId: 'scope-finite', policy: policy() });
    await drain(execution.subscribe());

    expect(agent.runs[0]?.stopped).toBe(true);
  });

  it('leaves the agent alone when the grace is 0', async () => {
    const agent = new FakeAgentAdapter({
      events: [{ type: 'done', terminationReason: 'normal' }],
      waitForExit: false,
    });
    const executor = makeExecutor(agent, 0);

    const execution = await executor.submit({ scopeId: 'scope-detach', policy: policy() });
    await drain(execution.subscribe());

    expect(agent.runs[0]?.stopped).toBe(false);
  });

  it('releases the scope either way, so a detached agent blocks nothing', async () => {
    const agent = new FakeAgentAdapter({
      events: [
        [{ type: 'done', terminationReason: 'normal' }],
        [{ type: 'done', terminationReason: 'normal' }],
      ],
      waitForExit: [false, false],
    });
    const activeRuns = new ActiveRuns();
    const executor = makeExecutor(agent, 0, activeRuns);

    const first = await executor.submit({ scopeId: 'scope-reuse', policy: policy() });
    await drain(first.subscribe());

    // Same scope, immediately again — would throw run-already-active if the
    // detached agent still held the scope.
    const second = await executor.submit({ scopeId: 'scope-reuse', policy: policy() });
    await drain(second.subscribe());
    expect(agent.runs).toHaveLength(2);
    expect(agent.runs.every((r) => r.stopped === false)).toBe(true);
  });

  it('still stops the agent on an explicit stop, grace 0 or not', async () => {
    const agent = new FakeAgentAdapter({
      events: [{ type: 'done', terminationReason: 'normal' }],
      waitForExit: false,
    });
    const executor = makeExecutor(agent, 0);

    const execution = await executor.submit({ scopeId: 'scope-stop', policy: policy() });
    await execution.stop();

    expect(agent.runs[0]?.stopped).toBe(true);
  });
});

function makeExecutor(
  agent: FakeAgentAdapter,
  postDoneExitGraceMs: number,
  activeRuns = new ActiveRuns(),
): RunExecutor {
  return new RunExecutor({
    agent,
    pool: new ProcessPool(() => 1),
    activeRuns,
    createRunId: () => 'run-grace',
    now: () => 1000,
    postDoneExitGraceMs,
  });
}

function policy(overrides: Partial<RunPolicyAllow> = {}): RunPolicyAllow {
  return {
    ok: true,
    prompt: 'hello',
    requestedCwd: '/tmp/repo',
    cwdRealpath: '/tmp/repo',
    accessMode: 'workspace',
    sandbox: 'workspace-write',
    permissionMode: 'acceptEdits',
    access: { ok: true, reason: 'allowed-user' },
    attachments: [],
    policyFingerprint: 'fp',
    expiresAt: 2000,
    ...overrides,
  };
}

async function drain(events: AsyncIterable<unknown>): Promise<void> {
  for await (const _event of events) {
    /* consume to completion so cleanup runs */
  }
}
