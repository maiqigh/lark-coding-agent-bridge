import type { AgentEvent } from '../types';

interface ContentBlock {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

interface ClaudeRawEvent {
  type?: string;
  subtype?: string;
  session_id?: string;
  cwd?: string;
  model?: string;
  message?: { content?: ContentBlock[] };
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
  };
  total_cost_usd?: number;
  status?: unknown;
  compact_metadata?: {
    trigger?: unknown;
    preTokens?: unknown;
    durationMs?: unknown;
  };
}

export function* translateEvent(raw: unknown): Generator<AgentEvent> {
  if (!raw || typeof raw !== 'object') return;
  const evt = raw as ClaudeRawEvent;

  if (evt.type === 'system' && evt.subtype === 'init') {
    yield {
      type: 'system',
      sessionId: evt.session_id,
      cwd: evt.cwd,
      model: evt.model,
    };
    return;
  }

  // claude emits `status: "compacting"` when it starts compacting context and
  // `status: null` when it's done. Nothing else marks that window — no tool is
  // in flight and no text streams — so without this the card looks hung for
  // however long compaction takes (observed: 2-3 minutes).
  if (evt.type === 'system' && evt.subtype === 'status') {
    const status = evt.status;
    if (typeof status === 'string') yield { type: 'status', status };
    else if (status === null) yield { type: 'status', status: null };
    return;
  }

  if (evt.type === 'system' && evt.subtype === 'compact_boundary') {
    const meta = evt.compact_metadata ?? {};
    yield {
      type: 'compacted',
      ...(typeof meta.trigger === 'string' ? { trigger: meta.trigger } : {}),
      ...(typeof meta.preTokens === 'number' ? { preTokens: meta.preTokens } : {}),
      ...(typeof meta.durationMs === 'number' ? { durationMs: meta.durationMs } : {}),
    };
    return;
  }

  if (evt.type === 'assistant' && evt.message?.content) {
    for (const block of evt.message.content) {
      if (block.type === 'text' && typeof block.text === 'string' && block.text) {
        yield { type: 'text', delta: block.text };
      } else if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking) {
        yield { type: 'thinking', delta: block.thinking };
      } else if (block.type === 'tool_use' && block.id && block.name) {
        yield { type: 'tool_use', id: block.id, name: block.name, input: block.input };
      }
    }
    return;
  }

  if (evt.type === 'user' && evt.message?.content) {
    for (const block of evt.message.content) {
      if (block.type === 'tool_result' && block.tool_use_id) {
        const output =
          typeof block.content === 'string' ? block.content : JSON.stringify(block.content);
        yield {
          type: 'tool_result',
          id: block.tool_use_id,
          output,
          isError: block.is_error === true,
        };
      }
    }
    return;
  }

  if (evt.type === 'result') {
    if (evt.usage) {
      yield {
        type: 'usage',
        inputTokens: evt.usage.input_tokens,
        outputTokens: evt.usage.output_tokens,
        cachedInputTokens: evt.usage.cache_read_input_tokens,
        costUsd: evt.total_cost_usd,
      };
    }
    yield { type: 'done', sessionId: evt.session_id, terminationReason: 'normal' };
  }
}
