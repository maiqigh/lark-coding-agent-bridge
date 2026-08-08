import { describe, expect, it } from 'vitest';
import { getWsPingTimeoutSec, type AppConfig } from '../../../src/config/schema';

const cfgWith = (wsPingTimeoutSec?: unknown): AppConfig =>
  ({
    accounts: { app: { id: 'cli_test', secret: 's', tenant: 'feishu' } },
    preferences: { wsPingTimeoutSec },
  }) as unknown as AppConfig;

describe('getWsPingTimeoutSec', () => {
  it('defaults to 20s when unset', () => {
    expect(getWsPingTimeoutSec(cfgWith(undefined))).toBe(20);
  });

  it('honors an explicit value', () => {
    expect(getWsPingTimeoutSec(cfgWith(35))).toBe(35);
  });

  it('clamps below the floor so one lost pong cannot kill healthy sockets', () => {
    expect(getWsPingTimeoutSec(cfgWith(0))).toBe(3);
    expect(getWsPingTimeoutSec(cfgWith(-10))).toBe(3);
  });

  it('clamps above the ceiling so dead sockets are still detected', () => {
    expect(getWsPingTimeoutSec(cfgWith(600))).toBe(60);
  });

  it('falls back to the default for non-numeric junk', () => {
    expect(getWsPingTimeoutSec(cfgWith('20'))).toBe(20);
    expect(getWsPingTimeoutSec(cfgWith(Number.NaN))).toBe(20);
  });
});
