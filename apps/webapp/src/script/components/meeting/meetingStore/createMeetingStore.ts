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

import {isUndefined} from '@sindresorhus/is';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {task, type Task} from 'true-myth';
import {createStore, type StoreApi} from 'zustand/vanilla';

import type {MeetingStoreDeps} from './meetingStoreDeps';
import {type RotateMeetingLinkError, rotateMeetingLinkErrors} from './rotateMeetingLinkErrors';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import type {User} from '../../../repositories/entity/user/user';
import {getLogger} from '../../../util/logger';
import {matchQualifiedIds} from '../../../util/qualifiedId';
import {loadMeetingsList} from '../loadMeetingsList';
import {mapApiMeetingToSeries} from '../mapApiMeetingToSeries';
import {mapMeetingInstanceToScheduleFormState} from '../mapMeetingInstanceToScheduleFormState';
import {meetingSubmitErrors, type MeetingSubmitErrors} from '../meetingSubmitErrors';
import type {ScheduleMeetingFormState} from '../scheduleMeetingModal/scheduleMeetingTypes';
import type {DeleteMeetingCommand} from '../shared/service/deleteMeeting';
import {
  type CreateMeetingSuccess,
  type MeetingSubmitSuccess,
  type ScheduleMeetingSuccess,
} from '../shared/service/meetingService';
import type {
  MeetNowMeetingCommand,
  ScheduleMeetingCommand,
  UpdateMeetingCommand,
} from '../shared/types/meetingCommandTypes';
import type {MeetingInstance} from '../types/meetingInstance';
import type {MeetingSeries} from '../types/meetingSeries';
import {toMeetingIdKey} from '../utils/toMeetingIdKey';

const logger = getLogger('createMeetingStore');

const toDeleteMeetingCommand = (meetingInstance: MeetingInstance): DeleteMeetingCommand => {
  return {
    meetingId: meetingInstance.meetingSeries.qualified_id,
    qualifiedConversation: meetingInstance.meetingSeries.qualified_conversation,
  };
};

const filterOutMeetingSeries = (meetingSeries: MeetingSeries[], meetingId: QualifiedId): MeetingSeries[] => {
  return meetingSeries.filter(series => {
    return !matchQualifiedIds(series.qualified_id, meetingId);
  });
};

const upsertMeetingSeries = (meetingSeries: MeetingSeries[], updatedSeries: MeetingSeries): MeetingSeries[] => {
  return [
    ...meetingSeries.filter(series => {
      return !matchQualifiedIds(series.qualified_id, updatedSeries.qualified_id);
    }),
    updatedSeries,
  ];
};

export const syncMeetingErrors = {
  fetchFailed: 'fetchFailed',
  mapFailed: 'mapFailed',
} as const;

export type SyncMeetingError = (typeof syncMeetingErrors)[keyof typeof syncMeetingErrors];

export type SyncMeetingResult = {
  meeting: MeetingSeries;
  applied: boolean;
};

export type EditMeetingData = {
  formState: ScheduleMeetingFormState;
  qualifiedConversation: MeetingSeries['qualified_conversation'];
  originalSelectedUsers: User[];
};

export type MeetingStoreState = {
  meetingSeries: MeetingSeries[];
  isLoading: boolean;
  hasLoadError: boolean;
  loadMeetings: () => Promise<void>;
  scheduleMeeting: (command: ScheduleMeetingCommand) => Task<ScheduleMeetingSuccess, MeetingSubmitErrors>;
  meetNowMeeting: (command: MeetNowMeetingCommand) => Task<CreateMeetingSuccess, MeetingSubmitErrors>;
  updateMeeting: (command: UpdateMeetingCommand) => Task<MeetingSubmitSuccess, MeetingSubmitErrors>;
  rotateMeetingLink: (meetingId: QualifiedId, password?: string) => Task<MeetingSeries, RotateMeetingLinkError>;
  deleteMeetingForMe: (meetingInstance: MeetingInstance) => Task<void, MeetingSubmitErrors>;
  deleteMeetingForAll: (meetingInstance: MeetingInstance) => Task<void, MeetingSubmitErrors>;
  removeMeetingByQualifiedId: (meetingId: QualifiedId) => void;
  syncMeetingByQualifiedId: (meetingId: QualifiedId) => Task<SyncMeetingResult, SyncMeetingError>;
  loadMeetingForEdit: (meetingInstance: MeetingInstance) => Task<EditMeetingData, MeetingSubmitErrors>;
};

export type MeetingStore = StoreApi<MeetingStoreState>;

type MeetingStoreInitialState = Partial<Pick<MeetingStoreState, 'meetingSeries' | 'isLoading' | 'hasLoadError'>>;

export const createMeetingStore = (deps: MeetingStoreDeps, initialState?: MeetingStoreInitialState): MeetingStore => {
  const meetingMutationVersions = new Map<string, number>();
  let meetingStoreMutationVersion = 0;
  const getMeetingMutationVersion = (meetingId: QualifiedId): number => {
    return meetingMutationVersions.get(toMeetingIdKey(meetingId)) ?? 0;
  };
  const incrementMeetingMutationVersion = (meetingId: QualifiedId): void => {
    const meetingIdKey = toMeetingIdKey(meetingId);
    meetingMutationVersions.set(meetingIdKey, getMeetingMutationVersion(meetingId) + 1);
    meetingStoreMutationVersion += 1;
  };

  return createStore<MeetingStoreState>((set, get) => {
    return {
      meetingSeries: initialState?.meetingSeries ?? [],
      isLoading: initialState?.isLoading ?? false,
      hasLoadError: initialState?.hasLoadError ?? false,
      loadMeetings: async () => {
        const mutationVersionBeforeFetch = meetingStoreMutationVersion;
        const hasExistingMeetings = get().meetingSeries.length > 0;

        if (hasExistingMeetings) {
          set({hasLoadError: false});
        } else {
          set({isLoading: true, hasLoadError: false});
        }

        const listResult = await loadMeetingsList(deps.meetingsRepository);

        if (meetingStoreMutationVersion !== mutationVersionBeforeFetch) {
          set({isLoading: false});
          return;
        }

        set({meetingSeries: listResult.meetingSeries, hasLoadError: listResult.hasLoadError, isLoading: false});
      },
      scheduleMeeting: command => {
        return deps.serviceTasks.scheduleMeeting(command).andThen(result => {
          return get()
            .syncMeetingByQualifiedId(result.qualifiedMeetingId)
            .map(() => {
              return result;
            })
            .orElse(() => {
              return task.resolve(result);
            });
        });
      },
      meetNowMeeting: command => {
        return deps.serviceTasks.meetNowMeeting(command).andThen(result => {
          return get()
            .syncMeetingByQualifiedId(result.qualifiedMeetingId)
            .map(() => {
              return result;
            })
            .orElse(() => {
              return task.resolve(result);
            });
        });
      },
      updateMeeting: command => {
        return deps.serviceTasks.updateMeeting(command).andThen(result => {
          return get()
            .syncMeetingByQualifiedId(command.meetingId)
            .map(() => {
              return {failedToAdd: result.failedToAdd};
            })
            .orElse(() => {
              return task.resolve({failedToAdd: result.failedToAdd});
            });
        });
      },
      rotateMeetingLink: (meetingId, password) => {
        return deps.meetingsRepository
          .rotateMeetingLink(meetingId, password)
          .mapRejected(error => {
            const isNotFoundResponse =
              typeof error === 'object' &&
              error !== null &&
              'response' in error &&
              typeof error.response === 'object' &&
              error.response !== null &&
              'status' in error.response &&
              error.response.status === HTTP_STATUS.NOT_FOUND;
            return isNotFoundResponse ? rotateMeetingLinkErrors.notFound : rotateMeetingLinkErrors.requestFailed;
          })
          .andThen(apiMeeting => {
            const mapResult = mapApiMeetingToSeries(apiMeeting);
            if (mapResult.isErr) {
              return task.reject<MeetingSeries, RotateMeetingLinkError>(rotateMeetingLinkErrors.invalidResponse);
            }

            const existingSeries = get().meetingSeries.find(series => {
              return matchQualifiedIds(series.qualified_id, meetingId);
            });
            const updatedSeries = isUndefined(existingSeries)
              ? mapResult.value
              : {
                  ...existingSeries,
                  ...(isUndefined(mapResult.value.link) ? {} : {link: mapResult.value.link}),
                  has_password: mapResult.value.has_password,
                };

            incrementMeetingMutationVersion(meetingId);
            set(state => {
              return {meetingSeries: upsertMeetingSeries(state.meetingSeries, updatedSeries)};
            });
            return task.resolve<MeetingSeries, RotateMeetingLinkError>(updatedSeries);
          });
      },
      deleteMeetingForMe: meetingInstance => {
        return deps.serviceTasks.deleteMeetingForMe(toDeleteMeetingCommand(meetingInstance));
      },
      deleteMeetingForAll: meetingInstance => {
        return deps.serviceTasks.deleteMeetingForAll(toDeleteMeetingCommand(meetingInstance));
      },
      removeMeetingByQualifiedId: meetingId => {
        incrementMeetingMutationVersion(meetingId);
        set(state => {
          return {
            meetingSeries: filterOutMeetingSeries(state.meetingSeries, meetingId),
          };
        });
      },
      syncMeetingByQualifiedId: meetingId => {
        const mutationVersionBeforeFetch = getMeetingMutationVersion(meetingId);

        return deps.meetingsRepository
          .getMeeting(meetingId)
          .mapRejected((error): SyncMeetingError => {
            logger.warn('Failed to fetch meeting for sync', {error, qualifiedId: meetingId});
            return syncMeetingErrors.fetchFailed;
          })
          .andThen(apiMeeting => {
            const mapResult = mapApiMeetingToSeries(apiMeeting);

            if (mapResult.isErr) {
              logger.warn('Failed to map fetched meeting for sync', {
                error: mapResult.error,
                qualifiedId: meetingId,
              });
              return task.reject<SyncMeetingResult, SyncMeetingError>(syncMeetingErrors.mapFailed);
            }

            return task.resolve<SyncMeetingResult, SyncMeetingError>({meeting: mapResult.value, applied: false});
          })
          .map(({meeting}) => {
            const applied = getMeetingMutationVersion(meetingId) === mutationVersionBeforeFetch;
            if (applied) {
              set(state => {
                return {meetingSeries: upsertMeetingSeries(state.meetingSeries, meeting)};
              });
              meetingStoreMutationVersion += 1;
            }

            return {meeting, applied};
          });
      },
      loadMeetingForEdit: meetingInstance => {
        const {meetingSeries} = meetingInstance;

        return deps.meetingsRepository
          .getMeeting(meetingSeries.qualified_id)
          .mapRejected(() => {
            return meetingSubmitErrors.updateFailed;
          })
          .andThen(apiMeeting => {
            return deps.conversationRepository
              .safeGetConversationById(meetingSeries.qualified_conversation)
              .mapRejected(() => {
                return meetingSubmitErrors.updateFailed;
              })
              .map(conversation => {
                const selectedUsers = [...conversation.participating_user_ets()];
                const formState = mapMeetingInstanceToScheduleFormState(
                  meetingInstance,
                  selectedUsers,
                  deps.clock,
                  apiMeeting.invited_emails,
                );

                return {
                  formState,
                  qualifiedConversation: meetingSeries.qualified_conversation,
                  originalSelectedUsers: selectedUsers,
                };
              });
          });
      },
    };
  });
};
