/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import React, {useCallback, useEffect, useMemo, useRef, useState, type FunctionComponent} from 'react';

import {isNan, isNullOrUndefined} from '@sindresorhus/is';
import classNames from 'classnames';
import {container} from 'tsyringe';
import {useStore} from 'zustand';

import {CALL_TYPE} from '@wireapp/avs';

import {EmojisBar} from './emojisBar/emojisBar';
import {VideoCallCancelButton} from './videoCallCancelButton/videoCallCancelButton';
import {
  moreControlsWrapperStyles,
  videoControlActiveStyles,
  videoControlDisabledStyles,
  videoControlInActiveStyles,
  videoControlsWrapperStyles,
  videoOptionsBackdropStyles,
  videoOptionsMenuStyles,
  videoOptionsRowIconStyles,
  videoOptionsSheetStyles,
} from './videoControls.styles';
import {VideoControlsSelect} from './videoControlsSelect/videoControlsSelect';

import {Config} from '../../../config';
import {isCallViewOption} from '../../../guards/callView';
import {isMediaDevice} from '../../../guards/mediaDevice';
import {useActiveWindowMatchMedia} from '../../../hooks/useActiveWindowMatchMedia';
import {useUserPropertyValue} from '../../../hooks/useUserProperty';
import {useApplicationContext} from '../../../page/rootProvider';
import {Call} from '../../../repositories/calling/call';
import {CallingViewMode, CallState} from '../../../repositories/calling/callState';
import type {LiveCaptionsController} from '../../../repositories/calling/liveCaptions/liveCaptionsController';
import {
  findLiveCaptionsLanguage,
  liveCaptionsLanguages,
} from '../../../repositories/calling/liveCaptions/liveCaptionsLanguage';
import {Participant} from '../../../repositories/calling/participant';
import {Conversation} from '../../../repositories/entity/conversation';
import type {ElectronDesktopCapturerSource} from '../../../repositories/media/desktopCapturerSource';
import {MediaDevicesHandler} from '../../../repositories/media/mediaDevicesHandler';
import {useBackgroundEffectsStore} from '../../../repositories/media/useBackgroundEffectsStore';
import {useMediaDevicesStore} from '../../../repositories/media/useMediaDevicesStore';
import {
  BackgroundEffectSelection,
  DEFAULT_BACKGROUND_EFFECT,
  DEFAULT_BUILTIN_BACKGROUND_ID,
} from '../../../repositories/media/videoBackgroundEffects';
import {PropertiesRepository} from '../../../repositories/properties/propertiesRepository';
import {PROPERTIES_TYPE} from '../../../repositories/properties/propertiesType';
import {TeamState} from '../../../repositories/team/teamState';
import {ContextMenuEntry, showContextMenu} from '../../../ui/contextMenu';
import {BlurHighIcon} from '../../../uiKit/dataDisplay/icon/blurHighIcon';
import {BlurLowIcon} from '../../../uiKit/dataDisplay/icon/blurLowIcon';
import {CircleIcon} from '../../../uiKit/dataDisplay/icon/circleIcon';
import {EmojiIcon} from '../../../uiKit/dataDisplay/icon/emojiIcon';
import {GridIcon} from '../../../uiKit/dataDisplay/icon/gridIcon';
import {ImageIcon} from '../../../uiKit/dataDisplay/icon/imageIcon';
import {LiveCaptionsIcon} from '../../../uiKit/dataDisplay/icon/liveCaptionsIcon';
import {MoreIcon} from '../../../uiKit/dataDisplay/icon/moreIcon';
import {RaiseHandIcon} from '../../../uiKit/dataDisplay/icon/raiseHandIcon';
import {TabIndex} from '../../../uiKit/utils/enums';
import {QUERY} from '../../../uiKit/utils/mediaQueries';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {handleKeyDown, isEscapeKey, KEY} from '../../../util/keyboardUtil';
import {CallViewTab} from '../../../viewModel/callingViewModel';
import {WebAppEvents} from '../../../webAppEvents';
import * as Icon from '../../icon';

type BackgroundOptionValue = 'none' | 'blur-high' | 'blur-low' | 'virtual' | 'settings';

const BACKGROUND_OPTION_VALUES = new Set<string>(['none', 'blur-high', 'blur-low', 'virtual', 'settings']);
const MIN_PARTICIPANTS_FOR_CALL_VIEW_CONTROL = 2;

const mapValueToEffect = (value: BackgroundOptionValue, lastVirtualBackgroundId: string): BackgroundEffectSelection => {
  switch (value) {
    case 'none':
      return {type: 'none'};
    case 'blur-high':
      return {type: 'blur', level: 'high'};
    case 'blur-low':
      return {type: 'blur', level: 'low'};
    case 'virtual':
      return {type: 'virtual', backgroundId: lastVirtualBackgroundId ?? DEFAULT_BUILTIN_BACKGROUND_ID};
    default:
      return {type: 'none'};
  }
};

const mapEffectToValue = (effect: BackgroundEffectSelection): BackgroundOptionValue => {
  switch (effect.type) {
    case 'blur':
      return effect.level === 'high' ? 'blur-high' : 'blur-low';
    case 'virtual':
    case 'custom':
      return 'virtual';
    default:
      return 'none';
  }
};

/**
 * Maps video input devices to select options.
 */
type MapVideoInputDevicesResult =
  | {label: string; value: string; dataUieName: string; id: string}[]
  | {label: string; value: string; dataUieName: string; id: string; isDisabled: boolean}[];
const mapVideoInputDevices = (
  devices: (MediaDeviceInfo | ElectronDesktopCapturerSource)[],
  translate: ReturnType<typeof useApplicationContext>['translate'],
): MapVideoInputDevicesResult => {
  if (devices.length === 0) {
    return [
      {
        label: translate('videoCallNoCameraAvailable'),
        value: 'no-camera',
        dataUieName: 'no-camera',
        id: 'no-camera',
        isDisabled: true,
      },
    ];
  }

  return devices.map(device => {
    if (isMediaDevice(device)) {
      return {
        label: device.label,
        value: device.deviceId,
        dataUieName: device.deviceId,
        id: device.deviceId,
      };
    }

    return {
      label: device.name,
      value: device.id,
      dataUieName: device.id,
      id: device.id,
    };
  });
};

interface VideoControlsProps {
  activeCallViewTab: string;
  call: Call;
  propertiesRepository: PropertiesRepository;
  isMuted: boolean;
  isParticipantsListOpen: boolean;
  toggleParticipantsList: () => void;
  canShareScreen: boolean;
  conversation: Conversation;
  mediaDevicesHandler: MediaDevicesHandler;
  callState?: CallState;
  teamState?: TeamState;
  minimize: () => void;
  leave: (call: Call) => void;
  toggleMute: (call: Call, muteState: boolean) => void;
  toggleScreenshare: (call: Call) => void;
  toggleCamera: (call: Call) => void;
  toggleIsHandRaised: (isHandRaised: boolean) => void;
  switchMicrophoneInput: (deviceId: string) => void;
  switchSpeakerOutput: (deviceId: string) => void;
  switchVideoBackgroundEffect: (effect: BackgroundEffectSelection) => void;
  switchCameraInput: (deviceId: string) => void;
  setActiveCallViewTab: (tab: CallViewTab) => void;
  setMaximizedParticipant: (call: Call, participant: Participant | null) => void;
  sendEmoji: (emoji: string, call: Call) => void;
  onOpenBackgroundSettings?: () => void;
  isWebGLAvailable: boolean;
  liveCaptions?: LiveCaptionsController;
}

type LiveCaptionsControlProps = {
  readonly call: Call;
  readonly liveCaptions: LiveCaptionsController;
};

export const LiveCaptionsControl: FunctionComponent<LiveCaptionsControlProps> = ({call, liveCaptions}) => {
  const {translate} = useApplicationContext();
  const {status, language} = useStore(liveCaptions.store);
  const [isLanguageMenuOpen, setIsLanguageMenuOpen] = useState(false);
  const languageButtonRef = useRef<HTMLButtonElement>(null);
  const languageMenuRef = useRef<HTMLSpanElement>(null);
  const isEnabled = status !== 'off';

  const languageOptions = [
    {
      label: translate('liveCaptionsSpokenLanguage'),
      options: liveCaptionsLanguages.map(({code, label}) => {
        return {label, value: code};
      }),
    },
  ];

  return (
    <li className="video-controls__item">
      <button
        className="video-controls__button"
        css={isEnabled ? videoControlActiveStyles : videoControlInActiveStyles}
        onClick={() => {
          liveCaptions.toggle(call);
        }}
        type="button"
        data-uie-name="do-toggle-live-captions"
        data-uie-value={isEnabled ? 'active' : 'inactive'}
        role="switch"
        aria-checked={isEnabled}
        title={translate('liveCaptionsTitle')}
      >
        <LiveCaptionsIcon width={16} height={16} />
      </button>
      <button
        className="device-toggle-button"
        ref={languageButtonRef}
        css={isLanguageMenuOpen ? videoControlActiveStyles : videoControlInActiveStyles}
        onClick={event => {
          if (
            event.target !== event.currentTarget &&
            languageMenuRef.current?.contains(event.target as Node) === true
          ) {
            return;
          }
          setIsLanguageMenuOpen(isOpen => {
            return !isOpen;
          });
        }}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setIsLanguageMenuOpen(false);
          }
        }}
        type="button"
        data-uie-name="do-open-live-captions-language"
        aria-label={translate('liveCaptionsSelectLanguage')}
        aria-expanded={isLanguageMenuOpen}
      >
        {isLanguageMenuOpen && (
          <span ref={languageMenuRef}>
            <VideoControlsSelect
              value={{label: language.label, value: language.code}}
              id="select-live-captions-language"
              dataUieName="select-live-captions-language"
              options={languageOptions}
              onChange={option => {
                const selectedLanguage = findLiveCaptionsLanguage(String(option?.value));
                if (selectedLanguage !== undefined) {
                  liveCaptions.selectLanguage(call, selectedLanguage);
                }
                languageButtonRef.current?.focus();
                setIsLanguageMenuOpen(false);
              }}
              onKeyDown={event => {
                if (isEscapeKey(event)) {
                  setIsLanguageMenuOpen(false);
                }
              }}
              menuIsOpen
              wrapperCSS={{marginBottom: 0}}
            />
          </span>
        )}
        <Icon.ChevronIcon css={{height: '16px', ...(!isLanguageMenuOpen && {rotate: '180deg'})}} />
      </button>
    </li>
  );
};

export const VideoControls: FunctionComponent<VideoControlsProps> = ({
  activeCallViewTab,
  call,
  propertiesRepository,
  isMuted,
  isParticipantsListOpen,
  toggleParticipantsList,
  canShareScreen,
  conversation,
  minimize,
  leave,
  toggleMute,
  toggleScreenshare,
  toggleCamera,
  toggleIsHandRaised,
  switchMicrophoneInput,
  switchSpeakerOutput,
  switchVideoBackgroundEffect,
  switchCameraInput,
  setActiveCallViewTab,
  setMaximizedParticipant,
  sendEmoji,
  onOpenBackgroundSettings,
  isWebGLAvailable = true,
  liveCaptions,
  teamState = container.resolve(TeamState),
  callState = container.resolve(CallState),
}: VideoControlsProps) => {
  const {translate} = useApplicationContext();
  const selfParticipant = call.getSelfParticipant();
  const {
    sharesScreen: selfSharesScreen,
    sharesCamera: selfSharesCamera,
    handRaisedAt: selfHandRaisedAt,
  } = useKoSubscribableChildren(selfParticipant, ['sharesScreen', 'sharesCamera', 'handRaisedAt']);
  const {
    ENABLE_PRESS_SPACE_TO_UNMUTE: isPressSpaceToUnmuteEnable,
    ENABLE_IN_CALL_REACTIONS: isInCallReactionsEnable,
    ENABLE_IN_CALL_HAND_RAISE: isInCallHandRaiseEnable,
  } = Config.getConfig().FEATURE;

  const isSelfHandRaised = !isNullOrUndefined(selfHandRaisedAt) && selfHandRaisedAt !== 0 && !isNan(selfHandRaisedAt);

  const {is1to1: is1to1Conversation} = useKoSubscribableChildren(conversation, ['is1to1']);

  const selectedBackgroundEffect =
    useBackgroundEffectsStore(state => {
      return state.preferredEffect;
    }) ?? DEFAULT_BACKGROUND_EFFECT;
  const lastVirtualBackgroundId =
    useBackgroundEffectsStore(state => {
      return state.lastVirtualBackgroundId;
    }) ?? DEFAULT_BUILTIN_BACKGROUND_ID;

  const {participants} = useKoSubscribableChildren(call, ['participants']);

  const [showEmojisBar, setShowEmojisBar] = useState(false);

  const {viewMode, detachedWindow} = useKoSubscribableChildren(callState, ['viewMode', 'detachedWindow']);
  const activeWindow =
    viewMode === CallingViewMode.DETACHED_WINDOW && !isNullOrUndefined(detachedWindow) ? detachedWindow : window;

  const {isVideoCallingEnabled} = useKoSubscribableChildren(teamState, ['isVideoCallingEnabled']);

  const {
    currentCameraDevice,
    currentMicrophoneDevice,
    currentSpeakerDevice,
    videoInputDevices,
    audioInputDevices,
    audioOutputDevices,
  } = useMediaDevicesStore(state => {
    return {
      currentCameraDevice: state.video.input.activeId,
      currentMicrophoneDevice: state.audio.input.activeId,
      currentSpeakerDevice: state.audio.output.activeId,
      videoInputDevices: state.video.input.devices,
      audioInputDevices: state.audio.input.devices,
      audioOutputDevices: state.audio.output.devices,
    };
  });

  const isMobile = useActiveWindowMatchMedia(QUERY.mobile);
  const isDesktop = useActiveWindowMatchMedia(QUERY.desktop);

  const [audioOptionsOpen, setAudioOptionsOpen] = useState(false);
  const [videoOptionsOpen, setVideoOptionsOpen] = useState(false);
  const [isCallViewOpen, setIsCallViewOpen] = useState(false);
  const videoOptionsMenuRef = useRef<HTMLDivElement | null>(null);
  const videoOptionsSheetRef = useRef<HTMLDivElement | null>(null);

  const showToggleVideo =
    isVideoCallingEnabled &&
    (call.initialType === CALL_TYPE.VIDEO || conversation.supportsVideoCall(call.isConference));

  const showSwitchMicrophone = audioInputDevices.length > 1;

  const callViewOptions = [
    {
      label: translate('videoCallOverlayViewModeLabel'),
      options: [
        {
          label: translate('videoCallOverlayViewModeAll'),
          value: CallViewTab.ALL,
        },
        {
          label: translate('videoCallOverlayViewModeSpeakers'),
          value: CallViewTab.SPEAKERS,
        },
      ],
    },
  ];

  const selectedCallViewOption =
    callViewOptions[0].options.find(option => {
      return option.value === activeCallViewTab;
    }) ?? callViewOptions[0].options[0];

  const audioOptions = useMemo(() => {
    return [
      {
        label: translate('videoCallaudioInputMicrophone'),
        options: audioInputDevices.map((device: MediaDeviceInfo | ElectronDesktopCapturerSource) => {
          return isMediaDevice(device)
            ? {
                label: device.label,
                value: `${device.deviceId}-input`,
                dataUieName: `${device.deviceId}-input`,
                id: device.deviceId,
              }
            : {
                label: device.name,
                value: `${device.id}-input`,
                dataUieName: `${device.id}-input`,
                id: device.id,
              };
        }),
      },
      {
        label: translate('videoCallaudioOutputSpeaker'),
        options: audioOutputDevices.map((device: MediaDeviceInfo | ElectronDesktopCapturerSource) => {
          return isMediaDevice(device)
            ? {
                label: device.label,
                value: `${device.deviceId}-output`,
                dataUieName: `${device.deviceId}-output`,
                id: device.deviceId,
              }
            : {
                label: device.name,
                value: `${device.id}-output`,
                dataUieName: `${device.id}-output`,
                id: device.id,
              };
        }),
      },
    ];
  }, [audioInputDevices, audioOutputDevices, translate]);

  const [allMicrophones, allSpeaker] = audioOptions;

  // Helper to get the selected audio options from current device IDs
  const getSelectedAudioOptions = useCallback(() => {
    const microphone =
      allMicrophones.options.find(({id}) => {
        return id === currentMicrophoneDevice;
      }) ?? allMicrophones.options[0];
    const speaker =
      allSpeaker.options.find(({id}) => {
        return id === currentSpeakerDevice;
      }) ?? allSpeaker.options[0];
    return [microphone, speaker];
  }, [allMicrophones, allSpeaker, currentMicrophoneDevice, currentSpeakerDevice]);

  const [selectedAudioOptions, setSelectedAudioOptions] = useState(getSelectedAudioOptions);

  // Sync selectedAudioOptions with store when devices change externally (e.g., device removal/fallback)
  useEffect(() => {
    setSelectedAudioOptions(getSelectedAudioOptions());
  }, [getSelectedAudioOptions]);

  const updateAudioOptions = (selectedOption: string, input: boolean): void => {
    const [selectedMicrophone, selectedSpeaker] = selectedAudioOptions;
    const microphone = input
      ? (allMicrophones.options.find(({value}) => {
          return value === selectedOption;
        }) ?? selectedMicrophone)
      : selectedMicrophone;
    const speaker = !input
      ? (allSpeaker.options.find(({value}) => {
          return value === selectedOption;
        }) ?? selectedSpeaker)
      : selectedSpeaker;

    setSelectedAudioOptions([microphone, speaker]);
    switchMicrophoneInput(microphone.id);
    switchSpeakerOutput(speaker.id);
  };

  const cameraOptions = useMemo(() => {
    const cameraDevices = mapVideoInputDevices(videoInputDevices, translate);
    return [
      {
        label: translate('videoCallvideoInputCamera'),
        options: cameraDevices,
      },
    ];
  }, [translate, videoInputDevices]);

  const selectedCameraOption =
    cameraOptions[0].options.find(({id}) => {
      return id === currentCameraDevice;
    }) ?? cameraOptions[0].options[0];
  const selectedCameraOptions = [selectedCameraOption];

  /**
   * Handles camera device selection from the dropdown.
   *
   * Finds the selected camera device by value and switches the active camera input.
   *
   * @param selectedOption - Selected option value (device ID).
   */
  const updateCameraOptions = (selectedOption: string): void => {
    const camera =
      cameraOptions[0].options.find(({value}) => {
        return value === selectedOption;
      }) ?? selectedCameraOption;
    switchCameraInput(camera.id);
  };

  const currentBlurOption = useMemo(() => {
    return selectedBackgroundEffect.type === 'blur' && selectedBackgroundEffect.level === 'low'
      ? {label: translate('videoCallBackgroundBlurLow'), value: 'blur-low', icon: <BlurLowIcon />}
      : {
          label: translate('videoCallBackgroundBlurHigh'),
          value: 'blur-high',
          icon: <BlurHighIcon />,
        };
  }, [selectedBackgroundEffect, translate]);

  const getEffectOptions = useMemo(() => {
    if (!isWebGLAvailable) {
      return [];
    }

    return [
      currentBlurOption,
      {
        label: translate('videoCallBackgroundVirtual'),
        value: 'virtual',
        icon: <ImageIcon />,
      },
    ];
  }, [currentBlurOption, isWebGLAvailable, translate]);

  const backgroundOptions = useMemo(() => {
    return [
      {
        label: translate('videoCallBackgroundEffectsLabel'),
        options: [
          {label: translate('videoCallBackgroundNone'), value: 'none', icon: <CircleIcon />},
          ...getEffectOptions,
          {
            label: translate('videoCallBackgroundSettings'),
            value: 'settings',
            icon: <Icon.ChevronIcon css={{...videoOptionsRowIconStyles, transform: 'rotate(270deg)'}} />,
          },
        ],
      },
    ];
  }, [getEffectOptions, translate]);

  /** Merged options: camera group + background group. */
  const options = useMemo(() => {
    return [...cameraOptions, ...backgroundOptions];
  }, [cameraOptions, backgroundOptions]);

  const handleBackgroundSelect = useCallback(
    (effect: BackgroundEffectSelection) => {
      switchVideoBackgroundEffect(effect);
      if (isMobile) {
        setVideoOptionsOpen(false);
      }
    },
    [isMobile, switchVideoBackgroundEffect],
  );

  const handleVideoSelectChange = useCallback(
    (selectedOption: any) => {
      const value = selectedOption?.value as string | undefined;
      if (value === 'settings') {
        setVideoOptionsOpen(false);
        onOpenBackgroundSettings?.();
        return;
      }
      if (value != null && value !== '' && BACKGROUND_OPTION_VALUES.has(value)) {
        setVideoOptionsOpen(false);
        const effect = mapValueToEffect(value as BackgroundOptionValue, lastVirtualBackgroundId);
        handleBackgroundSelect(effect);
        return;
      }
      if (value != null && value !== '') {
        updateCameraOptions(value);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onOpenBackgroundSettings, handleBackgroundSelect, lastVirtualBackgroundId],
  );

  const selectedBackgroundValue = mapEffectToValue(selectedBackgroundEffect);

  const isVideoOptionSelected = useCallback(
    (option: any) => {
      return option.value === selectedCameraOption.value || option.value === selectedBackgroundValue;
    },
    [selectedCameraOption, selectedBackgroundValue],
  );

  useEffect(() => {
    if (!videoOptionsOpen) {
      return undefined;
    }
    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (
        videoOptionsMenuRef.current?.contains(target) === true ||
        videoOptionsSheetRef.current?.contains(target) === true
      ) {
        return;
      }
      setVideoOptionsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (isEscapeKey(event)) {
        setVideoOptionsOpen(false);
      }
    };

    activeWindow.document.addEventListener('pointerdown', handlePointerDown);
    activeWindow.document.addEventListener('keydown', handleKeyDown);
    return () => {
      activeWindow.document.removeEventListener('pointerdown', handlePointerDown);
      activeWindow.document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeWindow, videoOptionsOpen]);

  const handleEmojiClick = (selectedEmoji: string): void => {
    return sendEmoji(selectedEmoji, call);
  };

  const onMoreInteractionsMenuClick = (event: React.MouseEvent): void => {
    const mobileEntires: ContextMenuEntry[] = isMobile
      ? [
          {
            click: () => {
              setAudioOptionsOpen(prev => {
                return !prev;
              });
            },
            label: translate('videoCallMenuMoreAudioSettings'),
            icon: Icon.MicOnIcon,
          },
          {
            click: () => {
              setVideoOptionsOpen(prev => {
                return !prev;
              });
            },
            label: translate('videoCallMenuMoreVideoSettings'),
            icon: Icon.CameraIcon,
          },
        ]
      : [];

    const emojiBarEntry: ContextMenuEntry[] = isInCallReactionsEnable
      ? [
          {
            click: () => {
              return setShowEmojisBar(prev => {
                return !prev;
              });
            },
            label: showEmojisBar
              ? translate('videoCallMenuMoreCloseReactions')
              : translate('videoCallMenuMoreAddReaction'),
            icon: props => {
              return <EmojiIcon {...props} height={16} width={16} scale={1} />;
            },
          },
        ]
      : [];

    const raiseHandEntry: ContextMenuEntry[] = isInCallHandRaiseControlVisible
      ? [
          {
            click: () => {
              return toggleIsHandRaised(isSelfHandRaised);
            },
            label: isSelfHandRaised ? translate('videoCallMenuMoreLowerHand') : translate('videoCallMenuMoreRaiseHand'),
            icon: props => {
              return <RaiseHandIcon {...props} height={16} width={16} scale={1} />;
            },
          },
        ]
      : [];

    showContextMenu({
      event: event.nativeEvent,
      entries: [
        ...mobileEntires,
        ...raiseHandEntry,
        {
          click: () => {
            return setIsCallViewOpen(prev => {
              return !prev;
            });
          },
          label: translate('videoCallMenuMoreChangeView'),
          icon: props => {
            return <GridIcon {...props} height={16} width={16} scale={1} />;
          },
        },
        ...emojiBarEntry,
        {
          click: toggleParticipantsList,
          label: isParticipantsListOpen
            ? translate('videoCallMenuMoreHideParticipants')
            : translate('videoCallMenuMoreSeeParticipants'),
          icon: Icon.PeopleIcon,
        },
      ],
      identifier: 'more-interactions-menu',
    });
  };

  const isPressSpaceToUnmutePreferenceEnabled =
    useUserPropertyValue(() => {
      return propertiesRepository.getPreference(PROPERTIES_TYPE.CALL.ENABLE_PRESS_SPACE_TO_UNMUTE);
    }, WebAppEvents.PROPERTIES.UPDATE.CALL.ENABLE_PRESS_SPACE_TO_UNMUTE) === true;
  const isPressSpaceToUnmuteEnabled = isPressSpaceToUnmutePreferenceEnabled && isPressSpaceToUnmuteEnable;

  const isMoreInteractionsMenuActive = isParticipantsListOpen || showEmojisBar || isSelfHandRaised;

  const isInCallHandRaiseControlVisible = isInCallHandRaiseEnable && !is1to1Conversation;

  const emojisBarTargetWindow = activeWindow;

  let screenShareButtonStyles = videoControlInActiveStyles;
  if (!canShareScreen) {
    screenShareButtonStyles = videoControlDisabledStyles;
  } else if (selfSharesScreen) {
    screenShareButtonStyles = videoControlActiveStyles;
  }

  return (
    <ul id="video-controls" className="video-controls" css={videoControlsWrapperStyles}>
      <div
        css={{
          position: 'absolute',
          top: 0,
          left: 0,
        }}
      >
        {isMobile && audioOptionsOpen && (
          <VideoControlsSelect
            value={selectedAudioOptions}
            id="select-microphone"
            dataUieName="select-microphone"
            options={audioOptions}
            onChange={selectedOption => {
              updateAudioOptions(String(selectedOption?.value), String(selectedOption?.value).includes('input'));
              setAudioOptionsOpen(false);
            }}
            onKeyDown={event => {
              return isEscapeKey(event) && setAudioOptionsOpen(false);
            }}
            onMenuClose={() => {
              return setAudioOptionsOpen(false);
            }}
            menuIsOpen={audioOptionsOpen}
            menuCSS={{width: '100vw', minWidth: 'initial'}}
          />
        )}
        {isMobile && videoOptionsOpen && (
          <>
            <div
              css={videoOptionsBackdropStyles}
              onClick={() => {
                return setVideoOptionsOpen(false);
              }}
              onKeyDown={event => {
                return isEscapeKey(event) && setVideoOptionsOpen(false);
              }}
              role="button"
              tabIndex={0}
            />
            <div css={videoOptionsSheetStyles} ref={videoOptionsSheetRef}>
              <VideoControlsSelect
                value={selectedCameraOptions}
                id="select-camera"
                dataUieName="select-camera"
                options={options}
                menuIsOpen={videoOptionsOpen}
                onChange={handleVideoSelectChange}
                onKeyDown={event => {
                  return handleKeyDown({
                    event,
                    callback: () => {
                      return toggleCamera(call);
                    },
                    keys: [KEY.ENTER, KEY.SPACE],
                  });
                }}
                overlayMenu={false}
                showHeader
                onClose={() => {
                  return setVideoOptionsOpen(false);
                }}
                isOptionSelected={isVideoOptionSelected}
              />
            </div>
          </>
        )}
        {!isDesktop && isCallViewOpen && (
          <VideoControlsSelect
            value={selectedCallViewOption}
            id="select-call-view"
            dataUieName="select-call-view"
            options={callViewOptions}
            onChange={selectedOption => {
              if (isCallViewOption(selectedOption)) {
                setIsCallViewOpen(false);
                setActiveCallViewTab(selectedOption.value);
                setMaximizedParticipant(call, null);
              }
            }}
            onKeyDown={event => {
              return isEscapeKey(event) && setAudioOptionsOpen(false);
            }}
            onMenuClose={() => {
              return setIsCallViewOpen(false);
            }}
            menuIsOpen={isCallViewOpen}
            menuCSS={{width: '100vw', minWidth: 'initial'}}
          />
        )}
      </div>

      {!isMobile && (
        <li className="video-controls__item__minimize">
          <button
            className="video-controls__button video-controls__button--small"
            css={videoControlInActiveStyles}
            onClick={minimize}
            onKeyDown={event => {
              return handleKeyDown({
                event,
                callback: minimize,
                keys: [KEY.ENTER, KEY.SPACE],
              });
            }}
            type="button"
            data-uie-name="do-call-controls-video-minimize"
            title={translate('videoCallOverlayCloseFullScreen')}
          >
            {viewMode === CallingViewMode.DETACHED_WINDOW ? <Icon.CloseDetachedWindowIcon /> : <Icon.MessageIcon />}
          </button>
        </li>
      )}

      <div className="video-controls__centered-items">
        <li className="video-controls__item">
          <button
            className="video-controls__button"
            data-uie-value={isMuted ? 'inactive' : 'active'}
            onClick={() => {
              return toggleMute(call, !isMuted);
            }}
            onKeyDown={event => {
              return handleKeyDown({
                event,
                callback: () => {
                  return toggleMute(call, !isMuted);
                },
                keys: isPressSpaceToUnmuteEnabled ? [KEY.ENTER] : [KEY.ENTER, KEY.SPACE],
              });
            }}
            css={!isMuted ? videoControlActiveStyles : videoControlInActiveStyles}
            type="button"
            data-uie-name="do-call-controls-video-call-mute"
            role="switch"
            aria-checked={!isMuted}
            title={translate('videoCallOverlayMicrophone')}
          >
            {isMuted ? <Icon.MicOffIcon width={16} height={16} /> : <Icon.MicOnIcon width={16} height={16} />}
          </button>

          {!isMobile && showSwitchMicrophone && (
            <button
              className="device-toggle-button"
              css={audioOptionsOpen ? videoControlActiveStyles : videoControlInActiveStyles}
              onClick={() => {
                return setAudioOptionsOpen(prev => {
                  return !prev;
                });
              }}
              onKeyDown={event => {
                return handleKeyDown({
                  event,
                  callback: () => {
                    return setAudioOptionsOpen(prev => {
                      return !prev;
                    });
                  },
                  keys: [KEY.ENTER, KEY.SPACE],
                });
              }}
              onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  setAudioOptionsOpen(false);
                }
              }}
              aria-label={
                audioOptionsOpen
                  ? translate('videoCallOverlayCloseOptions')
                  : translate('videoCallOverlayOpenMicrophoneAndSpeakerOptions')
              }
            >
              {audioOptionsOpen ? (
                <>
                  <VideoControlsSelect
                    value={selectedAudioOptions}
                    id="select-microphone"
                    dataUieName="select-microphone"
                    options={audioOptions}
                    onChange={selectedOption => {
                      updateAudioOptions(
                        String(selectedOption?.value),
                        String(selectedOption?.value).includes('input'),
                      );
                    }}
                    onKeyDown={event => {
                      return isEscapeKey(event) && setAudioOptionsOpen(false);
                    }}
                    menuIsOpen
                    wrapperCSS={{marginBottom: 0}}
                  />
                  <Icon.ChevronIcon css={{height: '16px'}} />
                </>
              ) : (
                <Icon.ChevronIcon css={{rotate: '180deg', height: '16px'}} />
              )}
            </button>
          )}
        </li>

        {showToggleVideo && (
          <li className="video-controls__item">
            <button
              className="video-controls__button"
              data-uie-value={selfSharesCamera ? 'active' : 'inactive'}
              onClick={() => {
                return toggleCamera(call);
              }}
              onKeyDown={event => {
                return handleKeyDown({
                  event,
                  callback: () => {
                    return toggleCamera(call);
                  },
                  keys: [KEY.ENTER, KEY.SPACE],
                });
              }}
              role="switch"
              aria-checked={selfSharesCamera}
              tabIndex={TabIndex.FOCUSABLE}
              css={selfSharesCamera ? videoControlActiveStyles : videoControlInActiveStyles}
              data-uie-name="do-call-controls-toggle-video"
              title={translate('videoCallOverlayCamera')}
            >
              {selfSharesCamera ? (
                <Icon.CameraIcon width={16} height={16} />
              ) : (
                <Icon.CameraOffIcon width={16} height={16} />
              )}
            </button>
            {!isMobile && (
              <div ref={videoOptionsMenuRef}>
                <button
                  className="device-toggle-button"
                  css={videoOptionsOpen ? videoControlActiveStyles : videoControlInActiveStyles}
                  onClick={() => {
                    return setVideoOptionsOpen(prev => {
                      return !prev;
                    });
                  }}
                  onKeyDown={event => {
                    return handleKeyDown({
                      event,
                      callback: () => {
                        return setVideoOptionsOpen(prev => {
                          return !prev;
                        });
                      },
                      keys: [KEY.ENTER, KEY.SPACE],
                    });
                  }}
                  type="button"
                  aria-expanded={videoOptionsOpen}
                  aria-label={translate('videoCallMenuMoreCameraSettings')}
                  title={translate('videoCallMenuMoreCameraSettings')}
                >
                  <Icon.ChevronIcon css={{rotate: videoOptionsOpen ? '0deg' : '180deg', height: '16px'}} />
                </button>
                {videoOptionsOpen && (
                  <div css={videoOptionsMenuStyles}>
                    <VideoControlsSelect
                      value={selectedCameraOptions}
                      id="select-camera"
                      dataUieName="select-camera"
                      options={options}
                      menuIsOpen={videoOptionsOpen}
                      onChange={handleVideoSelectChange}
                      onKeyDown={event => {
                        return isEscapeKey(event) && setVideoOptionsOpen(false);
                      }}
                      overlayMenu={false}
                      isOptionSelected={isVideoOptionSelected}
                    />
                  </div>
                )}
              </div>
            )}
          </li>
        )}

        <li className="video-controls__item">
          <button
            className={`video-controls__button ${!canShareScreen ? 'with-tooltip with-tooltip--top' : ''}`}
            data-tooltip={translate('videoCallScreenShareNotSupported')}
            css={screenShareButtonStyles}
            onClick={() => {
              return toggleScreenshare(call);
            }}
            onKeyDown={event => {
              return handleKeyDown({
                event,
                callback: () => {
                  return toggleScreenshare(call);
                },
                keys: [KEY.ENTER, KEY.SPACE],
              });
            }}
            type="button"
            data-uie-value={selfSharesScreen ? 'active' : 'inactive'}
            data-uie-enabled={canShareScreen ? 'true' : 'false'}
            data-uie-name="do-toggle-screen"
            role="switch"
            aria-checked={selfSharesScreen}
            title={translate('videoCallOverlayShareScreen')}
          >
            {selfSharesScreen ? (
              <Icon.ScreenshareIcon width={16} height={16} />
            ) : (
              <Icon.ScreenshareOffIcon width={16} height={16} />
            )}
          </button>
        </li>
        {liveCaptions !== undefined && <LiveCaptionsControl call={call} liveCaptions={liveCaptions} />}
        {!isMobile && (
          <li className="video-controls__item">
            <VideoCallCancelButton
              onAction={() => {
                return leave(call);
              }}
            />
          </li>
        )}
      </div>

      <div css={moreControlsWrapperStyles}>
        {!isDesktop && (
          <li className="video-controls__item">
            {showEmojisBar && (
              <EmojisBar
                onEmojiClick={handleEmojiClick}
                onPickerEmojiClick={() => {
                  return setShowEmojisBar(false);
                }}
                targetWindow={emojisBarTargetWindow}
              />
            )}
            <button
              title={translate('callMenuMoreInteractions')}
              className={classNames(
                {
                  'video-controls__button': isMobile,
                  'video-controls__button_primary': !isMobile,
                },
                {active: isMoreInteractionsMenuActive},
              )}
              css={isMobile && (isMoreInteractionsMenuActive ? videoControlActiveStyles : videoControlInActiveStyles)}
              onClick={onMoreInteractionsMenuClick}
              type="button"
              data-uie-name="video-controls-menu-more-interactions"
            >
              <MoreIcon width={16} height={16} />
            </button>
          </li>
        )}

        {isMobile && (
          <li className="video-controls__item">
            <VideoCallCancelButton
              onAction={() => {
                return leave(call);
              }}
            />
          </li>
        )}

        {isDesktop && (
          <>
            {isInCallHandRaiseControlVisible && (
              <li className="video-controls__item">
                <button
                  data-uie-value={isSelfHandRaised ? 'active' : 'inactive'}
                  onClick={() => {
                    return toggleIsHandRaised(isSelfHandRaised);
                  }}
                  onKeyDown={event => {
                    return handleKeyDown({
                      event,
                      callback: () => {
                        return toggleIsHandRaised(isSelfHandRaised);
                      },
                      keys: [KEY.ENTER, KEY.SPACE],
                    });
                  }}
                  className={classNames('video-controls__button_primary', {active: isSelfHandRaised})}
                  type="button"
                  data-uie-name="do-toggle-hand-raise"
                  role="switch"
                  aria-checked={isSelfHandRaised}
                  title={
                    isSelfHandRaised
                      ? translate('videoCallParticipantLowerYourHand')
                      : translate('videoCallParticipantRaiseYourHand')
                  }
                >
                  <RaiseHandIcon width={16} height={16} />
                </button>
              </li>
            )}

            {participants.length > MIN_PARTICIPANTS_FOR_CALL_VIEW_CONTROL && (
              <li className="video-controls__item">
                <button
                  onBlur={event => {
                    if (!event.currentTarget.contains(event.relatedTarget)) {
                      setIsCallViewOpen(false);
                    }
                  }}
                  className={classNames('video-controls__button_primary', {active: isCallViewOpen})}
                  onClick={() => {
                    return setIsCallViewOpen(prev => {
                      return !prev;
                    });
                  }}
                  onKeyDown={event => {
                    return handleKeyDown({
                      event,
                      callback: () => {
                        return setIsCallViewOpen(prev => {
                          return !prev;
                        });
                      },
                      keys: [KEY.ENTER, KEY.SPACE],
                    });
                  }}
                  type="button"
                  data-uie-name="do-call-controls-video-call-view"
                  role="switch"
                  aria-checked={!isMuted}
                  title={translate('videoCallOverlayChangeViewMode')}
                >
                  {isCallViewOpen && (
                    <VideoControlsSelect
                      value={selectedCallViewOption}
                      id="select-call-view"
                      dataUieName="select-call-view"
                      options={callViewOptions}
                      onChange={selectedOption => {
                        if (isCallViewOption(selectedOption)) {
                          setActiveCallViewTab(selectedOption.value);
                          setMaximizedParticipant(call, null);
                        }
                      }}
                      onKeyDown={event => {
                        return isEscapeKey(event) && setAudioOptionsOpen(false);
                      }}
                      menuIsOpen={isCallViewOpen}
                      wrapperCSS={{marginBottom: 0, width: 0, height: 0}}
                      menuCSS={{right: 0, bottom: 10}}
                    />
                  )}
                  <GridIcon width={16} height={16} />
                </button>
              </li>
            )}

            {isInCallReactionsEnable && (
              <li className="video-controls__item">
                {showEmojisBar && (
                  <EmojisBar
                    onEmojiClick={handleEmojiClick}
                    onPickerEmojiClick={() => {
                      return setShowEmojisBar(false);
                    }}
                    targetWindow={emojisBarTargetWindow}
                  />
                )}
                <button
                  title={translate('callReactions')}
                  className={classNames('video-controls__button_primary', {active: showEmojisBar})}
                  onClick={() => {
                    return setShowEmojisBar(prev => {
                      return !prev;
                    });
                  }}
                  type="button"
                  data-uie-name="do-toggle-emojis-bar"
                >
                  <EmojiIcon />
                </button>
              </li>
            )}

            <li className="video-controls__item">
              <button
                data-uie-value={isParticipantsListOpen ? 'active' : 'inactive'}
                onClick={toggleParticipantsList}
                onKeyDown={event => {
                  return handleKeyDown({
                    event,
                    callback: toggleParticipantsList,
                    keys: [KEY.ENTER, KEY.SPACE],
                  });
                }}
                className={classNames('video-controls__button_primary', {active: isParticipantsListOpen})}
                type="button"
                data-uie-name="do-toggle-call-participants-list"
                role="switch"
                aria-checked={isParticipantsListOpen}
                title={
                  isParticipantsListOpen
                    ? translate('videoCallOverlayHideParticipantsList')
                    : translate('videoCallOverlayShowParticipantsList')
                }
              >
                <Icon.PeopleIcon width={16} height={16} />
              </button>
            </li>
          </>
        )}
      </div>
    </ul>
  );
};
