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
import {ErrorBoundary} from 'react-error-boundary';
import {container} from 'tsyringe';

import {AccountInput} from './accountPreferences/accountInput';
import {AccountLink} from './accountPreferences/accountLink';
import {AccountSecuritySection} from './accountPreferences/accountSecuritySection';
import {AvailabilityButtons} from './accountPreferences/availabilityButtons';
import {AvatarInput} from './accountPreferences/avatarInput';
import {DataUsageSection} from './accountPreferences/dataUsageSection';
import {EmailInput} from './accountPreferences/emailInput';
import {HistoryBackupSection} from './accountPreferences/historyBackupSection';
import {LogoutSection} from './accountPreferences/logoutSection';
import {NameInput} from './accountPreferences/nameInput';
import {PrivacySection} from './accountPreferences/privacySection';
import {UsernameInput} from './accountPreferences/usernameInput';
import {PreferencesPage} from './components/preferencesPage';
import {PreferencesSection} from './components/preferencesSection';

import {Runtime} from '../../../../commons/util/runtime';
import {UserVerificationBadges} from '../../../../components/badge/components/verificationBadges/verificationBadges';
import {ErrorFallback} from '../../../../components/errorFallback/errorFallback';
import {PrimaryModal} from '../../../../components/modals/primaryModal';
import {useEnrichedFields} from '../../../../components/panel/enrichedFields';
import {Config} from '../../../../config';
import {getUserProfileUrl} from '../../../../externalRoute';
import {ClientRepository} from '../../../../repositories/client/clientRepository';
import {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {ConversationState} from '../../../../repositories/conversation/conversationState';
import {User} from '../../../../repositories/entity/user/user';
import {PropertiesRepository} from '../../../../repositories/properties/propertiesRepository';
import {TeamState} from '../../../../repositories/team/teamState';
import {AppLockRepository} from '../../../../repositories/user/appLockRepository';
import type {UserRepository} from '../../../../repositories/user/userRepository';
import {Core} from '../../../../service/coreSingleton';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {getLogger} from '../../../../util/logger';
import {AccentColorPicker} from '../../../accentColorPicker/accentColorPicker';
import {TeamCreationAccountHeader} from '../../../leftSidebar/panels/conversations/conversationTabs/teamCreation/teamCreationAccountHeader';
import {useApplicationContext} from '../../../rootProvider';
import {ContentState} from '../../../useAppState';

interface AccountPreferencesProps {
  appLockRepository: AppLockRepository;
  importFile: (file: File) => void;
  clientRepository: ClientRepository;
  conversationRepository: ConversationRepository;
  propertiesRepository: PropertiesRepository;
  switchContent: (contentState: ContentState) => void;
  /** Should the domain be displayed */
  showDomain?: boolean;
  teamState?: TeamState;
  userRepository: UserRepository;
  selfUser: User;
  isActivatedAccount?: boolean;
  conversationState?: ConversationState;
}

const logger = getLogger('AccountPreferences');

export const AccountPreferences: FunctionComponent<AccountPreferencesProps> = ({
  appLockRepository,
  importFile,
  clientRepository,
  userRepository,
  propertiesRepository,
  switchContent,
  conversationRepository,
  selfUser,
  isActivatedAccount = false,
  showDomain = false,
  teamState = container.resolve(TeamState),
  conversationState = container.resolve(ConversationState),
}: AccountPreferencesProps) => {
  const core = container.resolve(Core);
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {isTeam, teamName, isProfileLinkEnabled} = useKoSubscribableChildren(teamState, [
    'isTeam',
    'teamName',
    'isProfileLinkEnabled',
  ]);
  const {name, email, availability, username, managedBy, isTemporaryGuest} = useKoSubscribableChildren(selfUser, [
    'name',
    'email',
    'availability',
    'username',
    'managedBy',
    'isTemporaryGuest',
  ]);

  const canEditProfile = managedBy === User.CONFIG.MANAGED_BY.WIRE;
  const isDesktop = Runtime.isDesktopApp();
  const config = Config.getConfig();
  const brandName = config.BRAND_NAME;
  const isConsentCheckEnabled = config.FEATURE.CHECK_CONSENT;
  const isTeamCreationEnabled =
    Config.getConfig().FEATURE.ENABLE_TEAM_CREATION &&
    core.backendFeatures.version >= Config.getConfig().MIN_TEAM_CREATION_SUPPORTED_API_VERSION;

  const richFields = useEnrichedFields({
    user: selfUser,
    addDomain: showDomain,
    addEmail: false,
    translate,
    fireAndForgetInvoker,
  });
  const domain = selfUser.domain;

  const clickOnLeaveGuestRoom = (): void => {
    PrimaryModal.show(
      PrimaryModal.type.CONFIRM,
      {
        preventClose: true,
        primaryAction: {
          action: async (): Promise<void> => {
            try {
              await conversationRepository.leaveGuestRoom();
              fireAndForgetInvoker.fireAndForget(async () => {
                await clientRepository.logoutClient();
              });
            } catch (error: unknown) {
              logger.warn('Error while leaving room', {error});
            }
          },
          text: translate('modalAccountLeaveGuestRoomAction'),
        },
        text: {
          message: translate('modalAccountLeaveGuestRoomMessage'),
          title: translate('modalAccountLeaveGuestRoomHeadline'),
        },
      },
      undefined,
      translate,
    );
  };

  return (
    <PreferencesPage title={translate('preferencesAccount')}>
      <div className="preferences-wrapper">
        {isTeamCreationEnabled && !teamState.isInTeam(selfUser) && !isTemporaryGuest && <TeamCreationAccountHeader />}
        <div className="preferences-account-name">
          <h3 className="heading-h3 text-center" title={name}>
            {name}
          </h3>

          <UserVerificationBadges user={selfUser} groupId={conversationState.selfMLSConversation()?.groupId} />
        </div>

        <div className="preferences-account-image">
          <ErrorBoundary FallbackComponent={ErrorFallback}>
            <AvatarInput
              selfUser={selfUser}
              isActivatedAccount={isActivatedAccount}
              userRepository={userRepository}
              hideAvailabilityStatus
            />
          </ErrorBoundary>
        </div>

        {isActivatedAccount && isTeam && <AvailabilityButtons availability={availability} />}

        {isActivatedAccount && (
          <div className="preferences-accent-color-picker">
            <AccentColorPicker
              user={selfUser}
              doSetAccentColor={id => {
                return userRepository.changeAccentColor(id);
              }}
            />
          </div>
        )}
      </div>

      {isActivatedAccount ? (
        <PreferencesSection hasSeparator title={translate('preferencesAccountInfo')}>
          <div
            css={{
              display: 'flex',
              flexDirection: 'row',
              flexWrap: 'wrap',
              marginLeft: '-8px',
            }}
          >
            <NameInput canEditProfile={canEditProfile} name={name} userRepository={userRepository} />

            <UsernameInput
              canEditProfile={canEditProfile}
              userRepository={userRepository}
              username={username}
              domain={showDomain ? domain : undefined}
            />

            {isNonEmptyString(email) && !selfUser.isNoPasswordSSO && (
              <EmailInput canEditProfile={canEditProfile} email={email} userRepository={userRepository} />
            )}

            {isTeam && (
              <AccountInput
                label={translate('preferencesAccountTeam')}
                value={teamName}
                readOnly
                fieldName="status-team"
              />
            )}

            {richFields.map(({type, value}) => {
              return (
                <AccountInput
                  key={type}
                  labelUie="item-enriched-key"
                  valueUie="item-enriched-value"
                  fieldName={type.replace(' ', '-')}
                  label={type}
                  value={value}
                  readOnly
                />
              );
            })}
          </div>

          {isProfileLinkEnabled && (
            <AccountLink
              label={translate('preferencesAccountLink')}
              value={getUserProfileUrl(selfUser.id, selfUser.domain) ?? ''}
              data-uie-name="element-profile-link"
            />
          )}
        </PreferencesSection>
      ) : (
        <PreferencesSection hasSeparator>
          <button
            className="preferences-link"
            onClick={clickOnLeaveGuestRoom}
            data-uie-name="do-leave-guest-room"
            type="button"
          >
            {translate('preferencesAccountLeaveGuestRoom')}
          </button>

          <div className="preferences-leave-disclaimer">{translate('preferencesAccountLeaveGuestRoomDescription')}</div>
        </PreferencesSection>
      )}

      {isConsentCheckEnabled && (
        <DataUsageSection
          brandName={brandName}
          isActivatedAccount={isActivatedAccount}
          propertiesRepository={propertiesRepository}
        />
      )}

      <PrivacySection appLockRepository={appLockRepository} propertiesRepository={propertiesRepository} />

      {isActivatedAccount && (
        <>
          <HistoryBackupSection brandName={brandName} importFile={importFile} switchContent={switchContent} />

          <AccountSecuritySection selfUser={selfUser} userRepository={userRepository} />

          {!isDesktop && <LogoutSection clientRepository={clientRepository} />}
        </>
      )}
    </PreferencesPage>
  );
};
