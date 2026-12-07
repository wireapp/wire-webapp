/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import type {FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {container} from 'tsyringe';

import {Runtime} from '../../../../../commons/util/runtime';
import {PrimaryModal} from '../../../../../components/modals/primaryModal';
import {externalUrl, getManageTeamUrl} from '../../../../../externalRoute';
import {User} from '../../../../../repositories/entity/user/user';
import {TeamState} from '../../../../../repositories/team/teamState';
import {AppLockState} from '../../../../../repositories/user/appLockState';
import {FEATURES, hasAccessToFeature} from '../../../../../repositories/user/userPermission';
import {UserRepository} from '../../../../../repositories/user/userRepository';
import {Link, LinkVariant} from '../../../../../uiKit/typography/link/link';
import {TabIndex} from '../../../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../../../util/componentUtil';
import {WebAppEvents} from '../../../../../webAppEvents';
import {useApplicationContext} from '../../../../rootProvider';
import {PreferencesSection} from '../components/preferencesSection';

interface AccountSecuritySectionProps {
  appLockState?: AppLockState;
  selfUser: User;
  teamState?: TeamState;
  userRepository: UserRepository;
}

const AccountSecuritySection: FunctionComponent<AccountSecuritySectionProps> = ({
  selfUser,
  userRepository,
  appLockState = container.resolve(AppLockState),
  teamState = container.resolve(TeamState),
}: AccountSecuritySectionProps) => {
  const {translate} = useApplicationContext();
  const createTeamUrl = externalUrl.createTeam;
  const manageTeamUrl = getManageTeamUrl('client_settings');
  const {teamRole} = useKoSubscribableChildren(selfUser, ['teamRole']);
  const {isAppLockActivated} = useKoSubscribableChildren(appLockState, ['isAppLockActivated']);
  const {isTeam} = useKoSubscribableChildren(teamState, ['isTeam']);
  const isMacOsWrapper = Runtime.isDesktopApp() && Runtime.isMacOS();

  const onClickDeleteAccount = (): void => {
    return PrimaryModal.show(
      PrimaryModal.type.CONFIRM,
      {
        primaryAction: {
          action: () => {
            return userRepository.deleteMe();
          },
          text: translate('modalAccountDeletionAction'),
        },
        text: {
          message: translate('modalAccountDeletionMessage'),
          title: translate('modalAccountDeletionHeadline'),
        },
      },
      undefined,
      translate,
    );
  };

  return (
    <PreferencesSection hasSeparator className="preferences-section-account-security">
      {isNonEmptyString(manageTeamUrl) && hasAccessToFeature(FEATURES.MANAGE_TEAM, teamRole) && (
        <Link
          tabIndex={TabIndex.FOCUSABLE}
          variant={LinkVariant.PRIMARY}
          href={manageTeamUrl}
          targetBlank
          data-uie-name="do-manage-team"
          type="button"
        >
          {translate('preferencesAccountManageTeam')}
        </Link>
      )}

      {isNonEmptyString(createTeamUrl) && !isMacOsWrapper && (
        <Link variant={LinkVariant.PRIMARY} targetBlank href={createTeamUrl} data-uie-name="do-create-team">
          {translate('preferencesAccountCreateTeam')}
        </Link>
      )}
      {isAppLockActivated && (
        <Link
          tabIndex={TabIndex.FOCUSABLE}
          variant={LinkVariant.PRIMARY}
          onClick={() => {
            return amplify.publish(WebAppEvents.PREFERENCES.CHANGE_APP_LOCK_PASSPHRASE);
          }}
          data-uie-name="do-reset-app-lock"
          type="button"
        >
          {translate('preferencesAccountResetAppLockPassphrase')}
        </Link>
      )}
      {!selfUser?.isNoPasswordSSO && (
        <Link
          tabIndex={TabIndex.FOCUSABLE}
          variant={LinkVariant.PRIMARY}
          href={externalUrl.passwordReset}
          targetBlank
          title={translate('tooltipPreferencesPassword')}
          data-uie-name="do-reset-password"
          type="button"
        >
          {translate('preferencesAccountResetPassword')}
        </Link>
      )}

      {!isTeam && (
        <Link
          tabIndex={TabIndex.FOCUSABLE}
          variant={LinkVariant.PRIMARY}
          onClick={onClickDeleteAccount}
          data-uie-name="go-delete-account"
          type="button"
        >
          {translate('preferencesAccountDelete')}
        </Link>
      )}
    </PreferencesSection>
  );
};

export {AccountSecuritySection};
