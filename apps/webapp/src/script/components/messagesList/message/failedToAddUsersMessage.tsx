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

import {Fragment, useMemo, useState} from 'react';
import type {ReactNode} from 'react';

import {isUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {backendErrorLink, warning} from './contentMessage/warnings/warnings.styles';
import {MessageTime} from './messageTime';
import {useMessageFocusedTabIndex} from './util';

import {Config} from '../../../config';
import {
  type AddUsersFailure,
  AddUsersFailureReasons,
} from '../../../core/conversation/conversationService/conversationService.types';
import {useApplicationContext} from '../../../page/rootProvider';
import {FailedToAddUsersMessage as FailedToAddUsersMessageEntity} from '../../../repositories/entity/message/failedToAddUsersMessage';
import {User} from '../../../repositories/entity/user/user';
import {UserState} from '../../../repositories/user/userState';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import {Link, LinkVariant} from '../../../uiKit/typography/link/link';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import type {ReactTranslationMarker} from '../../../util/localizerUtil/reactLocalizerUtil';
import {createReactTranslationMarker, renderReactTranslation} from '../../../util/localizerUtil/reactLocalizerUtil';
import type {Translate, TranslationKey} from '../../../util/localizerUtil/translationTypes';
import {matchQualifiedIds} from '../../../util/qualifiedId';
import * as Icon from '../../icon';
import {getUserNameWithTranslate} from '../../userName/userName';

interface FailedToAddUsersMessageProps {
  isMessageFocused: boolean;
  message: FailedToAddUsersMessageEntity;
  userState?: UserState;
}

const config = Config.getConfig();

const reasonToMessageDataMap = {
  [AddUsersFailureReasons.NON_FEDERATING_BACKENDS]: {
    link: {
      url: config.URL.SUPPORT.OFFLINE_BACKEND,
      name: 'go-offline-backend',
    },
    translationLabel: 'NonFederatingBackends',
  },
  [AddUsersFailureReasons.UNREACHABLE_BACKENDS]: {
    link: {url: config.URL.SUPPORT.OFFLINE_BACKEND, name: 'go-offline-backend'},
    translationLabel: 'OfflineBackend',
  },
  [AddUsersFailureReasons.OFFLINE_FOR_TOO_LONG]: {
    link: {url: config.URL.SUPPORT.OFFLINE_BACKEND, name: 'go-offline-backend'},
    translationLabel: 'OfflineForTooLong',
  },
  [AddUsersFailureReasons.NOT_MLS_CAPABLE]: {
    link: {url: config.URL.SUPPORT.MLS_LEARN_MORE, name: 'mls-learn-more'},
    translationLabel: 'NotMlsCapable',
  },
  [AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED]: {
    link: undefined,
    translationLabel: undefined,
  },
} as const;

type CreateLearnMoreLinkOptions = {
  readonly link: (typeof reasonToMessageDataMap)[AddUsersFailureReasons]['link'];
  readonly messageFocusedTabIndex: ReturnType<typeof useMessageFocusedTabIndex>;
  readonly translate: Translate;
};

function createLearnMoreLink(options: CreateLearnMoreLinkOptions): ReactNode {
  const {link, messageFocusedTabIndex, translate} = options;

  if (isUndefined(link)) {
    return null;
  }

  return (
    <Fragment>
      {' '}
      <Link
        tabIndex={messageFocusedTabIndex}
        targetBlank
        variant={LinkVariant.PRIMARY}
        href={link.url}
        data-uie-name={link.name}
        css={backendErrorLink}
      >
        {translate('offlineBackendLearnMore')}
      </Link>
    </Fragment>
  );
}

interface MessageDetailsProps {
  failure: AddUsersFailure;
  isMessageFocused: boolean;
  allUsers: User[];
  translate: Translate;
}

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

const singularTranslationKeyByReason = {
  [AddUsersFailureReasons.NON_FEDERATING_BACKENDS]: 'failedToAddParticipantSingularNonFederatingBackends',
  [AddUsersFailureReasons.UNREACHABLE_BACKENDS]: 'failedToAddParticipantSingularOfflineBackend',
  [AddUsersFailureReasons.OFFLINE_FOR_TOO_LONG]: 'failedToAddParticipantSingularOfflineForTooLong',
  [AddUsersFailureReasons.NOT_MLS_CAPABLE]: 'failedToAddParticipantSingularNotMlsCapable',
  [AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED]: 'failedToAddParticipantSingularKeyPackageClaimFailed',
} as const satisfies Record<AddUsersFailureReasons, TranslationKey>;

type FailedToAddTranslationPlaceholder = 'name' | 'names' | 'domain' | 'total';

type FailedToAddTranslationValue = {
  readonly placeholder: FailedToAddTranslationPlaceholder;
  readonly marker: ReactTranslationMarker;
  readonly runtimeText: string;
};

type RenderFailedToAddTranslationOptions = {
  readonly translate: Translate;
  readonly translationKey: TranslationKey;
  readonly values: readonly FailedToAddTranslationValue[];
};

const failedToAddBoldMarker = createReactTranslationMarker('failed-to-add-bold');
const failedToAddNameMarker = createReactTranslationMarker('failed-to-add-name');
const failedToAddNamesMarker = createReactTranslationMarker('failed-to-add-names');
const failedToAddDomainMarker = createReactTranslationMarker('failed-to-add-domain');
const failedToAddTotalMarker = createReactTranslationMarker('failed-to-add-total');

const failedToAddReactTranslationFormatting = {
  '/bold': failedToAddBoldMarker.end,
  bold: failedToAddBoldMarker.start,
};

function getFailedToAddMarkerSubstitutions(values: readonly FailedToAddTranslationValue[]): Record<string, string> {
  return Object.fromEntries(
    values.map(({placeholder, marker}) => {
      return [placeholder, marker.substitution];
    }),
  );
}

function applyFailedToAddTranslationCompatibility(translationKey: TranslationKey, translatedText: string): string {
  if (translationKey !== 'failedToAddParticipantsPluralDetailsOfflineForTooLong') {
    return translatedText;
  }

  const malformedNamesRegion = `${failedToAddBoldMarker.end}${failedToAddNamesMarker.substitution}${failedToAddBoldMarker.end}`;
  return translatedText.replace(malformedNamesRegion, failedToAddNamesMarker.substitution);
}

function renderFailedToAddReactTranslation(options: RenderFailedToAddTranslationOptions): ReactNode[] {
  const {translate, translationKey, values} = options;
  const translatedText = applyFailedToAddTranslationCompatibility(
    translationKey,
    translate(translationKey, getFailedToAddMarkerSubstitutions(values), failedToAddReactTranslationFormatting),
  );

  return renderReactTranslation({
    translatedText,
    componentReplacements: [
      {
        start: failedToAddBoldMarker.start,
        end: failedToAddBoldMarker.end,
        render(children): ReactNode {
          return <strong>{children}</strong>;
        },
      },
    ],
    nodeReplacements: [],
    valueReplacements: values.map(({marker, runtimeText}) => {
      return {marker, runtimeText};
    }),
  });
}

type RenderFailedToAddSingleUserSummaryOptions = {
  readonly firstUser: User | undefined;
  readonly failure: AddUsersFailure;
  readonly learnMore: ReactNode;
  readonly totalNumberOfUsers: number;
  readonly translate: Translate;
};

function renderFailedToAddSingleUserSummary(options: RenderFailedToAddSingleUserSummaryOptions): ReactNode {
  const {failure, firstUser, learnMore, totalNumberOfUsers, translate} = options;

  if (totalNumberOfUsers > 1 || isUndefined(firstUser)) {
    return null;
  }

  const runtimeUserName = getUserNameWithTranslate(firstUser, translate);
  const translationKey = singularTranslationKeyByReason[failure.reason];
  const values =
    reasonToMessageDataMap[failure.reason].translationLabel === 'OfflineBackend'
      ? [
          {
            placeholder: 'name' as const,
            marker: failedToAddNameMarker,
            runtimeText: runtimeUserName,
          },
          {
            placeholder: 'domain' as const,
            marker: failedToAddDomainMarker,
            runtimeText: firstUser.domain,
          },
        ]
      : [
          {
            placeholder: 'name' as const,
            marker: failedToAddNameMarker,
            runtimeText: runtimeUserName,
          },
        ];
  const translationContent = (
    <span css={warning}>{renderFailedToAddReactTranslation({translate, translationKey, values})}</span>
  );

  return (
    <p data-uie-name="1-user-not-added-details" data-uie-value={firstUser.id}>
      {translationContent}
      {learnMore}
    </p>
  );
}

type RenderFailedToAddPluralSummaryOptions = {
  readonly totalNumberOfUsers: number;
  readonly translate: Translate;
};

function renderFailedToAddPluralSummary(options: RenderFailedToAddPluralSummaryOptions): ReactNode {
  const {totalNumberOfUsers, translate} = options;

  if (totalNumberOfUsers <= 1) {
    return null;
  }

  const values = [
    {
      placeholder: 'total' as const,
      marker: failedToAddTotalMarker,
      runtimeText: totalNumberOfUsers.toString(),
    },
  ];

  return (
    <p css={warning}>
      {renderFailedToAddReactTranslation({
        translate,
        translationKey: 'failedToAddParticipantsPlural',
        values,
      })}
    </p>
  );
}

type RenderFailedToAddDetailsTranslationOptions = {
  readonly domain: string | undefined;
  readonly failure: AddUsersFailure;
  readonly translate: Translate;
  readonly users: readonly User[];
};

function renderFailedToAddDetailsTranslation(options: RenderFailedToAddDetailsTranslationOptions): ReactNode {
  const {domain, failure, translate, users} = options;
  const {reason} = failure;
  const {translationLabel} = reasonToMessageDataMap[reason];
  const runtimeUserName = getUserNameWithTranslate(users[0], translate);
  let translationKey: TranslationKey;
  let translationValues: readonly FailedToAddTranslationValue[];

  if (users.length === 1) {
    translationKey = singularDetailsTranslationKeyByReason[reason];

    if (translationLabel === 'OfflineBackend') {
      translationValues = [
        {
          placeholder: 'name',
          marker: failedToAddNameMarker,
          runtimeText: runtimeUserName,
        },
        {
          placeholder: 'domain',
          marker: failedToAddDomainMarker,
          runtimeText: domain as string,
        },
      ];
    } else {
      translationValues = [
        {
          placeholder: 'name',
          marker: failedToAddNameMarker,
          runtimeText: runtimeUserName,
        },
      ];
    }
  } else {
    translationKey = pluralDetailsTranslationKeyByReason[reason];
    const runtimeNames = users
      .slice(1)
      .map(user => {
        return getUserNameWithTranslate(user, translate);
      })
      .join(', ');

    if (translationLabel === 'OfflineBackend') {
      translationValues = [
        {
          placeholder: 'name',
          marker: failedToAddNameMarker,
          runtimeText: runtimeUserName,
        },
        {
          placeholder: 'names',
          marker: failedToAddNamesMarker,
          runtimeText: runtimeNames,
        },
        {
          placeholder: 'domain',
          marker: failedToAddDomainMarker,
          runtimeText: domain as string,
        },
      ];
    } else {
      translationValues = [
        {
          placeholder: 'name',
          marker: failedToAddNameMarker,
          runtimeText: runtimeUserName,
        },
        {
          placeholder: 'names',
          marker: failedToAddNamesMarker,
          runtimeText: runtimeNames,
        },
      ];
    }
  }

  return (
    <span css={warning}>
      {renderFailedToAddReactTranslation({
        translate,
        translationKey,
        values: translationValues,
      })}
    </span>
  );
}

function MessageDetails({failure, isMessageFocused, allUsers, translate}: MessageDetailsProps): ReactNode {
  const messageFocusedTabIndex = useMessageFocusedTabIndex(isMessageFocused);

  const {users: userIds, reason} = failure;

  const users = useMemo(() => {
    const users: User[] = userIds.reduce<User[]>((previous, current) => {
      const foundUser = allUsers.find(user => {
        return matchQualifiedIds(current, user.qualifiedId);
      });
      return !isUndefined(foundUser) ? [...previous, foundUser] : previous;
    }, []);
    return users;
  }, [allUsers, userIds]);

  const uniqueDomains = 'backends' in failure ? Array.from(new Set(failure.backends)) : undefined;
  const domainStr = isUndefined(uniqueDomains) ? uniqueDomains : uniqueDomains.join(', ');

  const {link} = reasonToMessageDataMap[reason];

  return (
    <p data-uie-name="multi-user-not-added-details" data-uie-value={domainStr}>
      {renderFailedToAddDetailsTranslation({
        domain: domainStr,
        failure,
        translate,
        users,
      })}
      {createLearnMoreLink({link, messageFocusedTabIndex, translate})}
    </p>
  );
}

function FailedToAddUsersMessage({
  isMessageFocused,
  message,
  userState = container.resolve(UserState),
}: FailedToAddUsersMessageProps): ReactNode {
  const {translate} = useApplicationContext();
  const messageFocusedTabIndex = useMessageFocusedTabIndex(isMessageFocused);

  const [isOpen, setIsOpen] = useState(false);
  const {timestamp} = useKoSubscribableChildren(message, ['timestamp']);

  const {users: allUsers} = useKoSubscribableChildren(userState, ['users']);
  const {failures} = message;

  const allUserIds = useMemo(() => {
    return failures.flatMap(failure => {
      return failure.users;
    });
  }, [failures]);
  const totalNumberOfUsers = allUserIds.length;

  if (allUserIds.length === 0) {
    return null;
  }

  // These will be used if we've only failed to add a single user
  const firstUser = allUsers.find(user => {
    return matchQualifiedIds(allUserIds[0], user.qualifiedId);
  });
  const {link} = reasonToMessageDataMap[failures[0].reason];

  return (
    <>
      <div className="message-header">
        <div className="message-header-icon message-header-icon--svg">
          <div className="svg-red">
            <Icon.InfoIcon />
          </div>
        </div>
        <div
          className="message-header-label"
          data-uie-name="element-message-failed-to-add-users"
          data-uie-value={totalNumberOfUsers <= 1 ? '1-user-not-added' : 'multi-users-not-added'}
        >
          {renderFailedToAddSingleUserSummary({
            failure: failures[0],
            firstUser,
            learnMore: createLearnMoreLink({link, messageFocusedTabIndex, translate}),
            totalNumberOfUsers,
            translate,
          })}
          {renderFailedToAddPluralSummary({
            totalNumberOfUsers,
            translate,
          })}
        </div>
        <p className="message-body-actions">
          <MessageTime
            timestamp={timestamp}
            data-uie-uid={message.id}
            data-uie-name="item-message-failed-to-add-users-timestamp"
          />
        </p>
      </div>
      <div className="message-details">
        {isOpen &&
          failures.map((failure, index) => {
            return (
              <MessageDetails
                allUsers={allUsers}
                isMessageFocused={isMessageFocused}
                key={index}
                failure={failure}
                translate={translate}
              />
            );
          })}

        {totalNumberOfUsers > 1 && (
          <div>
            <Button
              tabIndex={messageFocusedTabIndex}
              data-uie-name="toggle-failed-to-add-users"
              type="button"
              variant={ButtonVariant.TERTIARY}
              onClick={() => {
                return setIsOpen(state => {
                  return !state;
                });
              }}
              style={{marginTop: 4}}
            >
              {isOpen ? translate('messageFailedToSendHideDetails') : translate('messageFailedToSendShowDetails')}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

export {FailedToAddUsersMessage};
