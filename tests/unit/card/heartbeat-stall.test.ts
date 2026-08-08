import { describe, expect, it } from 'vitest';
import { renderCard } from '../../../src/card/run-renderer.js';
import { initialState, reduce, type RunState } from '../../../src/card/run-state.js';

const running = (): RunState =>
  reduce(initialState, {
    type: 'tool_use',
    id: 'tool-1',
    name: 'Bash',
    input: { command: 'pnpm build' },
  });

const cardText = (state: RunState): string => JSON.stringify(renderCard(state));
const summaryOf = (state: RunState): string =>
  (renderCard(state) as { config: { summary: { content: string } } }).config.summary.content;

describe('heartbeat stall rendering', () => {
  it('leaves the footer alone when there is no stall', () => {
    const card = cardText(running());
    expect(card).toContain('正在调用工具');
    expect(card).not.toContain('已运行');
  });

  it('ignores sub-second stalls rather than rendering "0 秒"', () => {
    expect(cardText({ ...running(), stallMs: 400 })).not.toContain('已运行');
  });

  it('reports seconds, minutes, and mixed durations', () => {
    expect(cardText({ ...running(), stallMs: 45_000 })).toContain('已运行 45 秒');
    expect(cardText({ ...running(), stallMs: 120_000 })).toContain('已运行 2 分');
    expect(cardText({ ...running(), stallMs: 130_000 })).toContain('已运行 2 分 10 秒');
  });

  it('surfaces the stall in the card summary so the IM preview updates too', () => {
    expect(summaryOf({ ...running(), stallMs: 130_000 })).toBe('正在调用工具 · 已运行 2 分 10 秒');
    expect(summaryOf(running())).toBe('正在调用工具');
  });

  it('drops the stall once the run reaches a terminal state', () => {
    const done = reduce({ ...running(), stallMs: 130_000 }, {
      type: 'done',
      terminationReason: 'normal',
    });
    expect(cardText(done)).not.toContain('已运行');
  });
});
