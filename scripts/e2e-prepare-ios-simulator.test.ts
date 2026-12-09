import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { findSimulator } = require('./e2e-prepare-ios-simulator.cjs') as {
  findSimulator: (
    simctlJson: string,
    name?: string,
    sdkVersion?: string | null,
  ) => { udid: string; state: string } | undefined;
};

const device = (udid: string, state = 'Shutdown', name = 'iPhone 17 Pro') => ({
  udid,
  name,
  state,
  isAvailable: true,
});

const simctl = (devices: Record<string, ReturnType<typeof device>[]>) =>
  JSON.stringify({ devices });

describe('findSimulator', () => {
  const runtimes = {
    'com.apple.CoreSimulator.SimRuntime.iOS-26-4': [device('ios-26-4')],
    'com.apple.CoreSimulator.SimRuntime.iOS-26-5': [device('ios-26-5')],
    'com.apple.CoreSimulator.SimRuntime.iOS-26-2': [device('ios-26-2'), device('max', 'Shutdown', 'iPhone 17 Pro Max')],
    'com.apple.CoreSimulator.SimRuntime.iOS-27-0': [device('ios-27-0')],
  };

  it('picks the newest runtime the active SDK supports, not the first listed', () => {
    expect(findSimulator(simctl(runtimes), 'iPhone 17 Pro', '26.5')?.udid).toBe('ios-26-5');
  });

  it('picks the newest runtime when the SDK version is unknown', () => {
    expect(findSimulator(simctl(runtimes), 'iPhone 17 Pro', null)?.udid).toBe('ios-27-0');
  });

  it('prefers an already booted simulator', () => {
    const booted = { ...runtimes, 'com.apple.CoreSimulator.SimRuntime.iOS-26-2': [device('booted', 'Booted')] };
    expect(findSimulator(simctl(booted), 'iPhone 17 Pro', '26.5')?.udid).toBe('booted');
  });

  it('returns undefined when no runtime has the device', () => {
    expect(findSimulator(simctl(runtimes), 'iPhone 99', '26.5')).toBeUndefined();
  });
});
