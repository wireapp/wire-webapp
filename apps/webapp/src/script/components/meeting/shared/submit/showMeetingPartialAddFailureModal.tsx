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

import {isEmptyArray, isUndefined} from '@sindresorhus/is';

import type {QualifiedId} from '../../../../apiClient/user/qualifiedId';
import {
  type AddUsersFailure,
  AddUsersFailureReasons,
} from '../../../../core/conversation/conversationService/conversationService.types';
import type {User} from '../../../../repositories/entity/user/user';
import type {Translate, TranslationKey} from '../../../../util/localizerUtil/translationTypes';
import {matchQualifiedIds} from '../../../../util/qualifiedId';
import {PrimaryModal} from '../../../modals/primaryModal';
import type {
  PrimaryModalTranslatedCompatibilityReplacement,
  PrimaryModalTranslatedMessage,
  PrimaryModalTranslatedTranslation,
  PrimaryModalTranslatedValue,
} from '../../../modals/primaryModal/primaryModalTranslatedMessage';
import {getUserNameWithTranslate} from '../../../userName/userName';

const singularTranslationKeyByReason = {
  [AddUsersFailureReasons.NON_FEDERATING_BACKENDS]: 'failedToAddParticipantSingularNonFederatingBackends',
  [AddUsersFailureReasons.UNREACHABLE_BACKENDS]: 'failedToAddParticipantSingularOfflineBackend',
  [AddUsersFailureReasons.OFFLINE_FOR_TOO_LONG]: 'failedToAddParticipantSingularOfflineForTooLong',
  [AddUsersFailureReasons.NOT_MLS_CAPABLE]: 'failedToAddParticipantSingularNotMlsCapable',
  [AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED]: 'failedToAddParticipantSingularKeyPackageClaimFailed',
} as const satisfies Record<AddUsersFailureReasons, TranslationKey>;

const singularDetailsTranslationKeyByReason = {
  [AddUsersFailureReasons.NON_FEDERATING_BACKENDS]: 'failedToAddParticipantsSingularDetailsNonFederatingBackends',
  [AddUsersFailureReasons.UNREACHABLE_BACKENDS]: 'failedToAddParticipantsSingularDetailsOfflineBackend',
  [AddUsersFailureReasons.OFFLINE_FOR_TOO_LONG]: 'failedToAddParticipantsSingularDetailsOfflineForTooLong',
  [AddUsersFailureReasons.NOT_MLS_CAPABLE]: 'failedToAddParticipantsSingularDetailsNotMlsCapable',
  [AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED]: 'failedToAddParticipantsSingularDetailsKeyPackageClaimFailed',
} as const satisfies Record<AddUsersFailureReasons, TranslationKey>;

const pluralDetailsTranslationKeyByReason = {
  [AddUsersFailureReasons.NON_FEDERATING_BACKENDS]: 'failedToAddParticipantsPluralDetailsNonFederatingBackends',
  [AddUsersFailureReasons.UNREACHABLE_BACKENDS]: 'failedToAddParticipantsPluralDetailsOfflineBackend',
  [AddUsersFailureReasons.OFFLINE_FOR_TOO_LONG]: 'failedToAddParticipantsPluralDetailsOfflineForTooLong',
  [AddUsersFailureReasons.NOT_MLS_CAPABLE]: 'failedToAddParticipantsPluralDetailsNotMlsCapable',
  [AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED]: 'failedToAddParticipantsPluralDetailsKeyPackageClaimFailed',
} as const satisfies Record<AddUsersFailureReasons, TranslationKey>;

const findUser = (users: User[], qualifiedId: QualifiedId): User | undefined => {
  return users.find(user => {
    return matchQualifiedIds(qualifiedId, user.qualifiedId);
  });
};

const getDisplayName = (users: User[], qualifiedId: QualifiedId, translate: Translate): string => {
  const user = findUser(users, qualifiedId);
  if (isUndefined(user)) {
    return `${qualifiedId.id}@${qualifiedId.domain}`;
  }

  return getUserNameWithTranslate(user, translate);
};

const getDomainStr = (failure: AddUsersFailure): string | undefined => {
  return 'backends' in failure ? Array.from(new Set(failure.backends)).join(', ') : undefined;
};

function createMeetingTranslatedValue(placeholder: string, runtimeText: string): PrimaryModalTranslatedValue {
  return {
    alternatePlaceholders: [],
    placeholder,
    runtimeText,
  };
}

function createMeetingTranslatedTranslation(
  translationKey: TranslationKey,
  values: readonly PrimaryModalTranslatedValue[],
  compatibilityReplacements: readonly PrimaryModalTranslatedCompatibilityReplacement[],
): PrimaryModalTranslatedTranslation {
  return {
    compatibilityReplacements,
    components: [{kind: 'bold', markerName: 'bold'}],
    kind: 'translation',
    layout: 'default',
    translationKey,
    values,
  };
}

function createFailureDetailsTranslation(
  failure: AddUsersFailure,
  users: User[],
  translate: Translate,
): PrimaryModalTranslatedTranslation | undefined {
  const failureUsers = failure.users
    .map(userId => {
      return findUser(users, userId);
    })
    .filter((user): user is User => {
      return !isUndefined(user);
    });

  if (isEmptyArray(failureUsers)) {
    return undefined;
  }

  const domainStr = getDomainStr(failure);
  const {reason} = failure;

  if (failureUsers.length === 1) {
    const translationKey = singularDetailsTranslationKeyByReason[reason];
    const values = [createMeetingTranslatedValue('name', getUserNameWithTranslate(failureUsers[0], translate))];

    if (reason === AddUsersFailureReasons.UNREACHABLE_BACKENDS) {
      values.push(createMeetingTranslatedValue('domain', domainStr ?? failureUsers[0].domain));
    }

    return createMeetingTranslatedTranslation(translationKey, values, []);
  }

  const translationKey = pluralDetailsTranslationKeyByReason[reason];
  const values = [
    createMeetingTranslatedValue('name', getUserNameWithTranslate(failureUsers[0], translate)),
    createMeetingTranslatedValue(
      'names',
      failureUsers
        .slice(1)
        .map(user => {
          return getUserNameWithTranslate(user, translate);
        })
        .join(', '),
    ),
  ];

  if (reason === AddUsersFailureReasons.UNREACHABLE_BACKENDS) {
    values.push(createMeetingTranslatedValue('domain', domainStr ?? ''));
  }

  let compatibilityReplacements: readonly PrimaryModalTranslatedCompatibilityReplacement[] = [];
  if (translationKey === 'failedToAddParticipantsPluralDetailsOfflineForTooLong') {
    compatibilityReplacements = [{replacementMarkerName: 'names', source: '[/bold]{names}[/bold]'}];
  }

  return createMeetingTranslatedTranslation(translationKey, values, compatibilityReplacements);
}

function createMeetingPartialAddFailureTranslation(
  failedToAdd: AddUsersFailure[],
  users: User[],
  translate: Translate,
): PrimaryModalTranslatedMessage | undefined {
  const allUserIds = failedToAdd.flatMap(failure => {
    return failure.users;
  });

  if (isEmptyArray(allUserIds)) {
    return undefined;
  }

  if (allUserIds.length === 1) {
    const qualifiedId = allUserIds[0];
    const failure = failedToAdd.find(currentFailure => {
      return currentFailure.users.some(userId => {
        return matchQualifiedIds(userId, qualifiedId);
      });
    });

    if (isUndefined(failure)) {
      return undefined;
    }

    const translationKey = singularTranslationKeyByReason[failure.reason];
    const name = getDisplayName(users, qualifiedId, translate);
    const domainStr = getDomainStr(failure) ?? findUser(users, qualifiedId)?.domain ?? qualifiedId.domain;
    const values = [createMeetingTranslatedValue('name', name)];

    if (failure.reason === AddUsersFailureReasons.UNREACHABLE_BACKENDS) {
      values.push(createMeetingTranslatedValue('domain', domainStr));
    }

    return createMeetingTranslatedTranslation(translationKey, values, []);
  }

  const translations = [
    createMeetingTranslatedTranslation(
      'failedToAddParticipantsPlural',
      [createMeetingTranslatedValue('total', allUserIds.length.toString())],
      [],
    ),
  ];

  for (const failure of failedToAdd) {
    const translation = createFailureDetailsTranslation(failure, users, translate);
    if (!isUndefined(translation)) {
      translations.push(translation);
    }
  }

  return {
    kind: 'sequence',
    messages: translations,
  };
}

type ShowMeetingPartialAddFailureModalParams = {
  failedToAdd: AddUsersFailure[];
  users: User[];
  translate: Translate;
};

export const showMeetingPartialAddFailureModal = ({
  failedToAdd,
  users,
  translate,
}: ShowMeetingPartialAddFailureModalParams): void => {
  if (isEmptyArray(failedToAdd)) {
    return;
  }

  const translatedMessage = createMeetingPartialAddFailureTranslation(failedToAdd, users, translate);

  if (isUndefined(translatedMessage)) {
    return;
  }

  setTimeout(() => {
    PrimaryModal.show(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        text: {
          title: translate('meetings.scheduleModal.error.addParticipantsFailed'),
          translatedMessage,
        },
      },
      undefined,
      translate,
    );
  }, 0);
};
