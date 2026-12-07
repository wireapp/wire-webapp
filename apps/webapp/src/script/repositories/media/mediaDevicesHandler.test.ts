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

import {fn, restoreAllMocks, spyOn, type Mock} from '@vitest/spy';

import {MediaDeviceType} from './mediaDeviceType';
import {MediaDevicesHandler} from './mediaDevicesHandler';
import {isUndefined} from '@sindresorhus/is';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {mediaDevicesStore} from './useMediaDevicesStore';
import {loadValue, storeValue} from '../../util/storageUtil';

/* npx jest --config apps/webapp/jest.config.ts --runTestsByPath src/script/repositories/media/mediaDevicesHandler.test.ts */
describe('MediaDevicesHandler', () => {
  /**
   * Test data from a real-world scenario:
   * - Laptop webcam (Lenovo EasyCamera)
   * - Laptop microphone (Realtek High Definition Audio)
   * - USB webcam (Logitech HD Webcam C270)
   * - Bluetooth Headset (Bose QuietComfort)
   * - Two external monitors (DELL U2713HM)
   *
   * In total:
   * - 2 cameras
   * - 3 microphones
   * - 4 speakers
   *
   * However the devices which look like duplicates in fact refer to different
   * settings a user can make in the operation system, so we shouldn't filter
   * them.
   */
  const realWorldTestSetup = {
    microphones: [
      {
        deviceId: 'default',
        groupId: '9d8426d64dd15ca6966cb3182371e259283b1dcef969e2b624d26a4552c0b4d3',
        kind: MediaDeviceType.AUDIO_INPUT,
        label: 'Default - Microphone (HD Webcam C270) (046d:0825)',
      },
      {
        deviceId: 'communications',
        groupId: 'af428bcaa9e9900c935395d334818e98062dd4e49f3eec6443ba1f0a09461132',
        kind: MediaDeviceType.AUDIO_INPUT,
        label: 'Communications - Headset (Bose QuietComfort Hands-Free) (Bluetooth)',
      },
      {
        deviceId: '38b330ab6fd0091eaca57eb00f4231418393d8e71ff8e55fb228dc218773f2bc',
        groupId: 'af428bcaa9e9900c935395d334818e98062dd4e49f3eec6443ba1f0a09461132',
        kind: MediaDeviceType.AUDIO_INPUT,
        label: 'Headset (Bose QuietComfort Hands-Free) (Bluetooth)',
      },
      {
        deviceId: '2a6eb6f699bffde4cb8eb3c0249b398fe6314669ab19b81e6993d232fcfd9b81',
        groupId: 'ea09ec3f5571b2b2268e8c6f9b98120a8a43bf29f3c38b344a96a23e8382b3f3',
        kind: MediaDeviceType.AUDIO_INPUT,
        label: 'Microphonearray (Realtek High Definition Audio)',
      },
      {
        deviceId: 'bf3908cde3bb950469ff594c76d0896beed01a2d670549549327e3f8f33d4f47',
        groupId: '9d8426d64dd15ca6966cb3182371e259283b1dcef969e2b624d26a4552c0b4d3',
        kind: MediaDeviceType.AUDIO_INPUT,
        label: 'Microphone (HD Webcam C270) (046d:0825)',
      },
    ],
    cameras: [
      {
        deviceId: '22aed33748e8832f9010ae0ae97b56dfda51ef42784dd354d11e068a14452d91',
        groupId: 'f07604beddf27565f236bf93eb2ab713db2ec2df03278d8c1eb14f4f1ce841d8',
        kind: MediaDeviceType.VIDEO_INPUT,
        label: 'Lenovo EasyCamera (5986:068c)',
      },
      {
        deviceId: 'd52247ce9f08ada2109f11906f00992f27f964ce850793460d34ed7981348c47',
        groupId: '9d8426d64dd15ca6966cb3182371e259283b1dcef969e2b624d26a4552c0b4d3',
        kind: MediaDeviceType.VIDEO_INPUT,
        label: 'Logitech HD Webcam C270 (046d:0825)',
      },
    ],
    speakers: [
      {
        deviceId: 'default',
        groupId: 'bf1ec0df3fe711fab2128c22b19d3b86e0963d302deee84b171f84c9e2417858',
        kind: MediaDeviceType.AUDIO_OUTPUT,
        label: 'Default - Headset (Bose QuietComfort Stereo) (Bluetooth)',
      },
      {
        deviceId: 'communications',
        groupId: 'bf1ec0df3fe711fab2128c22b19d3b86e0963d302deee84b171f84c9e2417858',
        kind: MediaDeviceType.AUDIO_OUTPUT,
        label: 'Communications - Headset (Bose QuietComfort Stereo) (Bluetooth)',
      },
      {
        deviceId: 'bb00aceb5a214799cca4d11f10827d60a3462069cd227f8c7874ef60c1401ef0',
        groupId: 'd16c859ff680089ca8e155e5ecae18aa2582f0ee4a53d02ca3ab1708fe5fb4d0',
        kind: MediaDeviceType.AUDIO_OUTPUT,
        label: 'DELL U2713HM (Intel(R) Display-Audio)',
      },
      {
        deviceId: 'e6bc5cff184fcf11c10a1800c5079c24da038461facd73122e9bc9158afded26',
        groupId: 'bf1ec0df3fe711fab2128c22b19d3b86e0963d302deee84b171f84c9e2417858',
        kind: MediaDeviceType.AUDIO_OUTPUT,
        label: 'Headset (Bose QuietComfort Stereo) (Bluetooth)',
      },
      {
        deviceId: 'af7da4f952304dfeec3aa5a77141decb309f3e8a1f8e94834e9ec746205bf049',
        groupId: 'ea09ec3f5571b2b2268e8c6f9b98120a8a43bf29f3c38b344a96a23e8382b3f3',
        kind: MediaDeviceType.AUDIO_OUTPUT,
        label: 'Speaker (Realtek High Definition Audio)',
      },
      {
        deviceId: '2bc694541adf32e336123e5027d991200d939209a13080818132409279b95afb',
        groupId: '3a7a22368d6425475421fc42cd9052bf3297b53d65e6b7b329f180a9cc90ae99',
        kind: MediaDeviceType.AUDIO_OUTPUT,
        label: 'DELL U2713HM (Intel(R) Display-Audio)',
      },
      {
        deviceId: '1c8c3b8d8e33dc9cc2ea9dc3bc5144f717e2bc45d7d52a22a4148830ca44b7f9',
        groupId: 'bf1ec0df3fe711fab2128c22b19d3b86e0963d302deee84b171f84c9e2417858',
        kind: MediaDeviceType.AUDIO_OUTPUT,
        label: 'Headset (Bose QuietComfort Stereo) (Bluetooth)',
      },
    ],
  };

  const fakeWorldTestSetup = {
    cameras: [
      {deviceId: 'camera1', kind: MediaDeviceType.VIDEO_INPUT, label: 'Camera 1', groupId: '1'},
      {deviceId: 'camera2', kind: MediaDeviceType.VIDEO_INPUT, label: 'Camera 2', groupId: '2'},
    ],
    speakers: [
      {deviceId: 'speaker1', kind: MediaDeviceType.AUDIO_OUTPUT, label: 'Speaker 1', groupId: '1'},
      {deviceId: 'speaker2', kind: MediaDeviceType.AUDIO_OUTPUT, label: 'Speaker 2', groupId: '2'},
    ],
    microphones: [
      {deviceId: 'default', kind: MediaDeviceType.AUDIO_INPUT, label: 'Default - Microphone', groupId: 'default'},
      {deviceId: 'mic1', kind: MediaDeviceType.AUDIO_INPUT, label: 'Mic 1', groupId: '1'},
      {deviceId: 'mic2', kind: MediaDeviceType.AUDIO_INPUT, label: 'Mic 2', groupId: '2'},
    ],
  };

  let enumerateDevicesSpy: Mock;
  let fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
  let mediaDevicesApi: MediaDevices;
  let originalDeviceChangeHandlerDescriptor: PropertyDescriptor | undefined;
  let originalEnumerateDevicesDescriptor: PropertyDescriptor | undefined;
  let originalGetUserMediaDescriptor: PropertyDescriptor | undefined;
  let createdMediaDevicesProperty: boolean;
  let replacedEnumerateDevicesValue: boolean;
  let unsubscribeStoreSubscriptions: Array<() => void>;

  beforeEach(() => {
    localStorage.clear();
    const store = mediaDevicesStore.getState();
    store.resetDevices();
    store.resetSelections();

    fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    unsubscribeStoreSubscriptions = [];
    const originalSubscribe = mediaDevicesStore.subscribe.bind(mediaDevicesStore);
    spyOn(mediaDevicesStore, 'subscribe').mockImplementation(listener => {
      const unsubscribe = originalSubscribe(listener);
      unsubscribeStoreSubscriptions.push(unsubscribe);

      return unsubscribe;
    });
    createdMediaDevicesProperty = false;
    replacedEnumerateDevicesValue = false;
    originalDeviceChangeHandlerDescriptor = undefined;
    originalEnumerateDevicesDescriptor = undefined;
    originalGetUserMediaDescriptor = undefined;
    const existingMediaDevices = navigator.mediaDevices;
    if (existingMediaDevices === undefined) {
      mediaDevicesApi = {
        enumerateDevices: fn<MediaDevices['enumerateDevices']>(),
        getUserMedia: fn<MediaDevices['getUserMedia']>(),
        ondevicechange: null,
      } as unknown as MediaDevices;
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: mediaDevicesApi,
      });
      createdMediaDevicesProperty = true;
      enumerateDevicesSpy = mediaDevicesApi.enumerateDevices as Mock;
    } else {
      mediaDevicesApi = existingMediaDevices;
      originalEnumerateDevicesDescriptor = Object.getOwnPropertyDescriptor(mediaDevicesApi, 'enumerateDevices');
      originalGetUserMediaDescriptor = Object.getOwnPropertyDescriptor(mediaDevicesApi, 'getUserMedia');
      if (!('getUserMedia' in mediaDevicesApi)) {
        Object.defineProperty(mediaDevicesApi, 'getUserMedia', {
          configurable: true,
          writable: true,
          value: fn<MediaDevices['getUserMedia']>(),
        });
      }
      if (originalEnumerateDevicesDescriptor?.configurable === true && 'value' in originalEnumerateDevicesDescriptor) {
        enumerateDevicesSpy = fn<MediaDevices['enumerateDevices']>();
        Object.defineProperty(mediaDevicesApi, 'enumerateDevices', {
          configurable: originalEnumerateDevicesDescriptor.configurable,
          enumerable: originalEnumerateDevicesDescriptor.enumerable,
          writable: originalEnumerateDevicesDescriptor.writable,
          value: enumerateDevicesSpy,
        });
        replacedEnumerateDevicesValue = true;
      } else {
        enumerateDevicesSpy = spyOn(mediaDevicesApi, 'enumerateDevices') as Mock;
      }
    }
    enumerateDevicesSpy.mockClear();
    originalDeviceChangeHandlerDescriptor = Object.getOwnPropertyDescriptor(mediaDevicesApi, 'ondevicechange');
  });

  afterEach(async () => {
    await fireAndForgetInvoker.waitUntilAllSettled();
    unsubscribeStoreSubscriptions.forEach(unsubscribe => {
      unsubscribe();
    });
    restoreAllMocks();

    if (originalDeviceChangeHandlerDescriptor === undefined) {
      Reflect.deleteProperty(mediaDevicesApi, 'ondevicechange');
    } else {
      Object.defineProperty(mediaDevicesApi, 'ondevicechange', originalDeviceChangeHandlerDescriptor);
    }
    if (replacedEnumerateDevicesValue && originalEnumerateDevicesDescriptor !== undefined) {
      Object.defineProperty(mediaDevicesApi, 'enumerateDevices', originalEnumerateDevicesDescriptor);
    }
    if (originalGetUserMediaDescriptor === undefined && 'getUserMedia' in mediaDevicesApi) {
      Reflect.deleteProperty(mediaDevicesApi, 'getUserMedia');
    } else if (originalGetUserMediaDescriptor !== undefined) {
      Object.defineProperty(mediaDevicesApi, 'getUserMedia', originalGetUserMediaDescriptor);
    }

    if (createdMediaDevicesProperty) {
      Reflect.deleteProperty(navigator, 'mediaDevices');
    }

    localStorage.clear();
  });
  describe('refreshMediaDevices', () => {
    it('does not filter duplicate microphones', async () => {
      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          {
            deviceId: 'default',
            groupId: 'a7392890d1200b83c3c786d6a08f89b28908493694a2cf014d0cf74e62b4f404',
            kind: MediaDeviceType.AUDIO_INPUT,
            label: 'Default - Desktop Microphone (Microsoft® LifeCam Studio(TM)) (045e:0772)',
          },
          {
            deviceId: 'communications',
            groupId: 'a7392890d1200b83c3c786d6a08f89b28908493694a2cf014d0cf74e62b4f404',
            kind: MediaDeviceType.AUDIO_INPUT,
            label: 'Communications - Desktop Microphone (Microsoft® LifeCam Studio(TM)) (045e:0772)',
          },
          {
            deviceId: 'c2f7f56ce1d142a4fe13d5bb42e355b7a0ed7de88d1aa93e196ab0b011a183cd',
            groupId: 'a7392890d1200b83c3c786d6a08f89b28908493694a2cf014d0cf74e62b4f404',
            kind: MediaDeviceType.AUDIO_INPUT,
            label: 'Desktop Microphone (Microsoft® LifeCam Studio(TM)) (045e:0772)',
          },
        ]),
      );

      const devicesHandler = new MediaDevicesHandler(fireAndForgetInvoker);
      await devicesHandler.initializeMediaDevices(true);
      await fireAndForgetInvoker.waitUntilAllSettled();

      const audioInputDevices = mediaDevicesStore.getState().audio.input.devices;
      expect(audioInputDevices.length).toBe(3);
    });

    it('does not filter duplicate speakers', async () => {
      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          ...realWorldTestSetup.cameras,
          ...realWorldTestSetup.microphones,
          ...realWorldTestSetup.speakers,
        ]),
      );

      const devicesHandler = new MediaDevicesHandler(fireAndForgetInvoker);
      await devicesHandler.initializeMediaDevices(true);

      const {
        video: {
          input: {devices: videoInputDevices},
        },
        audio: {
          input: {devices: audioInputDevices},
          output: {devices: audioOutputDevices},
        },
      } = mediaDevicesStore.getState();

      expect(videoInputDevices.length).toBe(realWorldTestSetup.cameras.length);
      expect(audioInputDevices.length).toBe(realWorldTestSetup.microphones.length);
      expect(audioOutputDevices.length).toBe(realWorldTestSetup.speakers.length);

      expect(audioOutputDevices).toEqual(realWorldTestSetup.speakers as any);
    });
  });

  describe('initializeMediaDevices', () => {
    it('loads available devices and listens to input devices changes', async () => {
      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          ...fakeWorldTestSetup.cameras,
          ...fakeWorldTestSetup.microphones,
          ...fakeWorldTestSetup.speakers,
        ]),
      );

      const devicesHandler = new MediaDevicesHandler(fireAndForgetInvoker);
      await devicesHandler.initializeMediaDevices(true);
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(enumerateDevicesSpy).toHaveBeenCalledTimes(2);

      let {
        video: {
          input: {devices: videoInputDevices},
        },
        audio: {
          output: {devices: audioOutputDevices},
        },
      } = mediaDevicesStore.getState();
      expect(videoInputDevices).toEqual(fakeWorldTestSetup.cameras);
      expect(audioOutputDevices).toEqual(fakeWorldTestSetup.speakers);

      const newCameras = [{deviceId: 'newcamera', kind: MediaDeviceType.VIDEO_INPUT, label: 'New camera'}];
      enumerateDevicesSpy.mockReturnValue(Promise.resolve(newCameras));
      const deviceChangeHandler = requireValueForTest(navigator.mediaDevices.ondevicechange);
      deviceChangeHandler.call(navigator.mediaDevices, new Event('devicechange'));
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(enumerateDevicesSpy).toHaveBeenCalledTimes(3);
      const refreshedMediaDevices = mediaDevicesStore.getState();
      expect(refreshedMediaDevices.video.input.devices).toEqual(newCameras);
      expect(refreshedMediaDevices.audio.output.devices).toEqual([]);
    });
  });

  describe('physical device preferences', () => {
    it('restores a persisted preferred microphone when it is available', async () => {
      const preferredMicrophoneId = 'mic2';
      storeValue(MediaDeviceType.AUDIO_INPUT, preferredMicrophoneId);
      storeValue(`${MediaDeviceType.AUDIO_INPUT}-fave`, [preferredMicrophoneId]);
      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          ...fakeWorldTestSetup.cameras,
          ...fakeWorldTestSetup.microphones,
          ...fakeWorldTestSetup.speakers,
        ]),
      );

      const devicesHandler = new MediaDevicesHandler(fireAndForgetInvoker);
      await devicesHandler.initializeMediaDevices(true);

      const audioInputState = mediaDevicesStore.getState().audio.input;
      expect(audioInputState.activeId).toBe(preferredMicrophoneId);
      expect(audioInputState.preferredId).toBe(preferredMicrophoneId);
      expect(loadValue(MediaDeviceType.AUDIO_INPUT)).toBe(preferredMicrophoneId);
      expect(loadValue<string[]>(`${MediaDeviceType.AUDIO_INPUT}-fave`)).toEqual([preferredMicrophoneId]);
    });

    it('preserves a persisted preferred microphone while it is unavailable during initial enumeration', async () => {
      const preferredMicrophoneId = 'mic2';
      const initiallyAvailableDevices = [
        ...fakeWorldTestSetup.cameras,
        ...fakeWorldTestSetup.microphones.filter(device => {
          return device.deviceId !== preferredMicrophoneId;
        }),
        ...fakeWorldTestSetup.speakers,
      ];
      const allDevices = [
        ...fakeWorldTestSetup.cameras,
        ...fakeWorldTestSetup.microphones,
        ...fakeWorldTestSetup.speakers,
      ];
      storeValue(MediaDeviceType.AUDIO_INPUT, preferredMicrophoneId);
      storeValue(`${MediaDeviceType.AUDIO_INPUT}-fave`, [preferredMicrophoneId]);
      let completeInitialEnumeration: ((devices: typeof initiallyAvailableDevices) => void) | undefined;
      const initialEnumeration = new Promise<typeof initiallyAvailableDevices>(resolve => {
        completeInitialEnumeration = resolve;
      });
      enumerateDevicesSpy.mockReturnValue(initialEnumeration);

      const devicesHandler = new MediaDevicesHandler(fireAndForgetInvoker);
      if (isUndefined(completeInitialEnumeration)) {
        throw new Error('Expected the initial media-device enumeration to be pending');
      }
      completeInitialEnumeration(initiallyAvailableDevices);
      await initialEnumeration;

      let audioInputState = mediaDevicesStore.getState().audio.input;
      expect(audioInputState.activeId).toBe('default');
      expect(audioInputState.preferredId).toBe(preferredMicrophoneId);
      expect(loadValue(MediaDeviceType.AUDIO_INPUT)).toBe(preferredMicrophoneId);
      expect(loadValue<string[]>(`${MediaDeviceType.AUDIO_INPUT}-fave`)).toEqual([preferredMicrophoneId]);

      enumerateDevicesSpy.mockReturnValue(Promise.resolve(allDevices));
      await devicesHandler.refreshMediaDevices(false);

      audioInputState = mediaDevicesStore.getState().audio.input;
      expect(audioInputState.activeId).toBe(preferredMicrophoneId);
      expect(audioInputState.preferredId).toBe(preferredMicrophoneId);
      expect(loadValue(MediaDeviceType.AUDIO_INPUT)).toBe(preferredMicrophoneId);
      expect(loadValue<string[]>(`${MediaDeviceType.AUDIO_INPUT}-fave`)).toEqual([preferredMicrophoneId]);
    });

    it('preserves a preferred microphone while it is temporarily unavailable and restores it when it returns', async () => {
      const preferredMicrophoneId = 'mic2';
      const defaultMicrophoneId = 'mic1';
      storeValue(MediaDeviceType.AUDIO_INPUT, preferredMicrophoneId);
      storeValue(`${MediaDeviceType.AUDIO_INPUT}-fave`, [preferredMicrophoneId]);
      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          ...fakeWorldTestSetup.cameras,
          ...fakeWorldTestSetup.microphones,
          ...fakeWorldTestSetup.speakers,
        ]),
      );

      const devicesHandler = new MediaDevicesHandler(fireAndForgetInvoker);
      await devicesHandler.initializeMediaDevices(true);

      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          ...fakeWorldTestSetup.cameras,
          ...fakeWorldTestSetup.microphones.filter(device => {
            return device.deviceId === defaultMicrophoneId;
          }),
          ...fakeWorldTestSetup.speakers,
        ]),
      );
      await devicesHandler.refreshMediaDevices(false);

      let audioInputState = mediaDevicesStore.getState().audio.input;
      expect(audioInputState.activeId).toBe(defaultMicrophoneId);
      expect(audioInputState.preferredId).toBe(preferredMicrophoneId);
      expect(loadValue(MediaDeviceType.AUDIO_INPUT)).toBe(preferredMicrophoneId);
      expect(loadValue<string[]>(`${MediaDeviceType.AUDIO_INPUT}-fave`)).toEqual([preferredMicrophoneId]);

      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          ...fakeWorldTestSetup.cameras,
          ...fakeWorldTestSetup.microphones,
          ...fakeWorldTestSetup.speakers,
        ]),
      );
      await devicesHandler.refreshMediaDevices(false);

      audioInputState = mediaDevicesStore.getState().audio.input;
      expect(audioInputState.activeId).toBe(preferredMicrophoneId);
      expect(audioInputState.preferredId).toBe(preferredMicrophoneId);
      expect(loadValue(MediaDeviceType.AUDIO_INPUT)).toBe(preferredMicrophoneId);
      expect(loadValue<string[]>(`${MediaDeviceType.AUDIO_INPUT}-fave`)).toEqual([preferredMicrophoneId]);
    });

    it('persists an explicit default microphone selection after an automatic fallback', async () => {
      const preferredMicrophoneId = 'mic2';
      const defaultMicrophoneId = 'default';
      storeValue(MediaDeviceType.AUDIO_INPUT, preferredMicrophoneId);
      storeValue(`${MediaDeviceType.AUDIO_INPUT}-fave`, [preferredMicrophoneId]);
      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          ...fakeWorldTestSetup.cameras,
          ...fakeWorldTestSetup.microphones,
          ...fakeWorldTestSetup.speakers,
        ]),
      );

      const devicesHandler = new MediaDevicesHandler(fireAndForgetInvoker);
      await devicesHandler.initializeMediaDevices(true);

      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          ...fakeWorldTestSetup.cameras,
          ...fakeWorldTestSetup.microphones.filter(device => {
            return device.deviceId === defaultMicrophoneId;
          }),
          ...fakeWorldTestSetup.speakers,
        ]),
      );
      await devicesHandler.refreshMediaDevices(false);

      let audioInputState = mediaDevicesStore.getState().audio.input;
      expect(audioInputState.activeId).toBe(defaultMicrophoneId);
      expect(audioInputState.preferredId).toBe(preferredMicrophoneId);
      expect(loadValue(MediaDeviceType.AUDIO_INPUT)).toBe(preferredMicrophoneId);
      expect(loadValue<string[]>(`${MediaDeviceType.AUDIO_INPUT}-fave`)).toEqual([preferredMicrophoneId]);

      const audioInputStore = mediaDevicesStore.getState();
      audioInputStore.setAudioInputDeviceId(defaultMicrophoneId);

      audioInputState = mediaDevicesStore.getState().audio.input;
      expect(audioInputState.activeId).toBe(defaultMicrophoneId);
      expect(audioInputState.preferredId).toBe(defaultMicrophoneId);
      expect(loadValue(MediaDeviceType.AUDIO_INPUT)).toBe(defaultMicrophoneId);
      expect(loadValue<string[]>(`${MediaDeviceType.AUDIO_INPUT}-fave`)).toEqual([
        defaultMicrophoneId,
        preferredMicrophoneId,
      ]);
    });
  });

  describe('currentAvailableDeviceId', () => {
    it('only exposes available device', async () => {
      enumerateDevicesSpy.mockReturnValue(
        Promise.resolve([
          ...fakeWorldTestSetup.cameras,
          ...fakeWorldTestSetup.microphones,
          ...fakeWorldTestSetup.speakers,
        ]),
      );

      const devicesHandler = new MediaDevicesHandler(fireAndForgetInvoker);
      await devicesHandler.initializeMediaDevices(true);

      const store = mediaDevicesStore.getState();
      const firstCamera = fakeWorldTestSetup.cameras.at(0);
      const firstMicrophone = fakeWorldTestSetup.microphones.at(0);
      const firstSpeaker = fakeWorldTestSetup.speakers.at(0);
      const secondSpeaker = fakeWorldTestSetup.speakers.at(1);

      if (
        isUndefined(firstCamera) ||
        isUndefined(firstMicrophone) ||
        isUndefined(firstSpeaker) ||
        isUndefined(secondSpeaker)
      ) {
        throw new Error('Expected the fake media-device setup to contain enough devices');
      }

      store.setVideoInputDeviceId(firstCamera.deviceId);
      expect(mediaDevicesStore.getState().video.input.activeId).toBe(firstCamera.deviceId);
      expect(mediaDevicesStore.getState().video.input.preferredId).toBe(firstCamera.deviceId);

      store.setAudioInputDeviceId(firstMicrophone.deviceId);
      expect(mediaDevicesStore.getState().audio.input.activeId).toBe(firstMicrophone.deviceId);
      expect(mediaDevicesStore.getState().audio.input.preferredId).toBe(firstMicrophone.deviceId);

      store.setAudioOutputDeviceId(firstSpeaker.deviceId);
      expect(mediaDevicesStore.getState().audio.output.activeId).toBe(firstSpeaker.deviceId);
      expect(mediaDevicesStore.getState().audio.output.preferredId).toBe(firstSpeaker.deviceId);

      store.setAudioOutputDeviceId(secondSpeaker.deviceId);
      expect(mediaDevicesStore.getState().audio.output.activeId).toBe(secondSpeaker.deviceId);
      expect(mediaDevicesStore.getState().audio.output.preferredId).toBe(secondSpeaker.deviceId);

      store.setAudioOutputDeviceId('inexistant-id');
      expect(mediaDevicesStore.getState().audio.output.activeId).toBe(
        MediaDevicesHandler.CONFIG.DEFAULT_DEVICE.audiooutput,
      );
      expect(mediaDevicesStore.getState().audio.output.preferredId).toBe(secondSpeaker.deviceId);
    });
  });
});
