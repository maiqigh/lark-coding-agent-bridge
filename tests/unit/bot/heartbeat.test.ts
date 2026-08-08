import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processAgentStream } from '../../../src/bot/channel.js';
import type { RunHandle } from '../../../src/bot/active-runs.js';
import type { AgentEvent, AgentRun } from '../../../src/agent/types.js';
import type { RunState } from '../../../src/card/run-state.js';

/** A run handle whose stop() is a no-op — these tests never interrupt. */
const makeHandle = (): RunHandle => ({
  interrupted: false,
  run: {
    runId: 'run-1',
    events: (async function* () {})(),
    stop: async () => {},
    waitForExit: async () => true,
  } as unknown as AgentRun,
});

/**
 * Event stream that emits `first`, then blocks until the returned gate is
 * opened, then emits `rest`. The block models a long tool call: the agent is
 * alive but silent.
 */
function gatedStream(first: AgentEvent[], rest: AgentEvent[]): {
  events: AsyncIterable<AgentEvent>;
  open: () => void;
} {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const events = (async function* () {
    for (const e of first) yield e;
    await gate;
    for (const e of rest) yield e;
  })();
  return { events, open };
}

const TOOL_USE: AgentEvent = {
  type: 'tool_use',
  id: 't1',
  name: 'Bash',
  input: { command: 'pnpm build' },
};
const TOOL_RESULT: AgentEvent = { type: 'tool_result', id: 't1', output: 'ok', isError: false };
const DONE: AgentEvent = { type: 'done', terminationReason: 'normal' };

describe('run card heartbeat', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('re-renders with elapsed time while a tool call is silent', async () => {
    const flushed: RunState[] = [];
    const { events, open } = gatedStream([TOOL_USE], [TOOL_RESULT, DONE]);
    const done = processAgentStream(
      makeHandle(),
      events,
      'oc_test',
      undefined,
      () => {},
      async (state) => {
        flushed.push(state);
      },
    );

    await vi.advanceTimersByTimeAsync(20_000);
    expect(flushed.some((s) => s.stallMs !== undefined)).toBe(false);

    await vi.advanceTimersByTimeAsync(25_000);
    const beats = flushed.filter((s) => s.stallMs !== undefined);
    expect(beats.length).toBeGreaterThan(0);
    expect(beats[beats.length - 1]!.stallMs).toBeGreaterThanOrEqual(30_000);
    expect(beats.every((s) => s.terminal === 'running' && s.footer === 'tool_running')).toBe(true);

    open();
    await done;
  });

  it('stops beating once the tool returns', async () => {
    const flushed: RunState[] = [];
    const { events, open } = gatedStream([TOOL_USE], [TOOL_RESULT, DONE]);
    const done = processAgentStream(
      makeHandle(),
      events,
      'oc_test',
      undefined,
      () => {},
      async (state) => {
        flushed.push(state);
      },
    );

    await vi.advanceTimersByTimeAsync(45_000);
    const beatsBefore = flushed.filter((s) => s.stallMs !== undefined).length;
    expect(beatsBefore).toBeGreaterThan(0);

    open();
    await done;

    const after = flushed.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(flushed.length).toBe(after);
    expect(flushed[flushed.length - 1]!.stallMs).toBeUndefined();
  });

  it('beats through a compaction, where no tool is in flight at all', async () => {
    const flushed: RunState[] = [];
    const { events, open } = gatedStream(
      [{ type: 'status', status: 'compacting' }],
      [{ type: 'compacted', durationMs: 127_405 }, DONE],
    );
    const done = processAgentStream(
      makeHandle(),
      events,
      'oc_test',
      undefined,
      () => {},
      async (state) => {
        flushed.push(state);
      },
    );

    await vi.advanceTimersByTimeAsync(45_000);
    const beats = flushed.filter((s) => s.stallMs !== undefined);
    expect(beats.length).toBeGreaterThan(0);
    expect(beats.every((s) => s.footer === 'compacting')).toBe(true);

    open();
    await done;
  });

  it('does not let the idle watchdog kill a run mid-compaction', async () => {
    const handle = makeHandle();
    const { events, open } = gatedStream(
      [{ type: 'status', status: 'compacting' }],
      [{ type: 'compacted', durationMs: 127_405 }, DONE],
    );
    const done = processAgentStream(
      handle,
      events,
      'oc_test',
      60_000, // idle timeout shorter than a real compaction
      () => {},
      async () => {},
    );

    await vi.advanceTimersByTimeAsync(150_000);
    expect(handle.interrupted).toBe(false);

    open();
    const state = await done;
    expect(state.terminal).toBe('done');
  });

  it('never beats when the agent keeps producing events', async () => {
    const flushed: RunState[] = [];
    const { events, open } = gatedStream(
      [TOOL_USE, TOOL_RESULT],
      [{ type: 'text', delta: 'hello' }, DONE],
    );
    const done = processAgentStream(
      makeHandle(),
      events,
      'oc_test',
      undefined,
      () => {},
      async (state) => {
        flushed.push(state);
      },
    );

    // No tool in flight — silence here is the agent thinking, which the card
    // already conveys; a ticking counter would just add noise.
    await vi.advanceTimersByTimeAsync(90_000);
    expect(flushed.some((s) => s.stallMs !== undefined)).toBe(false);

    open();
    await done;
  });
});
