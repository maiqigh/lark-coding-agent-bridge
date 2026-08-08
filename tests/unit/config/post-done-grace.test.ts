import { describe, expect, it } from 'vitest';
import { getPostDoneExitGraceMs, type AppConfig } from '../../../src/config/schema';

const cfgWith = (postDoneExitGraceMs?: unknown): AppConfig =>
  ({
    accounts: { app: { id: 'cli_test', secret: 's', tenant: 'feishu' } },
    preferences: { postDoneExitGraceMs },
  }) as unknown as AppConfig;

describe('getPostDoneExitGraceMs', () => {
  it('defaults to 30s when unset', () => {
    expect(getPostDoneExitGraceMs(cfgWith(undefined))).toBe(30_000);
  });

  it('passes 0 through as "never force-stop"', () => {
    expect(getPostDoneExitGraceMs(cfgWith(0))).toBe(0);
    expect(getPostDoneExitGraceMs(cfgWith(-1))).toBe(0);
  });

  it('honors an explicit value', () => {
    expect(getPostDoneExitGraceMs(cfgWith(90_000))).toBe(90_000);
  });

  it('clamps a too-small value up so teardown is never instant', () => {
    expect(getPostDoneExitGraceMs(cfgWith(10))).toBe(1_000);
  });

  it('clamps a too-large value down', () => {
    expect(getPostDoneExitGraceMs(cfgWith(99_999_999))).toBe(600_000);
  });

  it('falls back to the default for non-numeric junk', () => {
    expect(getPostDoneExitGraceMs(cfgWith('30000'))).toBe(30_000);
    expect(getPostDoneExitGraceMs(cfgWith(Number.NaN))).toBe(30_000);
  });
});
