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

import '../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';

import {ConnectionStatus} from '../../apiClient/connection/connectionStatus';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import type {DeterministicClock} from '@enormora/clock/deterministic-clock';
import {CONVERSATION_TYPE, GROUP_CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {CONVERSATION_EVENT} from '../../apiClient/event/conversationEvent';
import {NotificationPreference} from '../../apiClient/user/data/userPropertiesSetData';
import {amplify} from 'amplify';
import {arrayIncludes} from 'ts-extras';
import {container} from 'tsyringe';
import {result} from 'true-myth';

import {Runtime} from '../../commons/util/runtime';
import {Availability} from '@wireapp/protocol-messaging';
import {WebAppEvents} from '../../webAppEvents';

import {AudioRepository} from '../audio/audioRepository';
import {CallingRepository} from '../calling/callingRepository';
import {CallingViewMode, CallState} from '../calling/callState';
import type {ConversationRepository} from '../conversation/conversationRepository';
import {TERMINATION_REASON} from '../calling/enum/terminationReason';
import {ConnectionEntity} from '../connection/connectionEntity';
import {ConnectionMapper} from '../connection/connectionMapper';
import {ConversationMapper} from '../conversation/conversationMapper';
import {ConversationState} from '../conversation/conversationState';
import {NOTIFICATION_STATE} from '../conversation/notificationSetting';
import {Conversation} from '../entity/conversation';
import {CallMessage} from '../entity/message/callMessage';
import {CompositeMessage} from '../entity/message/compositeMessage';
import {ContentMessage} from '../entity/message/contentMessage';
import {Location} from '../entity/message/location';
import {MediumImage} from '../entity/message/mediumImage';
import {MemberMessage} from '../entity/message/memberMessage';
import {Message} from '../entity/message/message';
import {MessageTimerUpdateMessage} from '../entity/message/messageTimerUpdateMessage';
import {PingMessage} from '../entity/message/pingMessage';
import {RenameMessage} from '../entity/message/renameMessage';
import {Text} from '../entity/message/text';
import {User} from '../entity/user/user';
import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';
import {BrowserPermissionStatus} from '../permission/browserPermissionStatus';
import {UserMapper} from '../user/userMapper';
import {UserState} from '../user/userState';
import '../../localization/localizer';
import {CALL_MESSAGE_TYPE} from '../../message/callMessageType';
import {MentionEntity} from '../../message/mentionEntity';
import {QuoteEntity} from '../../message/quoteEntity';
import {SystemMessageType} from '../../message/systemMessageType';
import {ContentState, useAppState} from '../../page/useAppState';
import {entities, payload} from '../../../../test/api/payloads';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {translateForTest} from '../../util/test/translateForTest';
import {truncate} from '../../util/stringUtil';
import {createUuid} from '../../util/uuid';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';

import {NotificationRepository} from './notificationRepository';
import {systemNotificationErrorKinds, type SystemNotificationApi} from '../../notification/systemNotificationTypes';

function buildNotificationRepository(
  translate: Translate,
  clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n}),
  notificationApi?: SystemNotificationApi,
  fireAndForgetInvoker: FireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest(),
): readonly [
  NotificationRepository,
  {
    readonly userState: UserState;
    readonly clock: DeterministicClock;
    readonly fireAndForgetInvoker: FireAndForgetInvoker;
  },
] {
  const userState = container.resolve(UserState);
  const conversationRepository = {
    isMessageRead: vi.fn(async () => {
      return false;
    }),
  };
  const notificationRepository = new NotificationRepository(
    conversationRepository as unknown as ConversationRepository,
    new AudioRepository(),
    {} as CallingRepository,
    translate,
    clock,
    notificationApi ??
      ({
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted';
        },
        requestPermission: async () => {
          return 'granted';
        },
        show: () => {
          return result.ok({
            close: () => {
              return result.ok(undefined);
            },
          });
        },
      } as SystemNotificationApi),
    fireAndForgetInvoker,
    userState,
    container.resolve(ConversationState),
    container.resolve(CallState),
  );

  return [notificationRepository, {userState, clock, fireAndForgetInvoker}] as const;
}

(window as any).Notification = vi.fn();

describe('NotificationRepository', () => {
  afterEach(vi.restoreAllMocks);

  const userState = container.resolve(UserState);
  let notificationRepository: NotificationRepository;
  const userMapper = new UserMapper({} as any, translateForTest);
  let conversation: Conversation;
  let message: Message;
  let user: User;
  let verifyNotification: (...args: any[]) => void;
  let verifyNotificationEphemeral: (...args: any[]) => void;
  let verifyNotificationObfuscated: (...args: any[]) => void;
  let verifyNotificationSystem: (...args: any[]) => void;
  let createTruncatedTitle: (name: string, conversationName: string) => string;

  let notification_content: any;

  it('uses injected translate for obfuscated notification titles', () => {
    const translate = ((translationKey: string) => {
      return `translated:${translationKey}`;
    }) as Translate;
    const [notificationRepository] = buildNotificationRepository(translate);

    const actualTitle = notificationRepository['createTitleObfuscated']();

    expect(actualTitle).toBe('translated:notificationObfuscatedTitle');
  });

  it('routes permission checks through the fire-and-forget invoker', () => {
    const fireAndForgetInvoker: FireAndForgetInvoker = {
      fireAndForget: vi.fn(),
      waitUntilAllSettled: vi.fn(async (): Promise<void> => {
        return undefined;
      }),
    };
    const [notificationRepository] = buildNotificationRepository(
      translateForTest,
      undefined,
      undefined,
      fireAndForgetInvoker,
    );

    notificationRepository.updatedNotificationsProperty(NotificationPreference.OBFUSCATE);

    expect(fireAndForgetInvoker.fireAndForget).toHaveBeenCalledTimes(1);
  });

  it('requests permission when the platform reports the default permission', async () => {
    const requestPermission = vi.fn(async () => {
      return 'granted' as const;
    });
    const [notificationRepository] = buildNotificationRepository(translateForTest, undefined, {
      isSupported: () => {
        return true;
      },
      getPermission: () => {
        return 'default';
      },
      requestPermission,
      show: () => {
        return result.ok({
          close: () => {
            return result.ok(undefined);
          },
        });
      },
    });

    notificationRepository.updatePermissionState(BrowserPermissionStatus.PROMPT);
    vi.spyOn(Runtime, 'isSupportingPermissions').mockReturnValue(false);

    await notificationRepository.checkPermission();

    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  describe('system notification lifecycle', () => {
    const notificationContent = {
      options: {
        body: 'A message',
        data: {messageType: 'content'},
        icon: '/notification.png',
        silent: true,
        tag: 'conversation',
      },
      timeout: 5000,
      title: 'A conversation',
      trigger: vi.fn(),
    };

    it('does not schedule a timeout until the platform shows the notification', () => {
      const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      const setTimeoutSpy = vi.spyOn(clock, 'setTimeout');
      let request: Parameters<SystemNotificationApi['show']>[0] | undefined;
      const notificationApi = {
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted' as const;
        },
        requestPermission: async () => {
          return 'granted' as const;
        },
        show: (nextRequest: Parameters<SystemNotificationApi['show']>[0]) => {
          request = nextRequest;
          return result.ok({
            close: () => {
              return result.ok(undefined);
            },
          });
        },
      } as SystemNotificationApi;
      const [repository] = buildNotificationRepository(translateForTest, clock, notificationApi);

      repository['showNotificationInBrowser'](notificationContent);

      expect(request?.requireInteraction).toBe(false);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      request?.onShow?.();
      expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
    });

    it('clears the timeout when the notification closes', () => {
      const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      const setTimeoutSpy = vi.spyOn(clock, 'setTimeout');
      const clearTimeoutSpy = vi.spyOn(clock, 'clearTimeout');
      let request: Parameters<SystemNotificationApi['show']>[0] | undefined;
      const notificationApi = {
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted' as const;
        },
        requestPermission: async () => {
          return 'granted' as const;
        },
        show: (nextRequest: Parameters<SystemNotificationApi['show']>[0]) => {
          request = nextRequest;
          return result.ok({
            close: () => {
              return result.ok(undefined);
            },
          });
        },
      } as SystemNotificationApi;
      const [repository] = buildNotificationRepository(translateForTest, clock, notificationApi);

      repository['showNotificationInBrowser'](notificationContent);
      request?.onShow?.();
      request?.onClose();

      expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
      expect(repository.notifications).toHaveLength(0);
    });

    it('does not queue a notification that closes before it is shown', () => {
      let request: Parameters<SystemNotificationApi['show']>[0] | undefined;
      const notificationApi = {
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted' as const;
        },
        requestPermission: async () => {
          return 'granted' as const;
        },
        show: (nextRequest: Parameters<SystemNotificationApi['show']>[0]) => {
          request = nextRequest;
          return result.ok({
            close: () => {
              return result.ok(undefined);
            },
          });
        },
      } as SystemNotificationApi;
      const [repository] = buildNotificationRepository(translateForTest, undefined, notificationApi);

      repository['showNotificationInBrowser'](notificationContent);
      request?.onClose();

      expect(repository.notifications).toHaveLength(0);
    });

    it('closes the platform handle and removes the queue entry on timeout', () => {
      const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      const setTimeoutSpy = vi.spyOn(clock, 'setTimeout');
      const close = vi.fn(() => {
        return result.ok(undefined);
      });
      let request: Parameters<SystemNotificationApi['show']>[0] | undefined;
      const notificationApi = {
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted' as const;
        },
        requestPermission: async () => {
          return 'granted' as const;
        },
        show: (nextRequest: Parameters<SystemNotificationApi['show']>[0]) => {
          request = nextRequest;
          return result.ok({close});
        },
      } as SystemNotificationApi;
      const [repository] = buildNotificationRepository(translateForTest, clock, notificationApi);

      repository['showNotificationInBrowser'](notificationContent);
      request?.onShow?.();
      const timeoutCallback = setTimeoutSpy.mock.calls[0]?.[0];
      timeoutCallback?.();
      request?.onClose();

      expect(close).toHaveBeenCalledTimes(1);
      expect(repository.notifications).toHaveLength(0);
    });

    it('logs a timeout close failure without reporting that the notification closed', () => {
      const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      const closeError = new Error('notification could not be closed');
      const close = vi.fn(() => {
        return result.err({kind: systemNotificationErrorKinds.closeFailed, cause: closeError});
      });
      let request: Parameters<SystemNotificationApi['show']>[0] | undefined;
      const notificationApi = {
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted' as const;
        },
        requestPermission: async () => {
          return 'granted' as const;
        },
        show: (nextRequest: Parameters<SystemNotificationApi['show']>[0]) => {
          request = nextRequest;
          return result.ok({close});
        },
      } as SystemNotificationApi;
      const [repository] = buildNotificationRepository(translateForTest, clock, notificationApi);
      const errorSpy = vi.spyOn(repository['logger'], 'error');
      const infoSpy = vi.spyOn(repository['logger'], 'info');
      const setTimeoutSpy = vi.spyOn(clock, 'setTimeout');

      repository['showNotificationInBrowser'](notificationContent);
      request?.onShow?.();
      const timeoutCallback = setTimeoutSpy.mock.calls[0]?.[0];
      timeoutCallback?.();

      expect(close).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        "Failed to close notification for 'content' message in 'undefined' by timeout.",
        {error: {kind: systemNotificationErrorKinds.closeFailed, cause: closeError}},
      );
      expect(infoSpy).not.toHaveBeenCalledWith("Notification for 'content' message in 'undefined' closed by timeout.");
    });

    it('logs a click close failure without reporting that the notification closed', () => {
      let request: Parameters<SystemNotificationApi['show']>[0] | undefined;
      const closeError = new Error('notification could not be closed');
      const notificationApi = {
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted' as const;
        },
        requestPermission: async () => {
          return 'granted' as const;
        },
        show: (nextRequest: Parameters<SystemNotificationApi['show']>[0]) => {
          request = nextRequest;
          return result.ok({
            close: () => {
              return result.err({kind: systemNotificationErrorKinds.closeFailed, cause: closeError});
            },
          });
        },
      } as SystemNotificationApi;
      const [repository] = buildNotificationRepository(translateForTest, undefined, notificationApi);
      repository['callingRepository'].setViewModeMinimized = vi.fn(async () => {
        return undefined;
      });
      const errorSpy = vi.spyOn(repository['logger'], 'error');
      const infoSpy = vi.spyOn(repository['logger'], 'info');

      repository['showNotificationInBrowser'](notificationContent);
      request?.onClick();

      expect(errorSpy).toHaveBeenCalledWith(
        "Failed to close notification for 'content' message in 'undefined' by click.",
        {error: {kind: systemNotificationErrorKinds.closeFailed, cause: closeError}},
      );
      expect(infoSpy).not.toHaveBeenCalledWith("Notification for 'content' message in 'undefined' closed by click.");
    });

    it('logs an unload close failure with its cause', () => {
      const closeError = new Error('notification could not be closed');
      const [repository] = buildNotificationRepository(translateForTest, undefined, {
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted';
        },
        requestPermission: async () => {
          return 'granted';
        },
        show: () => {
          return result.ok({
            close: () => {
              return result.err({kind: systemNotificationErrorKinds.closeFailed, cause: closeError});
            },
          });
        },
      });
      const errorSpy = vi.spyOn(repository['logger'], 'error');
      repository.notifications = [
        {
          body: 'A message',
          data: {messageType: 'content'},
          handle: {
            close: () => {
              return result.err({kind: systemNotificationErrorKinds.closeFailed, cause: closeError});
            },
          },
          icon: '/notification.png',
          onclick: () => {
            return undefined;
          },
          title: 'A conversation',
        },
      ];

      repository.clearNotifications();

      expect(errorSpy).toHaveBeenCalledWith("Failed to close notification for 'undefined' in 'undefined' on unload.", {
        error: {kind: systemNotificationErrorKinds.closeFailed, cause: closeError},
      });
    });

    it('logs a read-notification close failure with its cause', async () => {
      const closeError = new Error('notification could not be closed');
      const [repository, {fireAndForgetInvoker}] = buildNotificationRepository(translateForTest, undefined, {
        isSupported: () => {
          return true;
        },
        getPermission: () => {
          return 'granted';
        },
        requestPermission: async () => {
          return 'granted';
        },
        show: () => {
          return result.ok({
            close: () => {
              return result.ok(undefined);
            },
          });
        },
      });
      vi.spyOn(repository['conversationRepository'], 'isMessageRead').mockResolvedValue(true);
      const errorSpy = vi.spyOn(repository['logger'], 'error');
      repository.notifications = [
        {
          body: 'A message',
          data: {conversationId: {id: 'conversation', domain: ''}, messageId: 'message', messageType: 'content'},
          handle: {
            close: () => {
              return result.err({kind: systemNotificationErrorKinds.closeFailed, cause: closeError});
            },
          },
          icon: '/notification.png',
          onclick: () => {
            return undefined;
          },
          title: 'A conversation',
        },
      ];

      repository.removeReadNotifications();
      await fireAndForgetInvoker.waitUntilAllSettled();

      expect(errorSpy).toHaveBeenCalledWith(
        "Failed to close read notification for message 'message' of type 'content' in 'conversation'.",
        {error: {kind: systemNotificationErrorKinds.closeFailed, cause: closeError}},
      );
    });
  });

  beforeEach(() => {
    [notificationRepository] = buildNotificationRepository(translateForTest);
    amplify.publish(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, NOTIFICATION_HANDLING_STATE.WEB_SOCKET);

    // Create entities
    user = userMapper.mapUserFromJson(payload.users.get.one[0], '');
    [conversation] = ConversationMapper.mapConversations([entities.conversation], 1, translateForTest);
    const selfUserEntity = new User(createUuid(), '', translateForTest);
    selfUserEntity.isMe = true;
    selfUserEntity.teamId = createUuid();
    conversation.selfUser(selfUserEntity);
    userState.self(selfUserEntity);

    // Notification
    const title = conversation.display_name();
    notification_content = {
      options: {
        body: '',
        data: {
          conversationId: {domain: conversation.domain, id: conversation.id},
        },
        icon: '/image/logo/notification.png',
        silent: true,
        tag: conversation.id,
      },
      timeout: NotificationRepository.CONFIG.TIMEOUT,
      title: truncate(title, NotificationRepository.CONFIG.TITLE_MAX_LENGTH, false),
    };

    // Mocks
    document.hasFocus = () => {
      return false;
    };
    notificationRepository.updatePermissionState(BrowserPermissionStatus.GRANTED);
    vi.spyOn(notificationRepository['notificationApi'], 'isSupported').mockReturnValue(true);
    vi.spyOn(notificationRepository['assetRepository'], 'getObjectUrl').mockReturnValue(
      Promise.resolve('/image/logo/notification.png'),
    );

    const {setContentState} = useAppState.getState();
    setContentState(ContentState.CONVERSATION);
    const showNotificationSpy = vi.spyOn(notificationRepository as any, 'showNotification');

    createTruncatedTitle = () => {
      return translateForTest('notificationTitleGroup');
    };

    verifyNotification = (_conversation, _message, _expected_body) => {
      return notificationRepository.notify(_message, undefined, _conversation).then(() => {
        expect(showNotificationSpy).toHaveBeenCalledTimes(1);

        const trigger = notificationRepository['createTrigger'](_message, undefined, _conversation);
        notification_content.options.body = _expected_body;
        notification_content.options.data.messageType = _message.type;
        notification_content.trigger = trigger;

        if (_conversation.isGroup()) {
          notification_content.title = createTruncatedTitle(_message.user().name(), _conversation.display_name());
        } else {
          notification_content.title = translateForTest('unavailableUser');
        }

        const [firstResultArgs] = showNotificationSpy.mock.calls[0];

        expect(JSON.stringify(firstResultArgs)).toEqual(JSON.stringify(notification_content));
      });
    };

    verifyNotificationEphemeral = (_conversation, _message) => {
      return notificationRepository.notify(_message, undefined, _conversation).then(() => {
        expect(notificationRepository['showNotification']).toHaveBeenCalledTimes(1);

        const trigger = notificationRepository['createTrigger'](_message, undefined, _conversation);
        notification_content.options.body = translateForTest('notificationObfuscated');
        notification_content.options.data.messageType = _message.type;
        notification_content.title = translateForTest('notificationObfuscatedTitle');
        notification_content.trigger = trigger;

        const [firstResultArgs] = showNotificationSpy.mock.calls[0];

        expect(JSON.stringify(firstResultArgs)).toEqual(JSON.stringify(notification_content));
      });
    };

    verifyNotificationObfuscated = (_conversation, _message, _setting) => {
      return notificationRepository.notify(_message, undefined, _conversation).then(() => {
        expect(notificationRepository['showNotification']).toHaveBeenCalledTimes(1);

        const trigger = notificationRepository['createTrigger'](_message, undefined, _conversation);
        notification_content.trigger = trigger;

        const obfuscateMessage = _setting === NotificationPreference.OBFUSCATE_MESSAGE;
        if (obfuscateMessage) {
          notification_content.options.body = translateForTest('notificationObfuscated');
          notification_content.title = createTruncatedTitle(_message.user().name(), _conversation.display_name());
        } else {
          notification_content.options.body = translateForTest('notificationObfuscated');
          notification_content.title = translateForTest('notificationObfuscatedTitle');
        }
        notification_content.options.data.messageType = _message.type;

        const [firstResultArgs] = showNotificationSpy.mock.calls[0];

        expect(JSON.stringify(firstResultArgs)).toEqual(JSON.stringify(notification_content));
      });
    };

    verifyNotificationSystem = (_conversation, _message, _expected_body, _expected_title) => {
      return notificationRepository.notify(_message, undefined, _conversation).then(() => {
        expect(notificationRepository['showNotification']).toHaveBeenCalledTimes(1);

        const trigger = notificationRepository['createTrigger'](_message, undefined, _conversation);
        notification_content.trigger = trigger;
        notification_content.options.body = _expected_body;
        notification_content.options.data.messageType = _message.type;

        if (_expected_title) {
          notification_content.options.data.conversationId = {domain: _conversation.domain, id: _conversation.id};
          notification_content.options.tag = _conversation.id;
          notification_content.title = _expected_title;
        }

        const [firstResultArgs] = showNotificationSpy.mock.calls[0];

        expect(JSON.stringify(firstResultArgs)).toEqual(JSON.stringify(notification_content));
      });
    };
  });

  describe('does not show a notification', () => {
    beforeEach(() => {
      message = new PingMessage(translateForTest) as any;
      message.user(user);
    });

    it('if the browser does not support them', () => {
      vi.spyOn(notificationRepository['notificationApi'], 'isSupported').mockReturnValue(false);
      return notificationRepository.notify(message, undefined, conversation).then(() => {
        expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
      });
    });

    it('if the browser tab has focus and conversation is active', () => {
      const conversationState = container.resolve(ConversationState);
      const callState = container.resolve(CallState);
      const joinedCallPresence: {readonly joinedCall: () => unknown} = callState;
      conversationState.activeConversation(conversation);
      document.hasFocus = () => {
        return true;
      };
      vi.spyOn(joinedCallPresence, 'joinedCall').mockReturnValue(true);
      vi.spyOn(callState, 'viewMode').mockReturnValueOnce(CallingViewMode.MINIMIZED);

      return notificationRepository
        .notify(message, undefined, conversation)
        .then(() => {
          expect(notificationRepository['showNotification']).not.toHaveBeenCalled();

          vi.spyOn(callState, 'viewMode').mockReturnValueOnce(CallingViewMode.DETACHED_WINDOW);

          return notificationRepository.notify(message, undefined, conversation);
        })
        .then(() => {
          expect(notificationRepository['showNotification']).toHaveBeenCalledTimes(1);
        });
    });

    it('if the event was triggered by the user', () => {
      message.user().isMe = true;

      return notificationRepository.notify(message, undefined, conversation).then(() => {
        expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
      });
    });

    it('if the conversation is muted', () => {
      conversation.mutedState(NOTIFICATION_STATE.NOTHING);

      return notificationRepository.notify(message, undefined, conversation).then(() => {
        expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
      });
    });

    it('for a successfully completed call', () => {
      message = new CallMessage(
        CALL_MESSAGE_TYPE.DEACTIVATED,
        TERMINATION_REASON.COMPLETED,
        0,
        translateForTest,
      ) as any;

      return notificationRepository.notify(message, undefined, conversation).then(() => {
        expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
      });
    });

    it('for an activated scheduled meeting call', () => {
      conversation.groupConversationType(GROUP_CONVERSATION_TYPE.MEETING);
      message = new CallMessage(CALL_MESSAGE_TYPE.ACTIVATED, undefined, 0, translateForTest) as any;
      message.user(user);

      return notificationRepository.notify(message, undefined, conversation).then(() => {
        expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
      });
    });

    it('if preference is set to none', () => {
      notificationRepository.updatedNotificationsProperty(NotificationPreference.NONE);

      return notificationRepository.notify(message, undefined, conversation).then(() => {
        expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
      });
    });

    it('if the user permission was denied', () => {
      notificationRepository.updatePermissionState(BrowserPermissionStatus.DENIED);

      return notificationRepository.notify(message, undefined, conversation).then(() => {
        expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
      });
    });
  });

  describe('reacts according to availability status', () => {
    let allMessageTypes: Record<string, any>;
    function generateTextAsset(): Text {
      const textEntity = new Text(createUuid(), 'hey there');
      return textEntity;
    }

    beforeEach(() => {
      const mentionMessage = new ContentMessage(createUuid(), translateForTest);
      mentionMessage.addAsset(generateTextAsset());
      vi.spyOn(mentionMessage, 'isUserMentioned').mockReturnValue(true);

      const textMessage = new ContentMessage(createUuid(), translateForTest);
      textMessage.addAsset(generateTextAsset());
      const compositeMessage = new CompositeMessage(createUuid(), translateForTest);
      compositeMessage.addAsset(generateTextAsset());

      const callMessage = new CallMessage(CALL_MESSAGE_TYPE.ACTIVATED, undefined, 0, translateForTest);
      allMessageTypes = {
        call: callMessage,
        composite: compositeMessage,
        content: textMessage,
        mention: mentionMessage,
        ping: new PingMessage(translateForTest),
      };
    });

    it('filters all notifications (but composite) if user is "away"', () => {
      userState.self().availability(Availability.Type.AWAY);
      notificationRepository.updatePermissionState(BrowserPermissionStatus.GRANTED);

      const testPromises = Object.values(allMessageTypes).map(messageEntity => {
        return notificationRepository.notify(messageEntity, undefined, conversation).then(() => {
          if (messageEntity.isComposite()) {
            expect(notificationRepository['showNotification']).toHaveBeenCalled();
          } else {
            expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
          }
        });
      });

      return Promise.all(testPromises);
    });

    it('filters content and ping messages when user is "busy"', () => {
      userState.self().availability(Availability.Type.BUSY);
      notificationRepository.updatePermissionState(BrowserPermissionStatus.GRANTED);

      const ignoredMessages = Object.entries(allMessageTypes)
        .filter(messageEntry => {
          const [messageType] = messageEntry;

          return arrayIncludes(['content', 'ping'], messageType);
        })
        .map(messageEntry => {
          const [, message] = messageEntry;

          return message;
        });

      const testPromises = ignoredMessages.map(messageEntity => {
        return notificationRepository.notify(messageEntity, undefined, conversation);
      });

      return Promise.all(testPromises).then(() => {
        expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
      });
    });

    it('allows mentions, calls and composite when user is "busy"', () => {
      userState.self().availability(Availability.Type.BUSY);
      notificationRepository.updatePermissionState(BrowserPermissionStatus.GRANTED);

      const notifiedMessages = Object.entries(allMessageTypes)
        .filter(messageEntry => {
          const [messageType] = messageEntry;

          return arrayIncludes(['mention', 'call', 'composite'], messageType);
        })
        .map(messageEntry => {
          const [, message] = messageEntry;

          return message;
        });

      const testPromises = notifiedMessages.map(messageEntity => {
        return notificationRepository.notify(messageEntity, undefined, conversation);
      });

      return Promise.all(testPromises).then(() => {
        expect(notificationRepository['showNotification']).toHaveBeenCalledTimes(notifiedMessages.length);
      });
    });
  });

  describe('shows a well-formed call notification', () => {
    describe('for an incoming call', () => {
      const expected_body = translateForTest('notificationVoiceChannelActivate');

      beforeEach(() => {
        message = new CallMessage(CALL_MESSAGE_TYPE.ACTIVATED, undefined, 0, translateForTest) as any;
        message.user(user);
      });

      it('in a 1:1 conversation', () => {
        conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
        return verifyNotification(conversation, message, expected_body);
      });

      it('in a group conversation', () => {
        return verifyNotification(conversation, message, expected_body);
      });
    });

    describe('for a missed call', () => {
      const expected_body = translateForTest('notificationVoiceChannelDeactivate');

      beforeEach(() => {
        message = new CallMessage(CALL_MESSAGE_TYPE.DEACTIVATED, TERMINATION_REASON.MISSED, 0, translateForTest) as any;
        message.user(user);
      });

      it('in a 1:1 conversation', () => {
        conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
        return verifyNotification(conversation, message, expected_body);
      });

      it('in a group conversation', () => {
        return verifyNotification(conversation, message, expected_body);
      });
    });
  });

  describe('shows a well-formed content notification', () => {
    let expected_body: string;
    let textMessage: ContentMessage;

    beforeEach(() => {
      textMessage = new ContentMessage(undefined, translateForTest);
      textMessage.user(user);
    });

    describe('for a text message', () => {
      beforeEach(() => {
        const asset_et = new Text('id', 'Lorem ipsum');
        textMessage.assets.push(asset_et);
        expected_body = asset_et.text;
      });

      it('in a 1:1 conversation', () => {
        conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
        return verifyNotification(conversation, textMessage, expected_body);
      });

      it('in a group conversation', () => {
        return verifyNotification(conversation, textMessage, expected_body);
      });

      it('when preference is set to obfuscate-message', () => {
        const notification_preference = NotificationPreference.OBFUSCATE_MESSAGE;
        notificationRepository.updatedNotificationsProperty(notification_preference);
        return verifyNotificationObfuscated(conversation, textMessage, notification_preference);
      });

      it('when preference is set to obfuscate', () => {
        const notification_preference = NotificationPreference.OBFUSCATE;
        notificationRepository.updatedNotificationsProperty(notification_preference);
        return verifyNotificationObfuscated(conversation, textMessage, notification_preference);
      });
    });

    describe('for a picture', () => {
      beforeEach(() => {
        textMessage.assets.push(new MediumImage('image'));
        expected_body = translateForTest('notificationAssetAdd');
      });

      it('in a 1:1 conversation', () => {
        conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
        return verifyNotification(conversation, textMessage, expected_body);
      });

      it('in a group conversation', () => {
        return verifyNotification(conversation, textMessage, expected_body);
      });

      it('when preference is set to obfuscate-message', () => {
        const notification_preference = NotificationPreference.OBFUSCATE_MESSAGE;
        notificationRepository.updatedNotificationsProperty(notification_preference);
        return verifyNotificationObfuscated(conversation, textMessage, notification_preference);
      });

      it('when preference is set to obfuscate', () => {
        const notification_preference = NotificationPreference.OBFUSCATE;
        notificationRepository.updatedNotificationsProperty(notification_preference);
        return verifyNotificationObfuscated(conversation, textMessage, notification_preference);
      });
    });

    describe('for a location', () => {
      beforeEach(() => {
        textMessage.assets.push(new Location());
        expected_body = translateForTest('notificationSharedLocation');
      });

      it('in a 1:1 conversation', () => {
        conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
        return verifyNotification(conversation, textMessage, expected_body);
      });

      it('in a group conversation', () => {
        return verifyNotification(conversation, textMessage, expected_body);
      });

      it('when preference is set to obfuscate-message', () => {
        const notification_preference = NotificationPreference.OBFUSCATE_MESSAGE;
        notificationRepository.updatedNotificationsProperty(notification_preference);
        return verifyNotificationObfuscated(conversation, textMessage, notification_preference);
      });

      it('when preference is set to obfuscate', () => {
        const notification_preference = NotificationPreference.OBFUSCATE;
        notificationRepository.updatedNotificationsProperty(notification_preference);
        expect(expected_body).toBeDefined();
        return verifyNotificationObfuscated(conversation, textMessage, notification_preference);
      });
    });

    describe('for ephemeral messages', () => {
      beforeEach(() => {
        textMessage.ephemeral_expires(5000);
      });

      it('that contains text', () => {
        textMessage.assets.push(new Text('id', 'Hello world!'));
        return verifyNotificationEphemeral(conversation, textMessage);
      });

      it('that contains an image', () => {
        textMessage.assets.push(new Location());
        return verifyNotificationEphemeral(conversation, textMessage);
      });

      it('that contains a location', () => {
        textMessage.assets.push(new MediumImage('image'));
        return verifyNotificationEphemeral(conversation, textMessage);
      });
    });
  });

  describe('shows a well-formed group notification', () => {
    beforeEach(() => {
      notification_content.title = createTruncatedTitle(user.name(), conversation.display_name());
    });

    it('if a group is created', () => {
      (conversation as any).from = payload.users.get.one[0].id;
      message = new MemberMessage(translateForTest) as any;
      message.user(user);
      message.type = CONVERSATION_EVENT.CREATE;
      (message as any).memberMessageType = SystemMessageType.CONVERSATION_CREATE;

      const expected_body = translateForTest('notificationConversationCreate');
      expect(expected_body).toBeDefined();
      return verifyNotificationSystem(conversation, message, expected_body);
    });

    it('if a group is renamed', () => {
      const renameMessage = new RenameMessage('Lorem Ipsum Conversation', undefined, undefined, translateForTest);
      renameMessage.user(user);

      const expected_body = translateForTest('notificationConversationRename');
      expect(expected_body).toBeDefined();
      return verifyNotificationSystem(conversation, renameMessage, expected_body);
    });

    it('if a group message timer is updated', () => {
      message = new MessageTimerUpdateMessage(5000, translateForTest);
      message.user(user);

      const expectedBody = translateForTest('notificationConversationMessageTimerUpdate');
      expect(expectedBody).toBeDefined();
      return verifyNotificationSystem(conversation, message, expectedBody);
    });

    it('if a group message timer is reset', () => {
      message = new MessageTimerUpdateMessage(null, translateForTest);
      message.user(user);

      const expectedBody = translateForTest('notificationConversationMessageTimerReset');
      expect(expectedBody).toBeDefined();
      return verifyNotificationSystem(conversation, message, expectedBody);
    });
  });

  describe('shows a well-formed member notification', () => {
    let otherUser: User;
    let memberMessage: MemberMessage;

    beforeEach(() => {
      memberMessage = new MemberMessage(translateForTest);
      memberMessage.user(user);
      (memberMessage as any).memberMessageType = SystemMessageType.NORMAL;
      otherUser = userMapper.mapUserFromJson(payload.users.get.many[1], '');
    });

    describe('if people are added', () => {
      beforeEach(() => {
        memberMessage.type = CONVERSATION_EVENT.MEMBER_JOIN;
        notification_content.title = createTruncatedTitle(user.name(), conversation.display_name());
      });

      it('with one user being added to the conversation', () => {
        memberMessage.userEntities([otherUser]);

        const expected_body = translateForTest('notificationMemberJoinOne');
        expect(expected_body).toBeDefined();
        return verifyNotificationSystem(conversation, memberMessage, expected_body);
      });

      it('with you being added to the conversation', () => {
        otherUser.isMe = true;
        memberMessage.userEntities([otherUser]);

        const expected_body = translateForTest('notificationMemberJoinOne');
        expect(expected_body).toBeDefined();
        return verifyNotificationSystem(conversation, memberMessage, expected_body);
      });

      it('with multiple users being added to the conversation', () => {
        const user_ids = [entities.user.john_doe.id, entities.user.jane_roe.id];
        memberMessage.userIds(user_ids);

        const expected_body = translateForTest('notificationMemberJoinMany');
        expect(expected_body).toBeDefined();
        return verifyNotificationSystem(conversation, memberMessage, expected_body);
      });
    });

    describe('if people are removed', () => {
      beforeEach(() => {
        memberMessage.type = CONVERSATION_EVENT.MEMBER_LEAVE;

        notification_content.title = createTruncatedTitle(user.name(), conversation.display_name());
      });

      it('with one user being removed from the conversation', () => {
        memberMessage.userEntities([otherUser]);

        return notificationRepository.notify(memberMessage, undefined, conversation).then(() => {
          expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
        });
      });

      it('with you being removed from the conversation', () => {
        otherUser.isMe = true;
        memberMessage.userEntities([otherUser]);

        const expected_body = translateForTest('notificationMemberLeaveRemovedYou');
        expect(expected_body).toBeDefined();
        return verifyNotificationSystem(conversation, memberMessage, expected_body);
      });

      it('with multiple users being removed from the conversation', () => {
        const user_ets = userMapper.mapUsersFromJson(payload.users.get.many, '');
        memberMessage.userEntities(user_ets);

        return notificationRepository.notify(memberMessage, undefined, conversation).then(() => {
          expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
        });
      });

      it('with someone leaving the conversation by himself', () => {
        memberMessage.userEntities([memberMessage.user()]);

        return notificationRepository.notify(memberMessage, undefined, conversation).then(() => {
          expect(notificationRepository['showNotification']).not.toHaveBeenCalled();
        });
      });
    });
  });

  describe('shows a well-formed request notification', () => {
    let connectionEntity: ConnectionEntity;
    const expected_title = translateForTest('unavailableUser');
    let memberMessage: MemberMessage;

    beforeEach(() => {
      conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);

      connectionEntity = ConnectionMapper.mapConnectionFromJson(entities.connection);
      memberMessage = new MemberMessage(translateForTest);
      memberMessage.user(user);
    });

    it('if a connection request is incoming', () => {
      connectionEntity.status(ConnectionStatus.PENDING);
      memberMessage.memberMessageType = SystemMessageType.CONNECTION_REQUEST;

      const expected_body = translateForTest('notificationConnectionRequest');
      expect(expected_body).toBeDefined();
      return verifyNotificationSystem(conversation, memberMessage, expected_body, expected_title);
    });

    it('if your connection request was accepted', () => {
      memberMessage.memberMessageType = SystemMessageType.CONNECTION_ACCEPTED;

      const expected_body = translateForTest('notificationConnectionAccepted');
      expect(expected_body).toBeDefined();
      return verifyNotificationSystem(conversation, memberMessage, expected_body, expected_title);
    });

    it('if you are automatically connected', () => {
      memberMessage.memberMessageType = SystemMessageType.CONNECTION_CONNECTED;

      const expected_body = translateForTest('notificationConnectionConnected');
      expect(expected_body).toBeDefined();
      return verifyNotificationSystem(conversation, memberMessage, expected_body, expected_title);
    });
  });

  describe('shows a well-formed ping notification', () => {
    const expected_body = translateForTest('notificationPing');

    beforeAll(() => {
      user = userMapper.mapUserFromJson(payload.users.get.one[0], '');
    });

    beforeEach(() => {
      message = new PingMessage(translateForTest);
      message.user(user);
    });

    it('in a 1:1 conversation', () => {
      conversation.type(CONVERSATION_TYPE.ONE_TO_ONE);
      return verifyNotification(conversation, message, expected_body);
    });

    it('in a group conversation', () => {
      return verifyNotification(conversation, message, expected_body);
    });

    it('as an ephemeral message', () => {
      message.ephemeral_expires(5000);
      return verifyNotificationEphemeral(conversation, message);
    });
  });

  describe('shows a well-formed composite notification', () => {
    let compositeMessage: CompositeMessage;
    beforeEach(() => {
      compositeMessage = new CompositeMessage(undefined, translateForTest);
      compositeMessage.addAsset(new Text(createUuid(), '## headline!'));
    });

    it('even if notifications are disabled in preferences', () => {
      notificationRepository.updatedNotificationsProperty(NotificationPreference.NONE);

      return notificationRepository.notify(compositeMessage, undefined, conversation).then(() => {
        expect(notificationRepository['showNotification']).toHaveBeenCalled();
      });
    });

    it('even if notifications are disabled in conversation settings', () => {
      conversation.mutedState(NOTIFICATION_STATE.NOTHING);
      return notificationRepository.notify(compositeMessage, undefined, conversation).then(() => {
        expect(notificationRepository['showNotification']).toHaveBeenCalled();
      });
    });
  });

  describe('shouldNotifyInConversation', () => {
    let conversationEntity: Conversation;
    let messageEntity: ContentMessage;

    const userId = {domain: '', id: createUuid()};
    const shouldNotifyInConversation = NotificationRepository.shouldNotifyInConversation;

    function generateTextAsset(selfMentioned = false): Text {
      const mentionId = selfMentioned ? userId.id : createUuid();

      const textEntity = new Text(createUuid(), '@Gregor can you take a look?');
      const mentionEntity = new MentionEntity(0, 7, mentionId, userId.domain);
      textEntity.mentions([mentionEntity]);

      return textEntity;
    }

    beforeEach(() => {
      const selfUserEntity = new User(userId.id, '', translateForTest);
      selfUserEntity.isMe = true;
      selfUserEntity.teamId = createUuid();

      conversationEntity = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      conversationEntity.selfUser(selfUserEntity);

      messageEntity = new ContentMessage(createUuid(), translateForTest);
      messageEntity.user(selfUserEntity);
    });

    it('returns the correct value for all notifications', () => {
      messageEntity.addAsset(generateTextAsset());
      conversationEntity.mutedState(NOTIFICATION_STATE.EVERYTHING);
      const notifyInConversation = shouldNotifyInConversation(conversationEntity, messageEntity, userId);

      expect(notifyInConversation).toBe(true);
    });

    it('returns the correct value for no notifications', () => {
      messageEntity.addAsset(generateTextAsset());
      conversationEntity.mutedState(NOTIFICATION_STATE.NOTHING);
      const notifyInConversation = shouldNotifyInConversation(conversationEntity, messageEntity, userId);

      expect(notifyInConversation).toBe(false);
    });

    it('returns the correct value for self mentioned messages', () => {
      messageEntity.addAsset(generateTextAsset(true));
      conversationEntity.mutedState(NOTIFICATION_STATE.MENTIONS_AND_REPLIES);
      const notifyInConversation = shouldNotifyInConversation(conversationEntity, messageEntity, userId);

      expect(notifyInConversation).toBe(true);
    });

    it('returns the correct value for non-self mentioned messages', () => {
      messageEntity.addAsset(generateTextAsset());
      conversationEntity.mutedState(NOTIFICATION_STATE.MENTIONS_AND_REPLIES);
      const notifyInConversation = shouldNotifyInConversation(conversationEntity, messageEntity, userId);

      expect(notifyInConversation).toBe(false);
    });

    it('returns the correct value for self replies', () => {
      messageEntity.addAsset(generateTextAsset());

      const quoteEntity = new QuoteEntity({messageId: createUuid(), userId: userId.id});
      messageEntity.quote(quoteEntity);

      conversationEntity.mutedState(NOTIFICATION_STATE.MENTIONS_AND_REPLIES);
      const notifyInConversation = shouldNotifyInConversation(conversationEntity, messageEntity, userId);

      expect(notifyInConversation).toBe(true);
    });

    it('returns the correct value for non-self replies', () => {
      messageEntity.addAsset(generateTextAsset());

      const quoteEntity = new QuoteEntity({
        messageId: createUuid(),
        userId: createUuid(),
      });
      messageEntity.quote(quoteEntity);

      conversationEntity.mutedState(NOTIFICATION_STATE.MENTIONS_AND_REPLIES);
      const notifyInConversation = shouldNotifyInConversation(conversationEntity, messageEntity, userId);

      expect(notifyInConversation).toBe(false);
    });
  });
});
