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

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import platform from 'platform';
import {objectHasOwn} from 'ts-extras';

import {BROWSER, WEBAPP_SUPPORTED_BROWSERS} from '../config/commonConfig';

const UNKNOWN_PROPERTY = 'unknown';

export enum OperatingSystem {
  ANDROID = 'OperatingSystem.ANDROID',
  IOS = 'OperatingSystem.IOS',
  LINUX = 'OperatingSystem.LINUX',
  MAC = 'OperatingSystem.MAC',
  WINDOWS = 'OperatingSystem.WINDOWS',
}

export interface OS {
  architecture: string | number;
  family: string;
  version: string;
}

export interface BrowserVersion {
  major: number;
  minor: number;
}

type BrowserDetails = Readonly<Pick<typeof platform, 'name'>>;

export class Runtime {
  public static getPlatform(): typeof platform {
    return platform;
  }

  public static getOSFamily(operatingSystemFamily: string | undefined = Runtime.getOS().family): OperatingSystem {
    const family = isNonEmptyString(operatingSystemFamily) ? operatingSystemFamily.toLowerCase() : '';
    if (family.includes('windows')) {
      return OperatingSystem.WINDOWS;
    }
    if (family.includes('android')) {
      return OperatingSystem.ANDROID;
    }
    if (family.includes('ios')) {
      return OperatingSystem.IOS;
    }
    if (['os x', 'mac os'].includes(family)) {
      return OperatingSystem.MAC;
    }
    return OperatingSystem.LINUX;
  }

  /**
   * NOTE: This converts the browser name to lowercase.
   */
  public static getBrowserName(browserDetails: BrowserDetails = Runtime.getPlatform()): string {
    const name = browserDetails.name;
    return isNonEmptyString(name) ? name.toLowerCase() : UNKNOWN_PROPERTY;
  }

  public static getBrowserVersion(): BrowserVersion {
    const version = Runtime.getPlatform().version;
    const versionString = isNonEmptyString(version) ? version : UNKNOWN_PROPERTY;
    const [majorVersion = UNKNOWN_PROPERTY, minorVersion = UNKNOWN_PROPERTY] = versionString.split('.');
    return {major: parseInt(majorVersion, 10), minor: parseInt(minorVersion, 10)};
  }

  /**
   * NOTE: This converts the User-Agent to lowercase.
   */
  public static getUserAgent(): string {
    const userAgent = Runtime.getPlatform().ua;
    return isNonEmptyString(userAgent) ? userAgent.toLowerCase() : UNKNOWN_PROPERTY;
  }

  public static isWebappSupportedBrowser(): boolean {
    if (Runtime.isFranz()) {
      return false;
    }

    return Object.entries(WEBAPP_SUPPORTED_BROWSERS).some(([browser, supportedVersion]) => {
      const isBrowserSupported = Runtime.getBrowserName() === browser;
      const currentVersion = Runtime.getBrowserVersion();
      const isSupportedMajorVersion = currentVersion.major >= supportedVersion.major;
      const isHigherMajorVersion = currentVersion.major > supportedVersion.major;
      const isSupportedMinorVersion = isHigherMajorVersion || currentVersion.minor >= supportedVersion.minor;
      return isBrowserSupported && isSupportedMajorVersion && isSupportedMinorVersion;
    });
  }

  public static getOS(): OS {
    return {
      architecture: UNKNOWN_PROPERTY,
      family: UNKNOWN_PROPERTY,
      version: UNKNOWN_PROPERTY,
      ...platform.os,
    };
  }

  public static isSupportingWebSockets = (): boolean => {
    try {
      return 'WebSocket' in window;
    } catch {
      return false;
    }
  };

  public static isSupportingClipboard = (): boolean => {
    return navigator.clipboard !== undefined;
  };

  public static isSupportingIndexedDb = (): boolean => {
    try {
      return window.indexedDB !== undefined;
    } catch {
      return false;
    }
  };

  public static isStagingEnvironment = (): boolean => {
    return window.location.hostname.includes('staging');
  };

  public static isEdgeEnvironment = (): boolean => {
    return window.location.hostname.includes('edge');
  };

  public static isSupportingLegacyCalling = (): boolean => {
    return (
      Runtime.isSupportingRTCPeerConnection() &&
      Runtime.isSupportingRTCDataChannel() &&
      Runtime.isSupportingUserMedia() &&
      Runtime.isSupportingWebSockets()
    );
  };

  public static isSupportingConferenceCalling = (): boolean => {
    /*
     * The API 'createEncodedVideoStreams' is important for Chrome 83 but got
     * deprecated in Chrome 86 in favor of 'createEncodedStreams'. The
     * 'createEncodedVideoStreams' API will be completely removed in
     * Chrome 88+.
     */
    const isSupportingEncodedVideoStreams = objectHasOwn(RTCRtpSender.prototype, 'createEncodedVideoStreams');
    const isSupportingEncodedStreams = objectHasOwn(RTCRtpSender.prototype, 'createEncodedStreams');
    return isSupportingEncodedStreams || isSupportingEncodedVideoStreams;
  };

  public static isSupportingRTCPeerConnection = (): boolean => {
    return 'RTCPeerConnection' in window;
  };

  public static isSupportingRTCDataChannel = (): boolean => {
    if (!Runtime.isSupportingRTCPeerConnection()) {
      return false;
    }
    return (
      window.RTCPeerConnection.prototype !== undefined &&
      window.RTCPeerConnection.prototype.createDataChannel !== undefined
    );
  };

  public static isSupportingUserMedia = (): boolean => {
    return 'mediaDevices' in navigator && 'getUserMedia' in navigator.mediaDevices;
  };

  public static isSupportingDisplayMedia = (): boolean => {
    return 'mediaDevices' in navigator && 'getDisplayMedia' in navigator.mediaDevices;
  };

  public static isSupportingScreensharing = (): boolean => {
    const desktopCapturer = (window as unknown as {desktopCapturer?: unknown}).desktopCapturer;
    const hasScreenCaptureAPI =
      !isNullOrUndefined(desktopCapturer) || (Runtime.isSupportingUserMedia() && Runtime.isSupportingDisplayMedia());
    return hasScreenCaptureAPI || Runtime.isFirefox();
  };

  public static isSupportingPermissions = (): boolean => {
    return navigator.permissions !== undefined;
  };

  public static isSupportingNotifications = (): boolean => {
    const notificationNotSupported = window.Notification === undefined;
    if (notificationNotSupported) {
      return false;
    }

    const requestPermissionNotSupported = window.Notification.requestPermission === undefined;
    return requestPermissionNotSupported ? false : document.visibilityState !== undefined;
  };

  public static isChrome(browserDetails?: BrowserDetails): boolean {
    return Runtime.getBrowserName(browserDetails) === BROWSER.CHROME;
  }

  public static isEdge(browserDetails?: BrowserDetails): boolean {
    return Runtime.getBrowserName(browserDetails) === BROWSER.MS_EDGE;
  }

  public static isFirefox(browserDetails?: BrowserDetails): boolean {
    return Runtime.getBrowserName(browserDetails) === BROWSER.FIREFOX;
  }

  public static isInternetExplorer(browserDetails?: BrowserDetails): boolean {
    return Runtime.getBrowserName(browserDetails) === BROWSER.IE;
  }

  public static isOpera(browserDetails?: BrowserDetails): boolean {
    return Runtime.getBrowserName(browserDetails) === BROWSER.OPERA;
  }

  public static isSafari(browserDetails?: BrowserDetails): boolean {
    return Runtime.getBrowserName(browserDetails) === BROWSER.SAFARI;
  }

  public static isDesktopOS(): boolean {
    return Runtime.isMacOS() || Runtime.isWindows() || Runtime.isLinux();
  }

  public static isElectron(browserDetails?: BrowserDetails): boolean {
    return Runtime.getBrowserName(browserDetails) === BROWSER.ELECTRON;
  }

  public static isNode(): boolean {
    return typeof process === 'object';
  }

  public static isDesktopApp(): boolean {
    return Runtime.isElectron() && Runtime.getUserAgent().includes('wire');
  }

  public static isFranz(): boolean {
    return Runtime.isElectron() && Runtime.getUserAgent().includes('franz');
  }

  public static isMacOS(operatingSystemFamily?: string): boolean {
    return Runtime.getOSFamily(operatingSystemFamily) === OperatingSystem.MAC;
  }

  public static isWindows(operatingSystemFamily?: string): boolean {
    return Runtime.getOSFamily(operatingSystemFamily) === OperatingSystem.WINDOWS;
  }

  public static isLinux(operatingSystemFamily?: string): boolean {
    return Runtime.getOSFamily(operatingSystemFamily) === OperatingSystem.LINUX;
  }

  public static isMobileOS(operatingSystemFamily?: string): boolean {
    return Runtime.isAndroid(operatingSystemFamily) || Runtime.isIOS(operatingSystemFamily);
  }

  public static isAndroid(operatingSystemFamily?: string): boolean {
    return Runtime.getOSFamily(operatingSystemFamily) === OperatingSystem.ANDROID;
  }

  public static isIOS(operatingSystemFamily?: string): boolean {
    return Runtime.getOSFamily(operatingSystemFamily) === OperatingSystem.IOS;
  }
}
