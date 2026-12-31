/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {ReactNode, useEffect, useMemo, useRef, useState, type FunctionComponent} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';
import cx from 'classnames';
import {CSSTransition, SwitchTransition} from 'react-transition-group';
import {container} from 'tsyringe';

import {Collection} from './panels/collection/collection';
import {AboutPreferences} from './panels/preferences/aboutPreferences';
import {AccountPreferences} from './panels/preferences/accountPreferences';
import {AVPreferences} from './panels/preferences/avPreferences';
import {DevicesPreferences} from './panels/preferences/devicesPreferences/devicesPreference';
import {OptionPreferences} from './panels/preferences/optionPreferences';
import {TroubleshootingPreferences} from './panels/preferences/troubleshootingPreferences';

import {CellsGlobalView} from '../../components/cellsGlobalView/cellsGlobalView';
import {ConnectRequests} from '../../components/connectRequests/connectionRequests';
import {Conversation} from '../../components/conversation/conversation';
import {HistoryExport} from '../../components/historyExport/historyExport';
import {HistoryImport} from '../../components/historyImport/historyImport';
import * as Icon from '../../components/icon';
import {MeetingConversationLayout} from '../../components/meeting/meetingConversationLayout/meetingConversationLayout';
import {Meetings} from '../../components/meeting/meetings';
import {useLegalHoldModalState} from '../../components/modals/legalHoldModal/legalHoldModal.state';
import {ClientState} from '../../repositories/client/clientState';
import {ConversationState} from '../../repositories/conversation/conversationState';
import {User} from '../../repositories/entity/user/user';
import {MediaDeviceType} from '../../repositories/media/mediaDeviceType';
import {useMediaDevicesStore} from '../../repositories/media/useMediaDevicesStore';
import {TeamState} from '../../repositories/team/teamState';
import {createTroubleshooterRepository} from '../../repositories/troubleshooter/troubleshooterRepository';
import {createAvsTroubleshooterService} from '../../repositories/troubleshooter/troubleshooterService';
import {AppLockRepository} from '../../repositories/user/appLockRepository';
import {UserState} from '../../repositories/user/userState';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {useMeetingsFeatureFlag} from '../../util/useMeetingsFeatureFlag';
import {incomingCssClass, removeAnimationsClass} from '../../util/util';
import {RightSidebarParams} from '../appMain';
import {PanelState} from '../rightSidebar/rightSidebar';
import {useApplicationContext} from '../rootProvider';
import {ContentState, useAppState} from '../useAppState';

export const ANIMATED_PAGE_TRANSITION_DURATION = 500;

const Animated: FunctionComponent<{children: ReactNode}> = ({children, ...rest}: {children: ReactNode}) => {
  const nodeRef = useRef<HTMLDivElement>(null);

  return (
    <CSSTransition
      classNames="slide-in-left"
      nodeRef={nodeRef}
      timeout={{enter: ANIMATED_PAGE_TRANSITION_DURATION}}
      {...rest}
    >
      <div ref={nodeRef} style={{height: '100%'}}>
        {children}
      </div>
    </CSSTransition>
  );
};

interface MainContentProps {
  appLockRepository: AppLockRepository;
  openRightSidebar: (panelState: PanelState, params: RightSidebarParams, compareEntityId?: boolean) => void;
  isRightSidebarOpen?: boolean;
  selfUser: User;
  conversationState?: ConversationState;
  reloadApp: () => void;
}

const MainContent: FunctionComponent<MainContentProps> = ({
  appLockRepository,
  openRightSidebar,
  isRightSidebarOpen = false,
  selfUser,
  conversationState = container.resolve(ConversationState),
  reloadApp,
}: MainContentProps) => {
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const {mainViewModel, translate, clock} = useApplicationContext();

  const userState = container.resolve(UserState);
  const teamState = container.resolve(TeamState);
  const {showRequestModal} = useLegalHoldModalState();
  const {canViewMeetings} = useMeetingsFeatureFlag();

  const {isActivatedAccount} = useKoSubscribableChildren(selfUser, ['isActivatedAccount']);

  const contentState = useAppState(state => {
    return state.contentState;
  });
  const isShowingConversation = useAppState(state => {
    return state.isShowingConversation;
  });

  useEffect(() => {
    if (!isShowingConversation() && !isNullOrUndefined(conversationState.activeConversation())) {
      // Reset active conversation for all states that do not require a loaded conversation
      conversationState.activeConversation(undefined);
    }
  }, [contentState, conversationState, isShowingConversation]);

  useEffect(() => {
    // Show legal hold on mount when legal hold is enabled for team
    if (teamState.supportsLegalHold()) {
      showRequestModal(true);
    }
  }, [teamState, showRequestModal]);

  const contentViewModel = mainViewModel.content;
  const {isFederated, repositories, switchContent} = contentViewModel;
  const callingRepository = repositories.calling;
  const troubleshooterRepository = useMemo(() => {
    const service = createAvsTroubleshooterService(
      callingRepository.startConnectionTest,
      callingRepository.startScanTest,
    );
    return createTroubleshooterRepository(service, clock);
  }, [callingRepository, clock]);

  const {
    audioInputSupported,
    audioOutputSupported,
    videoInputSupported,
    videoInputDevices,
    videoInputDeviceId,
    setVideoInputDeviceId,
  } = useMediaDevicesStore(state => {
    return {
      audioInputSupported: state.audio.input.supported,
      audioOutputSupported: state.audio.output.supported,
      videoInputSupported: state.video.input.supported,
      videoInputDevices: state.video.input.devices,
      videoInputDeviceId: state.video.input.activeId,
      setVideoInputDeviceId: state.setVideoInputDeviceId,
    };
  });
  const deviceSupport = {
    [MediaDeviceType.AUDIO_INPUT]: audioInputSupported,
    [MediaDeviceType.AUDIO_OUTPUT]: audioOutputSupported,
    [MediaDeviceType.VIDEO_INPUT]: videoInputSupported,
  };
  const {activeConversation} = useKoSubscribableChildren(conversationState, ['activeConversation']);

  const statesTitle: Partial<Record<ContentState, string>> = {
    [ContentState.CONNECTION_REQUESTS]: translate('accessibility.headings.connectionRequests'),
    [ContentState.CONVERSATION]: translate('accessibility.headings.conversation'),
    [ContentState.MEETING_CONVERSATION]: translate('accessibility.headings.conversation'),
    [ContentState.HISTORY_EXPORT]: translate('accessibility.headings.historyExport'),
    [ContentState.HISTORY_IMPORT]: translate('accessibility.headings.historyImport'),
    [ContentState.COLLECTION]: translate('accessibility.headings.collection'),
    [ContentState.PREFERENCES_ABOUT]: translate('accessibility.headings.preferencesAbout'),
    [ContentState.PREFERENCES_ACCOUNT]: translate('accessibility.headings.preferencesAccount'),
    [ContentState.PREFERENCES_AV]: translate('accessibility.headings.preferencesAV'),
    [ContentState.PREFERENCES_TROUBLESHOOTING]: translate('accessibility.headings.preferencesTroubleshooting'),
    [ContentState.PREFERENCES_DEVICES]: translate('accessibility.headings.preferencesDevices'),
    [ContentState.PREFERENCES_OPTIONS]: translate('accessibility.headings.preferencesOptions'),
    [ContentState.WATERMARK]: translate('accessibility.headings.noConversation'),
  };

  const title = statesTitle[contentState];

  const onFileUpload = (file: File): void => {
    switchContent(ContentState.HISTORY_IMPORT);
    setUploadedFile(file);
  };

  const collection = isNullOrUndefined(activeConversation) ? undefined : (
    <Collection
      conversation={activeConversation}
      conversationRepository={repositories.conversation}
      assetRepository={repositories.asset}
      messageRepository={repositories.message}
      selfUser={selfUser}
    />
  );

  const conversationContent = (
    <Conversation
      teamState={teamState}
      selfUser={selfUser}
      isRightSidebarOpen={isRightSidebarOpen}
      openRightSidebar={openRightSidebar}
      reloadApp={reloadApp}
    />
  );

  return (
    <section id="center-column" className="center-column">
      <h1 className="visually-hidden">{title}</h1>

      <SwitchTransition>
        <Animated key={contentState}>
          <>
            {contentState === ContentState.COLLECTION &&
              (activeConversation?.isMeeting() === true ? (
                <MeetingConversationLayout>{collection}</MeetingConversationLayout>
              ) : (
                collection
              ))}

            {contentState === ContentState.PREFERENCES_ABOUT && (
              <div
                id="preferences-about"
                className={cx('preferences-page preferences-about', incomingCssClass)}
                ref={removeAnimationsClass}
              >
                <AboutPreferences selfUser={selfUser} />
              </div>
            )}

            {contentState === ContentState.PREFERENCES_ACCOUNT && (
              <div
                id="preferences-account"
                className={cx('preferences-page preferences-account', incomingCssClass)}
                ref={removeAnimationsClass}
              >
                <AccountPreferences
                  importFile={onFileUpload}
                  showDomain={isFederated}
                  switchContent={switchContent}
                  clientRepository={repositories.client}
                  conversationRepository={repositories.conversation}
                  propertiesRepository={repositories.properties}
                  userRepository={repositories.user}
                  selfUser={selfUser}
                  isActivatedAccount={isActivatedAccount}
                  appLockRepository={appLockRepository}
                />
              </div>
            )}

            {contentState === ContentState.PREFERENCES_AV && (
              <div
                id="preferences-av"
                className={cx('preferences-page preferences-av', incomingCssClass)}
                ref={removeAnimationsClass}
              >
                <AVPreferences
                  callingRepository={repositories.calling}
                  propertiesRepository={repositories.properties}
                  deviceSupport={deviceSupport}
                  videoInputDevices={videoInputDevices}
                  videoInputDeviceId={videoInputDeviceId}
                  setVideoInputDeviceId={setVideoInputDeviceId}
                />
              </div>
            )}

            {contentState === ContentState.PREFERENCES_TROUBLESHOOTING && (
              <div
                id="preferences-troubleshooting"
                className={cx('preferences-page', incomingCssClass)}
                ref={removeAnimationsClass}
              >
                <TroubleshootingPreferences repository={troubleshooterRepository} />
              </div>
            )}

            {contentState === ContentState.PREFERENCES_DEVICES && (
              <div
                id="preferences-devices"
                className={cx('preferences-page preferences-devices', incomingCssClass)}
                ref={removeAnimationsClass}
              >
                <DevicesPreferences
                  clientState={container.resolve(ClientState)}
                  conversationState={conversationState}
                  cryptographyRepository={repositories.cryptography}
                  removeDevice={contentViewModel.mainViewModel.actions.deleteClient}
                  resetSession={(userId, device, conversation) => {
                    return repositories.message.resetSession(userId, device.id, conversation);
                  }}
                  selfUser={selfUser}
                  verifyDevice={(userId, device, verified) => {
                    return repositories.client.verifyClient(userId, device, verified);
                  }}
                />
              </div>
            )}

            {contentState === ContentState.PREFERENCES_OPTIONS && (
              <div
                id="preferences-options"
                className={cx('preferences-page preferences-options', incomingCssClass)}
                ref={removeAnimationsClass}
              >
                <OptionPreferences selfUser={selfUser} propertiesRepository={repositories.properties} />
              </div>
            )}

            {contentState === ContentState.WATERMARK && (
              <div className="watermark">
                <span className="absolute-center" aria-hidden="true" data-uie-name="no-conversation">
                  <Icon.WatermarkIcon />
                </span>
              </div>
            )}

            {contentState === ContentState.CONNECTION_REQUESTS && (
              <ConnectRequests teamState={teamState} userState={userState} />
            )}

            {contentState === ContentState.CONVERSATION && conversationContent}

            {contentState === ContentState.HISTORY_EXPORT && (
              <HistoryExport user={selfUser} switchContent={switchContent} />
            )}

            {contentState === ContentState.HISTORY_IMPORT &&
              (isNullOrUndefined(uploadedFile) ? (
                uploadedFile
              ) : (
                <HistoryImport
                  user={selfUser}
                  file={uploadedFile}
                  backupRepository={repositories.backup}
                  switchContent={switchContent}
                />
              ))}

            {contentState === ContentState.CELLS && (
              <CellsGlobalView
                cellsRepository={repositories.cells}
                userRepository={repositories.user}
                conversationRepository={repositories.conversation}
              />
            )}

            {contentState === ContentState.MEETINGS && canViewMeetings && <Meetings />}

            {contentState === ContentState.MEETING_CONVERSATION && canViewMeetings && (
              <MeetingConversationLayout contentShowsCallsOnSmallScreens>
                {conversationContent}
              </MeetingConversationLayout>
            )}
          </>
        </Animated>
      </SwitchTransition>
      <div className="center-column__overlay" />
    </section>
  );
};

export {MainContent};
