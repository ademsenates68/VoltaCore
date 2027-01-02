import { describe, expect, it } from 'vitest';
import { canUseOnlineMode } from '../src/account/access';

describe('online account gate', () => {
  it('keeps online actions closed without configured Firebase and an enabled provider', () => {
    expect(canUseOnlineMode({
      configured: false,
      providerEnabled: false,
      authenticated: true,
      nickname: 'Pilot',
      policiesAccepted: true,
    })).toBe(false);
    expect(canUseOnlineMode({
      configured: true,
      providerEnabled: false,
      authenticated: true,
      nickname: 'Pilot',
      policiesAccepted: true,
    })).toBe(false);
  });

  it('requires authentication, a claimed nickname, and policy acceptance', () => {
    const base = {
      configured: true,
      providerEnabled: true,
      authenticated: true,
      nickname: 'Pilot',
      policiesAccepted: true,
    };
    expect(canUseOnlineMode(base)).toBe(true);
    expect(canUseOnlineMode({ ...base, authenticated: false })).toBe(false);
    expect(canUseOnlineMode({ ...base, nickname: null })).toBe(false);
    expect(canUseOnlineMode({ ...base, policiesAccepted: false })).toBe(false);
  });
});
