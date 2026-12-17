/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

/** @vitest-environment jsdom */

import platform from 'platform';

import {Runtime} from './runtime';
import {describe, expect, it} from 'vitest';

describe('isAndroid', () => {
  it('knows if running on Android', () => {
    expect(Runtime.isAndroid('Android')).toBe(true);
    expect(Runtime.isIOS('Android')).toBe(false);
    expect(Runtime.isMobileOS('Android')).toBe(true);
  });
});

describe('getBrowserName', () => {
  it('works if platform fails to load properly', () => {
    expect(Runtime.getBrowserName({})).toBe('unknown');
    expect(Runtime.isChrome({})).toBe(false);
    expect(Runtime.isEdge({})).toBe(false);
    expect(Runtime.isFirefox({})).toBe(false);
    expect(Runtime.isInternetExplorer({})).toBe(false);
    expect(Runtime.isOpera({})).toBe(false);
    expect(Runtime.isSafari({})).toBe(false);
  });
});

describe('isChrome', () => {
  const userAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/67.0.3396.99 Safari/537.36';

  it('knows if running in Chrome', () => {
    const browserDetails = platform.parse(userAgent);

    expect(Runtime.isChrome(browserDetails)).toBe(true);
    expect(Runtime.isEdge(browserDetails)).toBe(false);
    expect(Runtime.isFirefox(browserDetails)).toBe(false);
    expect(Runtime.isInternetExplorer(browserDetails)).toBe(false);
    expect(Runtime.isOpera(browserDetails)).toBe(false);
    expect(Runtime.isSafari(browserDetails)).toBe(false);
  });
});

describe('isElectron', () => {
  const userAgent =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/49.0.2623.75 Electron/0.37.5 Safari/537.36';

  it('knows if running in Electron', () => {
    const browserDetails = platform.parse(userAgent);

    expect(Runtime.isElectron(browserDetails)).toBe(true);
  });
});

describe('isIOS', () => {
  it('knows if running on iOS', () => {
    expect(Runtime.isAndroid('iOS')).toBe(false);
    expect(Runtime.isIOS('iOS')).toBe(true);
    expect(Runtime.isMobileOS('iOS')).toBe(true);
  });
});

describe('isLinux', () => {
  it('detects pure Linux', () => {
    expect(Runtime.isLinux('Linux')).toBe(true);
    expect(Runtime.isMacOS('Linux')).toBe(false);
    expect(Runtime.isWindows('Linux')).toBe(false);
  });

  it('detects Debian', () => {
    expect(Runtime.isLinux('Debian')).toBe(true);
  });

  it('detects Fedora', () => {
    expect(Runtime.isLinux('Fedora')).toBe(true);
  });

  it('detects Ubuntu', () => {
    expect(Runtime.isLinux('Ubuntu')).toBe(true);
  });
});

describe('isMacOS', () => {
  it('detects OS X', () => {
    expect(Runtime.isLinux('OS X')).toBe(false);
    expect(Runtime.isMacOS('OS X')).toBe(true);
    expect(Runtime.isWindows('OS X')).toBe(false);
  });

  it('detects Mac OS', () => {
    expect(Runtime.isMacOS('Mac OS')).toBe(true);
  });
});

describe('isWindows', () => {
  it('detects Windows', () => {
    expect(Runtime.isLinux('Windows')).toBe(false);
    expect(Runtime.isMacOS('Windows')).toBe(false);
    expect(Runtime.isWindows('Windows')).toBe(true);
  });

  it('detects Windows 7', () => {
    expect(Runtime.isWindows('windows server 2008 r2 / 7')).toBe(true);
  });
});
