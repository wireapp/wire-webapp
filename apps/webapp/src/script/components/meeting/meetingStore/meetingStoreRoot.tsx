/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

import {type FunctionComponent, type ReactNode, useEffect, useMemo} from 'react';

import {amplify} from 'amplify';
import ko from 'knockout';
import {container} from 'tsyringe';

import {Availability} from '@wireapp/protocol-messaging';

import {createMeetingLifecycleDispatcher} from './createMeetingLifecycleDispatcher';
import {createMeetingStore} from './createMeetingStore';
import {MeetingStoreProvider} from './meetingStoreProvider';
import {subscribeToMeetingConversationEvents} from './subscribeToMeetingConversationEvents';
import {subscribeToMeetingLifecycleEvents} from './subscribeToMeetingLifecycleEvents';

import {createBrowserSystemNotificationApi} from '../../../browser/notification/createSystemNotificationApiFromBrowserNotification';
import {useApplicationContext} from '../../../page/rootProvider';
import {AudioType} from '../../../repositories/audio/audioType';
import {CallState} from '../../../repositories/calling/callState';
import {UserState} from '../../../repositories/user/userState';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';
import {getLogger} from '../../../util/logger';
import {matchQualifiedIds} from '../../../util/qualifiedId';
import {formatTimeShort} from '../../../util/timeUtil';
import {useMeetingsFeatureFlag} from '../../../util/useMeetingsFeatureFlag';
import {WebAppEvents} from '../../../webAppEvents';
import {createMeetingReminderOsNotifier} from '../createMeetingReminderOsNotifier';
import {createMeetingReminderScheduler} from '../createMeetingReminderScheduler';
import {createMeetingStartAlert} from '../createMeetingStartAlert';
import {createMeetingStartScheduler} from '../createMeetingStartScheduler';
import {createBrowserDeviceTimeZone} from '../deviceTimeZone';
import {createMeetingNotificationEventHandlers} from '../meetingNotificationEventHandlers';
import {
  type AddNotificationInput,
  MeetingNotificationKind,
  useMeetingNotificationStore,
} from '../meetingNotificationStore/meetingNotificationStore';
import type {CallSnapshot} from '../meetingPrep/isMeetingCallInProgress';
import {MeetingPrepModalHost} from '../meetingPrep/meetingPrepModalHost';
import {useMeetingPrepModal} from '../meetingPrep/useMeetingPrepModal';
import {resolveCurrentMeetingReminderPayload} from '../resolveCurrentMeetingReminderPayload';
import {RotateMeetingLinkModal} from '../rotateMeetingLinkModal/rotateMeetingLinkModal';
import {deleteMeetingForAll, deleteMeetingForMe} from '../shared/service/deleteMeeting';
import {meetNowMeeting, scheduleMeeting, updateMeeting} from '../shared/service/meetingService';

const logger = getLogger('MeetingStoreRoot');

type MeetingStoreRootProps = {
  children: ReactNode;
};

/**
 * Owns the single meeting store of a signed-in session and keeps it in sync with the
 * meeting lifecycle events, independently of whether the meetings view is currently rendered.
 */
export const MeetingStoreRoot: FunctionComponent<MeetingStoreRootProps> = ({children}: MeetingStoreRootProps) => {
  const {mainViewModel, clock, fireAndForgetInvoker, translate} = useApplicationContext();
  const {canViewMeetings, canManageMeetings} = useMeetingsFeatureFlag();
  const meetingPrepSession = useMeetingPrepModal(state => {
    return state.session;
  });
  const {
    meetings: meetingsRepository,
    conversation: conversationRepository,
    calling: callingRepository,
    audio: audioRepository,
  } = mainViewModel.content.repositories;
  const deviceTimeZone = useMemo(() => {
    return createBrowserDeviceTimeZone();
  }, []);

  const store = useMemo(() => {
    const meetingServiceDeps = {
      meetingsRepository,
      conversationRepository,
      callingRepository,
      clock,
      deviceTimeZone,
    };

    return createMeetingStore({
      ...meetingServiceDeps,
      serviceTasks: {
        scheduleMeeting: command => {
          return scheduleMeeting(command, meetingServiceDeps);
        },
        meetNowMeeting: command => {
          return meetNowMeeting(command, meetingServiceDeps);
        },
        updateMeeting: command => {
          return updateMeeting(command, meetingServiceDeps);
        },
        deleteMeetingForMe: command => {
          return deleteMeetingForMe(command, meetingServiceDeps);
        },
        deleteMeetingForAll: command => {
          return deleteMeetingForAll(command, meetingServiceDeps);
        },
      },
    });
  }, [meetingsRepository, conversationRepository, callingRepository, clock, deviceTimeZone]);

  useEffect(() => {
    if (!canViewMeetings) {
      logger.info('meeting reminder scheduler not started because meetings are disabled');
      return undefined;
    }

    const dispatcher = createMeetingLifecycleDispatcher({
      loadMeetings: () => {
        return store.getState().loadMeetings();
      },
      syncMeeting: meetingId => {
        return store.getState().syncMeetingByQualifiedId(meetingId);
      },
      removeMeeting: meetingId => {
        return store.getState().removeMeetingByQualifiedId(meetingId);
      },
      reportOperationFailure: operationName => {
        logger.warn('meeting lifecycle operation failed', {operationName});
      },
    });

    const notificationStore = useMeetingNotificationStore.getState();
    const selfUser = container.resolve(UserState).self();
    const getAvailability = (): Availability.Type => {
      return selfUser.availability();
    };
    const addNotificationUnlessAway = (notification: AddNotificationInput): void => {
      if (getAvailability() !== Availability.Type.AWAY) {
        notificationStore.addNotification(notification);
      }
    };
    const notificationHandlers = createMeetingNotificationEventHandlers({
      getMeetingSeries: () => {
        return store.getState().meetingSeries;
      },
      clock,
      addNotification: addNotificationUnlessAway,
      dismissNotificationsForMeeting: notificationStore.dismissNotificationsForMeeting,
      logger,
    });
    const reminderOsNotifier = createMeetingReminderOsNotifier({
      notificationApi: createBrowserSystemNotificationApi(),
      getAvailability,
      openMeetingsList: () => {
        return mainViewModel.list.openMeetingsList();
      },
      openMeetingPrep: payload => {
        useMeetingPrepModal.getState().open({
          meetingTitle: payload.meetingTitle,
          meetingStartTime: payload.meetingStartTime,
          qualifiedOrganizerId: payload.qualifiedCreator,
          qualifiedMeetingId: payload.qualifiedId,
          qualifiedConversationId: payload.qualifiedConversationId,
        });
      },
      currentReminderPayload: payload => {
        return resolveCurrentMeetingReminderPayload(store.getState().meetingSeries, payload);
      },
      formatMeetingTime: formatTimeShort,
      translate,
      logger,
    });
    // One scheduler, two sinks. Each checks availability when the reminder fires.
    const reminderScheduler = createMeetingReminderScheduler({
      clock,
      onReminder: payload => {
        logger.info('meeting reminder callback started', {
          meetingId: payload.qualifiedId.id,
          meetingStartTime: payload.meetingStartTime,
          availability: getAvailability(),
        });
        const notificationCountBefore = useMeetingNotificationStore.getState().notifications.length;
        addNotificationUnlessAway({
          ...payload,
          kind: MeetingNotificationKind.REMINDER,
        });
        logger.info('meeting reminder reached notification store', {
          meetingId: payload.qualifiedId.id,
          meetingStartTime: payload.meetingStartTime,
          availability: getAvailability(),
          notificationCountBefore,
          notificationCountAfter: useMeetingNotificationStore.getState().notifications.length,
        });
        reminderOsNotifier.notify(payload);
      },
    });
    logger.info('meeting reminder scheduler created');

    const callState = container.resolve(CallState);
    const callSnapshots = ko.pureComputed((): readonly CallSnapshot[] => {
      return callState.calls().map(call => {
        return {qualifiedConversationId: call.conversation.qualifiedId, state: call.state()};
      });
    });
    const startAlert = createMeetingStartAlert({
      notificationApi: createBrowserSystemNotificationApi(),
      playSound: volume => {
        fireAndForgetInvoker.fireAndForget(async () => {
          await audioRepository.play(AudioType.MEETING_START, false, volume);
        });
      },
      stopSound: () => {
        audioRepository.stop(AudioType.MEETING_START);
      },
      isAway: () => {
        return getAvailability() === Availability.Type.AWAY;
      },
      isSelf: userId => {
        return matchQualifiedIds(userId, selfUser.qualifiedId);
      },
      getCalls: callSnapshots,
      openMeetingPrep: ({meetingSeries, start, end}) => {
        mainViewModel.list.openMeetingsList();
        useMeetingPrepModal.getState().open({
          meetingTitle: meetingSeries.title,
          meetingStartTime: start.toISOString(),
          meetingEndTime: end.toISOString(),
          qualifiedOrganizerId: meetingSeries.qualified_creator,
          qualifiedMeetingId: meetingSeries.qualified_id,
          qualifiedConversationId: meetingSeries.qualified_conversation,
        });
      },
      formatMeetingTime: formatTimeShort,
      translate,
      logger,
    });
    const startScheduler = createMeetingStartScheduler({
      clock,
      onStart: event => {
        logger.info('meeting start reached', {
          meetingId: event.meetingInstance.meetingSeries.qualified_id.id,
          meetingStartTime: event.meetingInstance.start.toISOString(),
          isCatchUp: event.isCatchUp,
        });
        startAlert.onStart(event);
      },
      onEnd: meetingInstance => {
        logger.info('meeting start occurrence ended', {
          meetingId: meetingInstance.meetingSeries.qualified_id.id,
          meetingStartTime: meetingInstance.start.toISOString(),
        });
        startAlert.onEnd(meetingInstance);
      },
    });
    const callSnapshotSubscription = callSnapshots.subscribe(startAlert.onCallsChanged);

    const unsubscribeFromNotificationStore = useMeetingNotificationStore.subscribe((state, previousState) => {
      if (state.notifications !== previousState.notifications) {
        startAlert.onNotificationsChanged(state.notifications, previousState.notifications);
        logger.info('meeting notification store changed', {
          notificationCountBefore: previousState.notifications.length,
          notificationCountAfter: state.notifications.length,
          reminderCount: state.notifications.filter(notification => {
            return notification.kind === MeetingNotificationKind.REMINDER;
          }).length,
        });
      }
    });

    type GetSelfUserQualifiedIdResult = {domain: string; id: string};
    const getSelfUserQualifiedId = (): GetSelfUserQualifiedIdResult => {
      return container.resolve(UserState).self().qualifiedId;
    };

    let isMeetingStoreRootActive = true;
    let meetingRecoveryQueued = false;

    const recoverMeetingReminders = (): void => {
      if (!isMeetingStoreRootActive || meetingRecoveryQueued) {
        return;
      }

      meetingRecoveryQueued = true;
      logger.info('meeting reminder recovery requested');
      fireAndForgetInvoker.fireAndForget(async () => {
        try {
          await dispatcher.waitUntilAllSettled();
          if (!isMeetingStoreRootActive) {
            return;
          }

          const meetingSeries = store.getState().meetingSeries;
          logger.info('meeting reminder recovery applying current meetings', {
            meetingCount: meetingSeries.length,
          });
          reminderScheduler.reconcile(meetingSeries);
          reminderScheduler.sync(meetingSeries);
          startScheduler.sync(meetingSeries);
        } finally {
          meetingRecoveryQueued = false;
        }
      });
    };

    const onMeetingCancelled = (
      meetingId: GetSelfUserQualifiedIdResult,
      options?: Parameters<typeof notificationHandlers.onMeetingCancelled>[1],
    ): void => {
      reminderScheduler.invalidate(meetingId);
      startScheduler.invalidate(meetingId);
      notificationHandlers.onMeetingCancelled(meetingId, options);
    };

    const unsubscribeFromMeetingLifecycleEvents = subscribeToMeetingLifecycleEvents({
      dispatcher,
      getSelfUserQualifiedId,
      notifyMeetingChange: notificationHandlers.notifyMeetingChange,
      notifyUpdate: notificationHandlers.notifyUpdate,
      onMeetingCancelled,
    });
    const unsubscribeFromMeetingConversationEvents = subscribeToMeetingConversationEvents({
      dispatcher,
      getMeetingSeries: () => {
        return store.getState().meetingSeries;
      },
      onMeetingCancelled,
    });
    const unsubscribeFromMeetingStore = store.subscribe((state, previousState) => {
      if (state.meetingSeries !== previousState.meetingSeries) {
        logger.info('meeting reminder scheduler syncing', {meetingCount: state.meetingSeries.length});
        notificationHandlers.retryPendingNotifications();
        reminderScheduler.sync(state.meetingSeries);
        startScheduler.sync(state.meetingSeries);
      }
    });

    reminderScheduler.sync(store.getState().meetingSeries);
    startScheduler.sync(store.getState().meetingSeries);
    logger.info('meeting reminder scheduler initial sync', {meetingCount: store.getState().meetingSeries.length});
    dispatcher.enqueueInitialLoad();
    amplify.subscribe(WebAppEvents.CONNECTION.ONLINE, recoverMeetingReminders);

    return () => {
      isMeetingStoreRootActive = false;
      amplify.unsubscribe(WebAppEvents.CONNECTION.ONLINE, recoverMeetingReminders);
      unsubscribeFromMeetingLifecycleEvents();
      unsubscribeFromMeetingConversationEvents();
      unsubscribeFromMeetingStore();
      unsubscribeFromNotificationStore();
      reminderScheduler.stop();
      logger.info('meeting reminder scheduler stopped');
      reminderOsNotifier.stop();
      startScheduler.stop();
      startAlert.stop();
      callSnapshotSubscription.dispose();
      callSnapshots.dispose();
    };
  }, [canViewMeetings, store, clock, fireAndForgetInvoker, mainViewModel, translate, audioRepository]);

  return (
    <MeetingStoreProvider store={store} canManageMeetings={canManageMeetings}>
      {children}
      <ThemeProvider>
        <RotateMeetingLinkModal />
      </ThemeProvider>
      {meetingPrepSession.isJust && (
        <ThemeProvider>
          <MeetingPrepModalHost />
        </ThemeProvider>
      )}
    </MeetingStoreProvider>
  );
};
