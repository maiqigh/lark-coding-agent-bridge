import { describe, expect, it } from 'vitest';
import { translateEvent } from '../../../src/agent/claude/stream-json';
import type { AgentEvent } from '../../../src/agent/types';

const translate = (raw: unknown): AgentEvent[] => [...translateEvent(raw)];

/**
 * Shapes below are the ones claude actually puts on the wire — `sdk_status`
 * serializes to system/status, and the boundary metadata matches what shows up
 * in real transcripts (trigger/preTokens/durationMs).
 */
describe('compaction events from stream-json', () => {
  it('translates the compacting status', () => {
    expect(translate({ type: 'system', subtype: 'status', status: 'compacting' })).toEqual([
      { type: 'status', status: 'compacting' },
    ]);
  });

  it('translates the cleared status', () => {
    expect(translate({ type: 'system', subtype: 'status', status: null })).toEqual([
      { type: 'status', status: null },
    ]);
  });

  it('passes through other statuses rather than guessing at them', () => {
    expect(translate({ type: 'system', subtype: 'status', status: 'requesting' })).toEqual([
      { type: 'status', status: 'requesting' },
    ]);
  });

  it('translates the compaction boundary with its cost', () => {
    expect(
      translate({
        type: 'system',
        subtype: 'compact_boundary',
        session_id: 's1',
        compact_metadata: { trigger: 'auto', preTokens: 1004469, durationMs: 127405 },
      }),
    ).toEqual([{ type: 'compacted', trigger: 'auto', preTokens: 1004469, durationMs: 127405 }]);
  });

  it('survives a boundary with no metadata', () => {
    expect(translate({ type: 'system', subtype: 'compact_boundary' })).toEqual([
      { type: 'compacted' },
    ]);
  });

  it('ignores junk in the metadata instead of forwarding it', () => {
    expect(
      translate({
        type: 'system',
        subtype: 'compact_boundary',
        compact_metadata: { trigger: 7, preTokens: 'lots', durationMs: null },
      }),
    ).toEqual([{ type: 'compacted' }]);
  });

  it('leaves the init event alone', () => {
    expect(translate({ type: 'system', subtype: 'init', session_id: 's1', model: 'opus' })).toEqual([
      { type: 'system', sessionId: 's1', cwd: undefined, model: 'opus' },
    ]);
  });
});
