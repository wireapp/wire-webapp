/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {useEffect, useRef} from 'react';

import {amplify} from 'amplify';

import {loadFeatureConfig, saveFeatureConfig} from './featureConfigChangeNotifier.store';

import {FeatureWithoutConfig} from '../../../../apiClient/team/feature/featureList.schema';
import {
  FeatureList,
  FEATURE_KEY,
  FEATURE_STATUS,
  SELF_DELETING_TIMEOUT,
} from '../../../../apiClient/team/feature/featureList.types';
import {Runtime} from '../../../../commons/util/runtime';
import {PrimaryModal} from '../../../../components/modals/primaryModal';
import type {
  PrimaryModalTranslatedComponent,
  PrimaryModalTranslatedTranslation,
  PrimaryModalTranslatedValue,
} from '../../../../components/modals/primaryModal/primaryModalTranslatedMessage';
import {ButtonAction} from '../../../../components/modals/primaryModal/primaryModalTypes';
import {Config} from '../../../../config';
import {TeamState} from '../../../../repositories/team/teamState';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import type {TranslationKey} from '../../../../util/localizerUtil/translationTypes';
import {getLogger} from '../../../../util/logger';
import {formatDuration} from '../../../../util/timeUtil';
import {WebAppEvents} from '../../../../webAppEvents';
import {useApplicationContext} from '../../../rootProvider';

type Features =
  | 'FileSharing'
  | 'AudioVideo'
  | 'Applock'
  | 'DownloadPath'
  | 'SelfDeletingMessages'
  | 'ConferenceCalling'
  | 'ConversationGuestLinks';

type Title = `featureConfigChangeModal${Features}Headline`;

type Translate = ReturnType<typeof useApplicationContext>['translate'];

type FeatureNotificationMessage = {
  translatedMessage: PrimaryModalTranslatedTranslation;
  title: Title;
  primaryAction?: ButtonAction;
};

function createFeatureTranslatedMessage(
  translationKey: TranslationKey,
  values: readonly PrimaryModalTranslatedValue[],
  components: readonly PrimaryModalTranslatedComponent[],
): PrimaryModalTranslatedTranslation {
  return {
    compatibilityReplacements: [],
    components,
    kind: 'translation',
    layout: 'default',
    translationKey,
    values,
  };
}

const createFeatureNotifications = (
  translate: Translate,
): Record<string, (oldConfig: any, newConfig: any) => FeatureNotificationMessage | undefined> => {
  return {
    [FEATURE_KEY.FILE_SHARING]: (
      oldConfig: FeatureList[FEATURE_KEY.FILE_SHARING],
      newConfig: FeatureList[FEATURE_KEY.FILE_SHARING],
    ) => {
      const status = wasTurnedOnOrOff(oldConfig, newConfig);
      if (status === undefined) {
        return undefined;
      }
      let translationKey: TranslationKey;
      if (status === FEATURE_STATUS.ENABLED) {
        translationKey = 'featureConfigChangeModalFileSharingDescriptionItemFileSharingEnabled';
      } else {
        translationKey = 'featureConfigChangeModalFileSharingDescriptionItemFileSharingDisabled';
      }
      return {
        translatedMessage: createFeatureTranslatedMessage(translationKey, [], []),
        title: 'featureConfigChangeModalFileSharingHeadline',
      };
    },
    [FEATURE_KEY.VIDEO_CALLING]: (
      oldConfig: FeatureList[FEATURE_KEY.VIDEO_CALLING],
      newConfig: FeatureList[FEATURE_KEY.VIDEO_CALLING],
    ) => {
      const status = wasTurnedOnOrOff(oldConfig, newConfig);
      if (status === undefined) {
        return undefined;
      }
      let translationKey: TranslationKey;
      if (status === FEATURE_STATUS.ENABLED) {
        translationKey = 'featureConfigChangeModalAudioVideoDescriptionItemCameraEnabled';
      } else {
        translationKey = 'featureConfigChangeModalAudioVideoDescriptionItemCameraDisabled';
      }
      return {
        translatedMessage: createFeatureTranslatedMessage(translationKey, [], []),
        title: 'featureConfigChangeModalAudioVideoHeadline',
      };
    },

    [FEATURE_KEY.APPLOCK]: (
      oldConfig: FeatureList[FEATURE_KEY.APPLOCK],
      newConfig: FeatureList[FEATURE_KEY.APPLOCK],
    ) => {
      const shouldWarn = oldConfig?.config.enforceAppLock === true && newConfig?.config.enforceAppLock === false;
      if (!shouldWarn) {
        return undefined;
      }
      return {
        translatedMessage: createFeatureTranslatedMessage('featureConfigChangeModalApplock', [], []),
        title: 'featureConfigChangeModalApplockHeadline',
      };
    },

    [FEATURE_KEY.ENFORCE_DOWNLOAD_PATH]: (
      oldConfig: FeatureList[FEATURE_KEY.ENFORCE_DOWNLOAD_PATH],
      newConfig: FeatureList[FEATURE_KEY.ENFORCE_DOWNLOAD_PATH],
    ) => {
      const handleDlPathChange: (
        status: FEATURE_STATUS | undefined,
      ) => FeatureNotificationMessage | undefined = status => {
        if (newConfig !== undefined && 'config' in newConfig) {
          localStorage.setItem('enforcedDownloadLocation', newConfig.config.enforcedDownloadLocation ?? '');
          amplify.publish(
            WebAppEvents.TEAM.DOWNLOAD_PATH_UPDATE,
            newConfig.status === FEATURE_STATUS.ENABLED ? newConfig.config.enforcedDownloadLocation : undefined,
          );
        }

        let translatedMessage: PrimaryModalTranslatedTranslation;
        switch (status) {
          case FEATURE_STATUS.ENABLED:
            translatedMessage = createFeatureTranslatedMessage('featureConfigChangeModalDownloadPathEnabled', [], []);
            break;
          case FEATURE_STATUS.DISABLED:
            translatedMessage = createFeatureTranslatedMessage('featureConfigChangeModalDownloadPathDisabled', [], []);
            break;
          default:
            translatedMessage = createFeatureTranslatedMessage('featureConfigChangeModalDownloadPathChanged', [], []);
        }

        return {
          translatedMessage,
          title: 'featureConfigChangeModalDownloadPathHeadline',
          primaryAction: {
            action: () => {
              if (Runtime.isDesktopApp() && status !== FEATURE_STATUS.DISABLED) {
                amplify.publish(WebAppEvents.LIFECYCLE.RESTART);
              }
            },
          },
        };
      };

      if (oldConfig === undefined && newConfig?.status === FEATURE_STATUS.ENABLED && 'config' in newConfig) {
        return handleDlPathChange(FEATURE_STATUS.ENABLED);
      }

      if (
        newConfig !== undefined &&
        'config' in newConfig &&
        oldConfig !== undefined &&
        'config' in oldConfig &&
        Runtime.isDesktopApp() &&
        Runtime.isWindows()
      ) {
        const status = wasTurnedOnOrOff(oldConfig, newConfig);
        const configStatus =
          newConfig?.config?.enforcedDownloadLocation !== oldConfig?.config?.enforcedDownloadLocation;

        // separate call for type narrowing
        if (status === undefined) {
          return undefined;
        }
        if (configStatus === undefined) {
          return undefined;
        }

        localStorage.setItem('enforcedDownloadLocation', newConfig.config.enforcedDownloadLocation ?? '');
        return handleDlPathChange(status);
      }
      return undefined;
    },
    [FEATURE_KEY.SELF_DELETING_MESSAGES]: (
      oldConfig: FeatureList[FEATURE_KEY.SELF_DELETING_MESSAGES],
      newConfig: FeatureList[FEATURE_KEY.SELF_DELETING_MESSAGES],
    ) => {
      if (oldConfig === undefined || !('config' in oldConfig) || newConfig === undefined || !('config' in newConfig)) {
        return undefined;
      }
      const previousTimeout = oldConfig?.config?.enforcedTimeoutSeconds * millisecondsInSecond;
      const newTimeout = (newConfig?.config?.enforcedTimeoutSeconds ?? 0) * millisecondsInSecond;
      const previousStatus = oldConfig?.status;
      const newStatus = newConfig?.status;

      const hasTimeoutChanged = previousTimeout !== newTimeout;
      const isEnforced = newTimeout > SELF_DELETING_TIMEOUT.OFF;
      const hasStatusChanged = previousStatus !== newStatus;
      const hasFeatureChanged = hasStatusChanged || hasTimeoutChanged;
      const isFeatureEnabled = newStatus === FEATURE_STATUS.ENABLED;

      if (!hasFeatureChanged) {
        return undefined;
      }

      let translatedMessage: PrimaryModalTranslatedTranslation;
      if (isFeatureEnabled) {
        if (isEnforced) {
          const timeoutText = formatDuration(newTimeout, translate).text;
          translatedMessage = createFeatureTranslatedMessage(
            'featureConfigChangeModalSelfDeletingMessagesDescriptionItemEnforced',
            [{alternatePlaceholders: [], placeholder: 'timeout', runtimeText: timeoutText}],
            [],
          );
        } else {
          translatedMessage = createFeatureTranslatedMessage(
            'featureConfigChangeModalSelfDeletingMessagesDescriptionItemEnabled',
            [],
            [],
          );
        }
      } else {
        translatedMessage = createFeatureTranslatedMessage(
          'featureConfigChangeModalSelfDeletingMessagesDescriptionItemDisabled',
          [],
          [],
        );
      }

      return {
        translatedMessage,
        title: 'featureConfigChangeModalSelfDeletingMessagesHeadline',
      };
    },
    [FEATURE_KEY.CONFERENCE_CALLING]: (
      oldConfig: FeatureList[FEATURE_KEY.CONFERENCE_CALLING],
      newConfig: FeatureList[FEATURE_KEY.CONFERENCE_CALLING],
    ) => {
      const status = wasTurnedOnOrOff(oldConfig, newConfig);
      if (status === undefined || status === FEATURE_STATUS.DISABLED) {
        return undefined;
      }
      return {
        translatedMessage: createFeatureTranslatedMessage(
          'featureConfigChangeModalConferenceCallingEnabled',
          [
            {
              alternatePlaceholders: [],
              placeholder: 'brandName',
              runtimeText: Config.getConfig().BRAND_NAME,
            },
          ],
          [
            {
              className: 'modal__text__read-more',
              dataUieName: 'read-more-pricing',
              href: Config.getConfig().URL.PRICING,
              kind: 'link',
              legacyClosingTokens: [],
              legacyOpeningTokens: [],
              markerName: 'link',
              rel: 'nofollow noopener noreferrer',
              target: '_blank',
            },
          ],
        ),
        title: 'featureConfigChangeModalConferenceCallingHeadline',
      };
    },
    [FEATURE_KEY.CONVERSATION_GUEST_LINKS]: (
      oldConfig: FeatureList[FEATURE_KEY.CONVERSATION_GUEST_LINKS],
      newConfig: FeatureList[FEATURE_KEY.CONVERSATION_GUEST_LINKS],
    ) => {
      const status = wasTurnedOnOrOff(oldConfig, newConfig);
      if (status === undefined) {
        return undefined;
      }
      let translationKey: TranslationKey;
      if (status === FEATURE_STATUS.ENABLED) {
        translationKey = 'featureConfigChangeModalConversationGuestLinksDescriptionItemConversationGuestLinksEnabled';
      } else {
        translationKey = 'featureConfigChangeModalConversationGuestLinksDescriptionItemConversationGuestLinksDisabled';
      }
      return {
        translatedMessage: createFeatureTranslatedMessage(translationKey, [], []),
        title: 'featureConfigChangeModalConversationGuestLinksHeadline',
      };
    },
  } as const;
};

function wasTurnedOnOrOff(
  oldConfig?: FeatureWithoutConfig,
  newConfig?: FeatureWithoutConfig,
): FEATURE_STATUS | undefined {
  if (oldConfig?.status !== undefined && newConfig?.status !== undefined && oldConfig.status !== newConfig.status) {
    return newConfig.status === FEATURE_STATUS.ENABLED ? FEATURE_STATUS.ENABLED : FEATURE_STATUS.DISABLED;
  }
  return undefined;
}

const logger = getLogger('FeatureConfigChangeNotifier');
const millisecondsInSecond = 1000;
type Props = {
  teamState: TeamState;
  selfUserId: string;
};

export function FeatureConfigChangeNotifier({teamState, selfUserId}: Props): null {
  const {translate} = useApplicationContext();
  const {teamFeatures: config} = useKoSubscribableChildren(teamState, ['teamFeatures']);
  const previousConfig = useRef<FeatureList | undefined>(loadFeatureConfig(selfUserId));
  const featureNotifications = createFeatureNotifications(translate);

  useEffect(() => {
    const previous = previousConfig.current;
    if (config !== undefined) {
      previousConfig.current = config;
      saveFeatureConfig(selfUserId, config);
    }

    if (previous === undefined) {
      return;
    }
    if (config === undefined) {
      return;
    }

    for (const [feature, getMessage] of Object.entries(featureNotifications)) {
      const featureKey = feature as FEATURE_KEY;
      const message = getMessage(previous[featureKey], config[featureKey]);
      const isEnforceDownloadPath = featureKey === FEATURE_KEY.ENFORCE_DOWNLOAD_PATH;

      if (message === undefined) {
        continue;
      }

      logger.info(
        `Detected feature config change for "${feature}" from "${JSON.stringify(
          previous?.[featureKey],
        )}" to "${JSON.stringify(config[featureKey])}"`,
      );
      PrimaryModal.show(
        PrimaryModal.type.ACKNOWLEDGE,
        {
          text: {
            translatedMessage: message.translatedMessage,
            title: translate(message.title, {
              brandName: Config.getConfig().BRAND_NAME,
            }),
          },
          primaryAction: message.primaryAction,
          hideCloseBtn: isEnforceDownloadPath,
          preventClose: isEnforceDownloadPath,
          close: isEnforceDownloadPath
            ? () => {
                if (Runtime.isDesktopApp() && config[featureKey]?.status !== FEATURE_STATUS.DISABLED) {
                  amplify.publish(WebAppEvents.LIFECYCLE.RESTART);
                }
              }
            : undefined,
        },
        undefined,
        translate,
      );
    }
  }, [config, featureNotifications, selfUserId, translate]);

  return null;
}
