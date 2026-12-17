/** @vitest-environment jsdom */

import {afterEach, describe, expect, it, vi} from 'vitest';

import {
  DEFAULT_NETWORK_QUALITY_INTERVAL,
  NETWORK_QUALITY_INTERVALS,
  NETWORK_QUALITY_INTERVAL_STORAGE_KEY,
  readStoredNetworkQualityInterval,
  saveNetworkQualityInterval,
} from './networkQualityInterval';

describe('persisted network statistics interval', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY);
  });

  it.each(NETWORK_QUALITY_INTERVALS)('restores %s seconds, including Off', interval => {
    saveNetworkQualityInterval(interval);
    expect(localStorage.getItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY)).toBe(String(interval));
    expect(readStoredNetworkQualityInterval()).toBe(interval);
  });

  it.each(['', 'invalid', '2', '-1', '60', 'null'])('uses ten seconds for invalid stored value %s', stored => {
    localStorage.setItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY, stored);
    expect(readStoredNetworkQualityInterval()).toBe(DEFAULT_NETWORK_QUALITY_INTERVAL);
  });

  it('uses ten seconds without a stored preference', () => {
    localStorage.removeItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY);
    expect(readStoredNetworkQualityInterval()).toBe(DEFAULT_NETWORK_QUALITY_INTERVAL);
  });

  it('works when local storage is inaccessible', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('Access denied');
    });
    expect(readStoredNetworkQualityInterval()).toBe(DEFAULT_NETWORK_QUALITY_INTERVAL);
    expect(() => {
      saveNetworkQualityInterval(0);
    }).not.toThrow();
  });

  it('tolerates failed storage reads and writes', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Read denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage full');
    });
    expect(readStoredNetworkQualityInterval()).toBe(DEFAULT_NETWORK_QUALITY_INTERVAL);
    expect(() => {
      saveNetworkQualityInterval(5);
    }).not.toThrow();
  });
});
