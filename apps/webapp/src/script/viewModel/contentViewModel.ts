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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isEmptyArray, isError, isNonEmptyArray, isNull, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import ko from 'knockout';
import {container} from 'tsyringe';

import type {MainViewModel, ViewModelRepositories} from './mainViewModel';

import {ConnectionStatus} from '../apiClient/connection/connectionStatus';
import {QualifiedId} from '../apiClient/user/qualifiedId';
import {PrimaryModal} from '../components/modals/primaryModal';
import {Config} from '../config';
import {ConversationError} from '../error/conversationError';
import type {Logger} from '../logger/logger';
import {
  getConversationListTab,
  isConversationListTab,
  useSidebarStore,
} from '../page/leftSidebar/panels/conversations/useSidebarStore';
import {PanelState} from '../page/rightSidebar/rightSidebar';
import {useAppMainState, ViewType} from '../page/state';
import {ContentState, useAppState} from '../page/useAppState';
import type {ConversationRepository} from '../repositories/conversation/conversationRepository';
import {isMLSCapableConversation} from '../repositories/conversation/conversationSelectors';
import {ConversationState} from '../repositories/conversation/conversationState';
import {MessageRepository} from '../repositories/conversation/messageRepository';
import {Conversation, isConversationEntity} from '../repositories/entity/conversation';
import type {Message} from '../repositories/entity/message/message';
import type {UserRepository} from '../repositories/user/userRepository';
import {UserState} from '../repositories/user/userState';
import {generateConversationUrl, generateMeetingConversationUrl} from '../router/routeGenerator';
import {navigate, setHistoryParam} from '../router/router';
import type {Translate} from '../util/localizerUtil/translationTypes';
import {getLogger} from '../util/logger';
import {WebAppEvents} from '../webAppEvents';

interface ShowConversationOptions {
  exposeMessage?: Message;
  openFirstSelfMention?: boolean;
  openNotificationSettings?: boolean;
  filePath?: string;
}

interface ShowConversationOverload {
  (conversation: Conversation | undefined, options?: ShowConversationOptions): Promise<void>;
  (conversationId: QualifiedId, options?: ShowConversationOptions): Promise<void>;
}

export class ContentViewModel {
  private readonly userState: UserState;
  private readonly conversationState: ConversationState;

  conversationRepository: ConversationRepository;
  messageRepository: MessageRepository;
  sidebarId: string;
  logger: Logger;
  mainViewModel: MainViewModel;
  previousConversation?: Conversation;
  userRepository: UserRepository;

  get isFederated(): boolean {
    return this.mainViewModel.isFederated;
  }

  private navigationCount = 0;

  constructor(
    mainViewModel: MainViewModel,
    public repositories: ViewModelRepositories,
    private readonly translate: Translate,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
  ) {
    this.userState = container.resolve(UserState);
    this.conversationState = container.resolve(ConversationState);

    this.sidebarId = 'left-column';
    this.mainViewModel = mainViewModel;
    this.conversationRepository = repositories.conversation;
    this.userRepository = repositories.user;
    this.messageRepository = repositories.message;
    this.logger = getLogger('ContentViewModel');

    const showMostRecentConversation = (): void => {
      const mostRecentConversation = this.conversationState.getMostRecentConversation();
      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.showConversation(mostRecentConversation);
      });
    };

    this.userState.connectRequests.subscribe(requests => {
      const {contentState} = useAppState.getState();
      const {currentTab} = useSidebarStore.getState();

      const isStateRequests = contentState === ContentState.CONNECTION_REQUESTS;
      const isOnConversationListTab = isConversationListTab(currentTab);
      if (isStateRequests && isOnConversationListTab && isEmptyArray(requests)) {
        showMostRecentConversation();
      }
    });

    ko.computed(() => {
      if (
        this.conversationState.activeConversation()?.connection()?.status() ===
        ConnectionStatus.MISSING_LEGAL_HOLD_CONSENT
      ) {
        showMostRecentConversation();
      }
    });

    this._initSubscriptions();
  }

  private _initSubscriptions(): void {
    amplify.subscribe(WebAppEvents.CONTENT.SWITCH, this.switchContent);
    amplify.subscribe(WebAppEvents.CONVERSATION.SHOW, this.showConversation);
  }

  private _shiftContent(hideSidebar: boolean = false): void {
    useAppMainState.getState().leftSidebar.hide(hideSidebar);
  }

  private changeConversation(conversationEntity: Conversation, messageEntity?: Message): void {
    conversationEntity.initialMessage(messageEntity);
    this.conversationState.activeConversation(conversationEntity);
  }

  private readonly getConversationEntity = async (
    conversation: Conversation | QualifiedId,
  ): Promise<Conversation | null> => {
    const conversationEntity = isConversationEntity(conversation)
      ? conversation
      : await this.conversationRepository.getConversationById(conversation);

    if (!conversationEntity.is1to1()) {
      return conversationEntity;
    }

    return this.conversationRepository.init1to1Conversation(conversationEntity, true);
  };

  private closeRightSidebar(): void {
    const {rightSidebar} = useAppMainState.getState();
    rightSidebar.close();
  }

  private handleMissingConversation(): void {
    this.closeRightSidebar();
    setHistoryParam('/');
    return this.switchContent(ContentState.CONNECTION_REQUESTS);
  }

  private isConversationOpen(isActiveConversation: boolean): boolean {
    const {contentState} = useAppState.getState();
    const isConversationState = contentState === ContentState.CONVERSATION;
    return isActiveConversation && isConversationState;
  }

  private switchToNotificationSettingsIfApplicable(
    openNotificationSettings: boolean,
    conversationEntity: Conversation,
  ): void {
    if (openNotificationSettings) {
      const {rightSidebar} = useAppMainState.getState();
      rightSidebar.goTo(PanelState.NOTIFICATIONS, {entity: conversationEntity});
    }
  }

  private handleConversationState(
    isOpenedConversation: boolean,
    openNotificationSettings: boolean,
    conversationEntity: Conversation,
  ): void {
    const {setContentState} = useAppState.getState();
    if (isOpenedConversation) {
      this.switchToNotificationSettingsIfApplicable(openNotificationSettings, conversationEntity);
      return;
    }
    setContentState(ContentState.CONVERSATION);

    this.mainViewModel.list.openConversations(conversationEntity.archivedState());
  }

  private showAndNavigate(
    conversationEntity: Conversation,
    openNotificationSettings: boolean,
    filePath?: string,
  ): void {
    const {rightSidebar} = useAppMainState.getState();
    this.showContent(ContentState.CONVERSATION);
    this.previousConversation = this.conversationState.activeConversation();
    setHistoryParam(
      generateConversationUrl({id: conversationEntity?.id ?? '', domain: conversationEntity?.domain ?? '', filePath}),
    );

    if (openNotificationSettings) {
      rightSidebar.goTo(PanelState.NOTIFICATIONS, {entity: this.conversationState.activeConversation() ?? null});
    }
  }

  private showConversationNotFoundErrorModal(): void {
    PrimaryModal.show(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        text: {
          message: this.translate('conversationNotFoundMessage'),
          title: this.translate('conversationNotFoundTitle', {brandName: Config.getConfig().BRAND_NAME}),
        },
      },
      undefined,
      this.translate,
    );
  }

  private isConversationNotFoundError(error: unknown): boolean {
    return isError(error) && 'type' in error && error.type === ConversationError.TYPE.CONVERSATION_NOT_FOUND;
  }

  private async retryFetchConversationWithBackoff(
    conversationId: QualifiedId,
    maxRetries: number = 3,
    initialDelayMs: number = 100,
  ): Promise<boolean> {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        await new Promise(resolve => {
          return setTimeout(resolve, initialDelayMs * (attempt + 1));
        });
        await this.conversationRepository.fetchBackendConversationEntityById(conversationId);
        return true;
      } catch (error: unknown) {
        this.logger.warn(`Retry attempt ${attempt + 1}/${maxRetries} failed for conversation fetch`, {error});
      }
    }
    return false;
  }

  /**
   * Opens the specified conversation.
   *
   * @note If the conversation_et is not defined, it will open the incoming connection requests instead
   *
   * @param conversation Conversation entity or conversation ID
   * @param options State to open conversation in
   */
  readonly showConversation: ShowConversationOverload = async (
    conversation: Conversation | QualifiedId | undefined,
    options?: ShowConversationOptions,
  ) => {
    const {
      exposeMessage: exposeMessageEntity,
      openFirstSelfMention = false,
      openNotificationSettings = false,
      filePath,
    } = options ?? {};

    this.navigationCount += 1;

    if (isUndefined(conversation)) {
      return this.handleMissingConversation();
    }

    try {
      const conversationEntity = await this.getConversationEntity(conversation);

      if (isNull(conversationEntity)) {
        this.closeRightSidebar();
        throw new ConversationError(
          ConversationError.TYPE.CONVERSATION_NOT_FOUND,
          ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
        );
      }

      if (conversationEntity.isMeeting()) {
        this.openMeetingConversation(conversationEntity, exposeMessageEntity);
        return;
      }

      const isActiveConversation = this.conversationState.isActiveConversation(conversationEntity);

      if (!isActiveConversation) {
        this.closeRightSidebar();
      }

      const isOpenedConversation = this.isConversationOpen(isActiveConversation);
      this.handleConversationState(isOpenedConversation, openNotificationSettings, conversationEntity);
      if (!isActiveConversation) {
        this.conversationState.activeConversation(conversationEntity);
      }

      this.fireAndForgetInvoker.fireAndForget(async () => {
        await this.conversationRepository.refreshMLSConversationVerificationState(conversationEntity);
      });
      const messageEntity = openFirstSelfMention ? conversationEntity.getFirstUnreadSelfMention() : exposeMessageEntity;
      this.changeConversation(conversationEntity, messageEntity);
      this.showAndNavigate(conversationEntity, openNotificationSettings, filePath);
    } catch (error: unknown) {
      if (this.isConversationNotFoundError(error)) {
        const qualifiedId = isConversationEntity(conversation) ? conversation.qualifiedId : conversation;

        // Retry fetching the conversation to handle race conditions
        const fetchSucceeded = await this.retryFetchConversationWithBackoff({
          id: qualifiedId.id,
          domain: qualifiedId.domain,
        });

        if (fetchSucceeded) {
          // Conversation was found after retry, attempt to show it again
          return this.showConversation(conversation, options);
        }

        // All retries failed, show the error modal
        return this.showConversationNotFoundErrorModal();
      }

      throw error;
    } finally {
      const {currentTab, setCurrentTab} = useSidebarStore.getState();

      if (isConversationListTab(currentTab)) {
        setCurrentTab(getConversationListTab(currentTab));
      }
    }
  };

  /**
   * Opens the conversation of a meeting without leaving the meetings section.
   *
   * @param conversation Conversation entity or conversation ID
   */
  readonly showMeetingConversation = async (conversation: Conversation | QualifiedId): Promise<void> => {
    this.navigationCount += 1;
    const navigation = this.navigationCount;
    const conversationEntity = await this.findMeetingConversation(conversation);

    if (navigation !== this.navigationCount) {
      return;
    }

    if (conversationEntity === undefined) {
      setHistoryParam('/meetings');
      this.mainViewModel.list.openMeetingsList();
      this.showConversationNotFoundErrorModal();
      return;
    }

    this.openMeetingConversation(conversationEntity);
  };

  private async findMeetingConversation(conversation: Conversation | QualifiedId): Promise<Conversation | undefined> {
    try {
      const conversationEntity = await this.getConversationEntity(conversation);
      return conversationEntity?.isMeeting() === true ? conversationEntity : undefined;
    } catch (error: unknown) {
      if (this.isConversationNotFoundError(error)) {
        return undefined;
      }
      throw error;
    }
  }

  private openMeetingConversation(conversationEntity: Conversation, messageEntity?: Message): void {
    const isActiveConversation = this.conversationState.isActiveConversation(conversationEntity);
    const isAlreadyOpen =
      isActiveConversation && useAppState.getState().contentState === ContentState.MEETING_CONVERSATION;

    useAppMainState.getState().responsiveView.setCurrentView(ViewType.MOBILE_CENTRAL_COLUMN);
    if (isAlreadyOpen && messageEntity === undefined) {
      return;
    }

    if (!isActiveConversation) {
      this.closeRightSidebar();
      this.prepareMeetingConversation(conversationEntity);
    }

    this.mainViewModel.list.openMeetingsSidebar();
    this.showContent(ContentState.MEETING_CONVERSATION);
    this.changeConversation(conversationEntity, messageEntity);
    setHistoryParam(generateMeetingConversationUrl(conversationEntity.qualifiedId));
  }

  private prepareMeetingConversation(conversationEntity: Conversation): void {
    this.fireAndForgetInvoker.fireAndForget(async () => {
      if (isMLSCapableConversation(conversationEntity) && !conversationEntity.isSelfUserRemoved()) {
        const result = await this.conversationRepository.safeEnsureConversationExists({
          conversationId: conversationEntity.qualifiedId,
          groupId: conversationEntity.groupId,
        });
        if (result.isErr) {
          this.logger.warn('Failed to establish the MLS group of a meeting conversation', {error: result.error});
        }
      }
      await this.conversationRepository.refreshMLSConversationVerificationState(conversationEntity);
    });
  }

  readonly switchContent = (newContentState: ContentState): void => {
    const {contentState} = useAppState.getState();
    const isStateChange = newContentState !== contentState;

    if (isStateChange) {
      this.navigationCount += 1;
      this.showContent(this.checkContentAvailability(newContentState));
    }
  };

  readonly loadPreviousContent = (): void => {
    const {contentState, previousContentState} = useAppState.getState();
    const isStateChange = previousContentState !== contentState;

    if (isStateChange) {
      const isStateRequests = previousContentState === ContentState.CONNECTION_REQUESTS;
      if (isStateRequests) {
        this.switchContent(ContentState.CONNECTION_REQUESTS);
      }

      if (this.conversationState.isVisible(this.previousConversation)) {
        navigate(generateConversationUrl(this.previousConversation));
        return;
      }

      setHistoryParam('/');
      return this.switchContent(ContentState.WATERMARK);
    }
  };

  private readonly checkContentAvailability = (newState: ContentState): ContentState => {
    const isStateRequests = newState === ContentState.CONNECTION_REQUESTS;
    if (isStateRequests) {
      const hasConnectRequests = isNonEmptyArray(this.userState.connectRequests());
      if (!hasConnectRequests) {
        return ContentState.WATERMARK;
      }
    }
    return newState;
  };

  private readonly showContent = (newContentState: ContentState): void => {
    const {setContentState} = useAppState.getState();
    setContentState(newContentState);

    return this._shiftContent(
      newContentState === ContentState.HISTORY_EXPORT || newContentState === ContentState.HISTORY_IMPORT,
    );
  };
}
