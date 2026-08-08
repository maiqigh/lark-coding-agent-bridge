import { describe, expect, it } from 'vitest';
import { renderCard } from '../../../src/card/run-renderer.js';
import { renderText } from '../../../src/card/text-renderer.js';
import { initialState, reduce, type RunState } from '../../../src/card/run-state.js';
import type { AgentEvent } from '../../../src/agent/types.js';

const apply = (events: AgentEvent[], from: RunState = initialState): RunState =>
  events.reduce(reduce, from);

const cardText = (state: RunState): string => JSON.stringify(renderCard(state));
const summaryOf = (state: RunState): string =>
  (renderCard(state) as { config: { summary: { content: string } } }).config.summary.content;

const COMPACTING: AgentEvent = { type: 'status', status: 'compacting' };
const BOUNDARY: AgentEvent = {
  type: 'compacted',
  trigger: 'auto',
  preTokens: 1004469,
  durationMs: 127405,
};

describe('compaction state on the run card', () => {
  it('shows a dedicated footer while compacting', () => {
    const state = apply([COMPACTING]);
    expect(state.footer).toBe('compacting');
    expect(cardText(state)).toContain('正在压缩上下文');
    expect(summaryOf(state)).toBe('正在压缩上下文');
  });

  it('ticks elapsed time while compacting, like a long tool call', () => {
    const state = { ...apply([COMPACTING]), stallMs: 127_000 };
    expect(summaryOf(state)).toBe('正在压缩上下文 · 已运行 2 分 7 秒');
  });

  it('hands the footer back when the status clears', () => {
    expect(apply([COMPACTING, { type: 'status', status: null }]).footer).toBe('thinking');
  });

  it('accounts for what the compaction cost, and keeps it after the run ends', () => {
    const state = apply([
      COMPACTING,
      BOUNDARY,
      { type: 'text', delta: 'back to work' },
      { type: 'done', terminationReason: 'normal' },
    ]);
    expect(state.footer).toBe(null);
    expect(state.compactions).toEqual({
      count: 1,
      lastPreTokens: 1004469,
      lastDurationMs: 127405,
    });
    const card = cardText(state);
    expect(card).toContain('已自动压缩上下文');
    expect(card).toContain('1.0M tokens');
    expect(card).toContain('耗时 2 分 7 秒');
  });

  it('counts repeated compactions', () => {
    const state = apply([COMPACTING, BOUNDARY, COMPACTING, BOUNDARY]);
    expect(state.compactions?.count).toBe(2);
    expect(cardText(state)).toContain('已自动压缩上下文 2 次');
  });

  it('says something useful even with no metadata', () => {
    const state = apply([COMPACTING, { type: 'compacted' }]);
    expect(cardText(state)).toContain('已自动压缩上下文');
    expect(cardText(state)).not.toContain('（）');
  });

  it('renders the same accounting in markdown mode', () => {
    const state = apply([COMPACTING, BOUNDARY, { type: 'done', terminationReason: 'normal' }]);
    expect(renderText(state)).toContain('已自动压缩上下文');
  });

  it('leaves an uncompacted run untouched', () => {
    const state = apply([{ type: 'text', delta: 'hi' }]);
    expect(state.compactions).toBeUndefined();
    expect(cardText(state)).not.toContain('压缩');
  });
});
