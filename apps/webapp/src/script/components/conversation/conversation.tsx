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

import {UIEvent, useCallback, useEffect, useMemo, useState, type ReactElement} from 'react';

import {isNonEmptyString, isNullOrUndefined, isNumber, isUndefined} from '@sindresorhus/is';
import {Maybe} from 'true-myth';
import {arrayIncludes} from 'ts-extras';
import {container} from 'tsyringe';

import {
  searchResultsHeadingStyles,
  searchResultsOverlayStyles,
  tabsHiddenStyles,
  tabsWrapperStyles,
} from './conversation.styles';
import {
  CellsDriveAccessProvider,
  getSelfUserDriveRole,
} from './conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {getCellsFilesPath} from './conversationCells/common/getCellsFilesPath/getCellsFilesPath';
import {getCurrentFolderName} from './conversationCells/common/getCurrentFolderName/getCurrentFolderName';
import {ConversationCells} from './conversationCells/conversationCells';
import {SharedDriveUploadProvider} from './conversationCells/sharedDriveUploadContext';
import {
  createDraftSharedDriveUploadStrategy,
  createSharedDriveUploadController,
} from './conversationCells/sharedDriveUploadController';
import {SharedDriveUploadStatusScope} from './conversationCells/sharedDriveUploadStatusContext';
import {SharedDriveUploadStatusPopupHost} from './conversationCells/sharedDriveUploadStatusPopupHost';
import {ConversationDriveOffboardingBanner} from './conversationDriveOffboardingBanner/conversationDriveOffboardingBanner';
import {ConversationFileDropzone} from './conversationFileDropzone/conversationFileDropzone';
import {isConversationFileUploadAllowed} from './conversationFileDropzone/isConversationFileUploadAllowed/isConversationFileUploadAllowed';
import {ConversationMessagesWrapper} from './conversationMessagesWrapper/conversationMessagesWrapper';
import {ConversationTabPanel} from './conversationTabPanel/conversationTabPanel';
import {ConversationTabs} from './conversationTabs/conversationTabs';
import {ConversationViewerPermissionBanner} from './conversationViewerPermissionBanner/conversationViewerPermissionBanner';
import {getConversationDriveRestriction} from './getConversationDriveRestriction';
import {useReadReceiptSender} from './hooks/useReadReceipt';
import {ReadOnlyConversationMessage} from './readOnlyConversationMessage/readOnlyConversationMessage';
import {useFilesUploadDropzone} from './useFilesUploadDropzone/useFilesUploadDropzone';
import {withAutoReadGuard} from './utils/autoReadGuard';
import {checkFileSharingPermission} from './utils/checkFileSharingPermission';
import {parseAccountDeepLink} from './utils/parseAccountDeepLink';

import {CONVERSATION_CELLS_STATE} from '../../apiClient/conversation/conversation';
import {Config} from '../../config';
import {UserError} from '../../error/userError';
import {
  driveBulkActionProgressFeatureToggleName,
  pendingOfflineMessagesFeatureToggleName,
} from '../../featureToggles/startupFeatureToggleNames';
import {isMouseRightClickEvent, isAuxRightClickEvent} from '../../guards/mouse';
import {isServiceEntity} from '../../guards/service';
import {MotionDuration} from '../../motion/motionDuration';
import {RightSidebarParams} from '../../page/appMain';
import {PanelState} from '../../page/rightSidebar/rightSidebar';
import {useApplicationContext, useMainViewModel} from '../../page/rootProvider';
import {CallState} from '../../repositories/calling/callState';
import {createCellsRepositoryGateway} from '../../repositories/cells/cellsRepositoryGateway';
import {createCellsUploadManager} from '../../repositories/cells/upload/manager';
import {ConversationState} from '../../repositories/conversation/conversationState';
import {Conversation as ConversationEntity} from '../../repositories/entity/conversation';
import {ContentMessage} from '../../repositories/entity/message/contentMessage';
import {DecryptErrorMessage} from '../../repositories/entity/message/decryptErrorMessage';
import {MemberMessage} from '../../repositories/entity/message/memberMessage';
import {Message} from '../../repositories/entity/message/message';
import {User} from '../../repositories/entity/user/user';
import {ServiceEntity} from '../../repositories/integration/serviceEntity';
import {TeamState} from '../../repositories/team/teamState';
import {useMatchMedia} from '../../uiKit/layout/matchMedia/matchMedia';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {isLastReceivedMessage} from '../../util/conversationMessages';
import {allowsAllFiles, getFileExtensionOrName, hasAllowedExtension} from '../../util/fileTypeUtil';
import {isHittingUploadLimit} from '../../util/isHittingUploadLimit';
import {getLogger} from '../../util/logger';
import {safeMailOpen, safeWindowOpen} from '../../util/sanitizationUtil';
import {formatBytes} from '../../util/util';
import {createUuid} from '../../util/uuid';
import {useNoInternetState} from '../../viewModel/warningsContainer/noInternetState';
import {WebAppEvents} from '../../webAppEvents';
import {CallingCell} from '../calling/callingCell/callingCell';
import {Giphy} from '../giphy/giphy';
import {InputBar} from '../inputBar/inputBar';
import type {
  ElementType,
  MessageDetails,
} from '../messagesList/message/contentMessage/asset/textMessageRenderer/textMessageRenderer';
import {MessageListWrapper} from '../messagesList/messageListWrapper';
import {OfflineNotice} from '../messagesList/offlineNotice';
import {showDetailViewModal} from '../modals/detailViewModal';
import {PrimaryModal} from '../modals/primaryModal';
import {showUserModal} from '../modals/userModal/userModal.state';
import {showWarningModal} from '../modals/utils/showWarningModal';
import {TitleBar} from '../titleBar/titleBar';

interface ConversationProps {
  readonly teamState: TeamState;
  selfUser: User;
  openRightSidebar: (panelState: PanelState, params: RightSidebarParams, compareEntityId?: boolean) => void;
  isRightSidebarOpen?: boolean;
  reloadApp: () => void;
}

interface ConversationContentProps extends ConversationProps {
  readonly activeConversation: ConversationEntity;
  readonly components?: {
    readonly ConversationCells?: typeof ConversationCells;
    readonly MessageListWrapper?: typeof MessageListWrapper;
    readonly TitleBar?: typeof TitleBar;
  };
}

const CONFIG = Config.getConfig();

export function Conversation(props: ConversationProps): ReactElement | null {
  const conversationState = container.resolve(ConversationState);
  const {activeConversation} = useKoSubscribableChildren(conversationState, ['activeConversation']);

  if (isUndefined(activeConversation)) {
    return null;
  }

  return <ConversationContent {...props} activeConversation={activeConversation} />;
}

export function ConversationContent({
  teamState,
  selfUser,
  openRightSidebar,
  isRightSidebarOpen = false,
  reloadApp,
  activeConversation,
  components = {},
}: ConversationContentProps): ReactElement {
  const ConversationCellsComponent = components.ConversationCells ?? ConversationCells;
  const MessageListWrapperComponent = components.MessageListWrapper ?? MessageListWrapper;
  const TitleBarComponent = components.TitleBar ?? TitleBar;
  const messageListLogger = getLogger('ConversationList');

  const isVirtualizedMessagesListEnabled = CONFIG.FEATURE.ENABLE_VIRTUALIZED_MESSAGES_LIST;

  const mainViewModel = useMainViewModel();
  const {fireAndForgetInvoker, isFeatureToggleEnabled, translate, clock} = useApplicationContext();
  const hasNoInternet = useNoInternetState(state => {
    return state.hasNoInternet;
  });
  const isOffline = isFeatureToggleEnabled(pendingOfflineMessagesFeatureToggleName) && hasNoInternet;
  const offlineNotice = isOffline ? <OfflineNotice label={translate('outboxOfflineNotice')} /> : null;
  const {content: contentViewModel} = mainViewModel;
  const {conversationRepository, repositories} = contentViewModel;
  const sharedDriveUploadController = useMemo(() => {
    type CreateSourceResult = {blob: File; name: string; contentType: string; size: number};
    const createSource = (file: File): CreateSourceResult => {
      return {blob: file, name: file.name, contentType: file.type, size: file.size};
    };
    const uploadManager = createCellsUploadManager({
      gateway: createCellsRepositoryGateway(repositories.cells),
      createResourceUuid: createUuid,
      createVersionUuid: createUuid,
      createAttemptId: createUuid,
      createAbortController: () => {
        return new AbortController();
      },
    });

    return createSharedDriveUploadController({
      createUploadId: createUuid,
      createSource,
      fireAndForgetInvoker,
      uploadStrategy: createDraftSharedDriveUploadStrategy({manager: uploadManager}),
    });
  }, [fireAndForgetInvoker, repositories.cells]);
  const [isConversationLoaded, setIsConversationLoaded] = useState<boolean>(false);
  const [inputValue, setInputValue] = useState<string>('');
  const [isGiphyModalOpen, setIsGiphyModalOpen] = useState<boolean>(false);
  const [isSharedDriveSearchViewOpen, setIsSharedDriveSearchViewOpen] = useState<boolean>(false);

  const callState = container.resolve(CallState);
  const {classifiedDomains, isCellsEnabled: isCellsEnabledForTeam} = useKoSubscribableChildren(teamState, [
    'classifiedDomains',
    'isFileSharingSendingEnabled',
    'isCellsEnabled',
  ]);

  const {cellsState, is1to1, isRequest, isReadOnlyConversation, isSelfUserRemoved} = useKoSubscribableChildren(
    activeConversation,
    [
      'cellsState',
      'is1to1',
      'isRequest',
      'readOnlyState',
      'participating_user_ets',
      'connection',
      'isReadOnlyConversation',
      'isSelfUserRemoved',
      'selfUser',
    ],
  );

  const inTeam = teamState.isInTeam(selfUser);

  const {activeCalls} = useKoSubscribableChildren(callState, ['activeCalls']);

  const [isMsgElementsFocusable, setMsgElementsFocusable] = useState(true);

  // To be changed when design chooses a breakpoint, the conditional can be integrated to the ui-kit directly
  const smBreakpoint = useMatchMedia('max-width: 640px');

  const [activeTabIndex, setActiveTabIndex] = useState(0);

  const {addReadReceiptToBatch, cancelPendingReadReceiptsForConversation} = useReadReceiptSender({
    messageSender: repositories.message,
    clock,
  });

  useEffect(() => {
    if (!isVirtualizedMessagesListEnabled) {
      // When the component is mounted we want to make sure its conversation entity's last message is marked as visible
      // not to display the jump to last message button initially
      activeConversation?.isLastMessageVisible(true);
    }
  }, [activeConversation, isVirtualizedMessagesListEnabled]);

  const uploadImages = useCallback(
    (images: File[]) => {
      if (isNullOrUndefined(activeConversation) || isHittingUploadLimit(images, repositories.asset, translate)) {
        return;
      }

      for (const image of Array.from(images)) {
        const isImageTooLarge = image.size > CONFIG.MAXIMUM_IMAGE_FILE_SIZE;

        if (isImageTooLarge) {
          const isGif = image.type === 'image/gif';
          const bytesMultiplier = 1024;
          const maxSize = CONFIG.MAXIMUM_IMAGE_FILE_SIZE / bytesMultiplier / bytesMultiplier;

          return showWarningModal(
            translate(isGif ? 'modalGifTooLargeHeadline' : 'modalPictureTooLargeHeadline'),
            translate(isGif ? 'modalGifTooLargeMessage' : 'modalPictureTooLargeMessage', {number: maxSize}),
            translate,
          );
        }
      }

      repositories.message.uploadImages(activeConversation, images);
    },
    [activeConversation, repositories.asset, repositories.message, translate],
  );

  const uploadFiles = useCallback(
    (files: File[]) => {
      if (isNullOrUndefined(activeConversation)) {
        return;
      }

      const fileArray = Array.from(files);

      if (!allowsAllFiles()) {
        for (const file of fileArray) {
          if (!hasAllowedExtension(file.name)) {
            fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
              await conversationRepository.injectFileTypeRestrictedMessage(
                activeConversation,
                selfUser,
                false,
                getFileExtensionOrName(file.name),
              );
            });

            return;
          }
        }
      }

      const uploadLimit = inTeam ? CONFIG.MAXIMUM_ASSET_FILE_SIZE_TEAM : CONFIG.MAXIMUM_ASSET_FILE_SIZE_PERSONAL;

      if (!isHittingUploadLimit(files, repositories.asset, translate)) {
        for (const file of fileArray) {
          const isFileTooLarge = file.size > uploadLimit;

          if (isFileTooLarge) {
            const fileSize = formatBytes(uploadLimit);
            showWarningModal(
              translate('modalAssetTooLargeHeadline'),
              translate('modalAssetTooLargeMessage', {number: fileSize}),
              translate,
            );

            return;
          }
        }

        repositories.message.uploadFiles(activeConversation, files);
      }
    },
    [
      activeConversation,
      conversationRepository,
      fireAndForgetInvoker,
      inTeam,
      repositories.asset,
      repositories.message,
      selfUser,
      translate,
    ],
  );

  const uploadDroppedFiles = useCallback(
    (droppedFiles: File[]) => {
      const images: File[] = [];
      const files: File[] = [];

      if (!isHittingUploadLimit(droppedFiles, repositories.asset, translate)) {
        Array.from(droppedFiles).forEach(file => {
          const isSupportedImage = arrayIncludes(CONFIG.ALLOWED_IMAGE_TYPES, file.type);

          if (isSupportedImage) {
            images.push(file);
          } else {
            files.push(file);
          }
        });

        uploadImages(images);
        uploadFiles(files);
      }
    },
    [repositories.asset, translate, uploadFiles, uploadImages],
  );

  const openGiphy = (text: string): void => {
    setInputValue(text);
    setIsGiphyModalOpen(true);
  };

  const closeGiphy = (): void => {
    return setIsGiphyModalOpen(false);
  };

  const clickOnInvitePeople = (conversation: ConversationEntity): void => {
    openRightSidebar(PanelState.GUEST_OPTIONS, {entity: conversation});
  };

  const clickOnCancelRequest = (messageEntity: MemberMessage): void => {
    if (!isNullOrUndefined(activeConversation)) {
      const nextConversationEntity = conversationRepository.getNextConversation(activeConversation);
      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
        await mainViewModel.actions.cancelConnectionRequest(messageEntity.otherUser(), true, nextConversationEntity);
      });
    }
  };

  const showUserDetails = async (userEntity: User | ServiceEntity): Promise<void> => {
    const isSingleModeConversation = is1to1 || isRequest;

    const isUserEntity = !isServiceEntity(userEntity);

    if (
      !isNullOrUndefined(activeConversation) &&
      isUserEntity &&
      (userEntity.isDeleted || (isSingleModeConversation && !userEntity.isMe))
    ) {
      openRightSidebar(PanelState.CONVERSATION_DETAILS, {entity: activeConversation});

      return;
    }

    const panelId = userEntity.isService ? PanelState.GROUP_PARTICIPANT_SERVICE : PanelState.GROUP_PARTICIPANT_USER;

    const serviceEntity = userEntity.isService
      ? await repositories.integration.getServiceFromUser(userEntity)
      : undefined;

    openRightSidebar(panelId, {entity: serviceEntity ?? userEntity}, true);
  };

  const showParticipants = (participants: User[]): void => {
    if (!isNullOrUndefined(activeConversation)) {
      openRightSidebar(PanelState.CONVERSATION_PARTICIPANTS, {entity: activeConversation, highlighted: participants});
    }
  };

  const showMessageDetails = (message: Message, showReactions = false): void => {
    if (!is1to1) {
      openRightSidebar(PanelState.MESSAGE_DETAILS, {entity: message, showReactions}, true);
    }
  };

  const showMessageReactions = (message: Message, showReactions = true): void => {
    openRightSidebar(PanelState.MESSAGE_DETAILS, {entity: message, showReactions}, true);
  };

  const handleEmailClick = (event: Event, messageDetails: MessageDetails): boolean => {
    if (isUndefined(messageDetails.href)) {
      event.preventDefault();

      return false;
    }
    safeMailOpen(messageDetails.href);
    event.preventDefault();
    return false;
  };

  const openUserProfile = async (id: string, domain?: string): Promise<void> => {
    if (!teamState.isProfileLinkEnabled()) {
      PrimaryModal.show(
        PrimaryModal.type.ACKNOWLEDGE,
        {
          text: {
            message: translate('profileLinkDisabled'),
            title: translate('profileLinkDisabledHeadline'),
          },
        },
        undefined,
        translate,
      );
      return;
    }

    try {
      const userEntity = await repositories.user.getUserById({
        id,
        domain: domain ?? '',
      });

      showUserModal(userEntity);
    } catch (error: unknown) {
      if (error instanceof UserError && error.type === UserError.TYPE.USER_NOT_FOUND) {
        messageListLogger.warn('Could not resolve user profile deep link', {id, domain});
        return;
      }
      throw error;
    }
  };

  const handleMarkdownLinkClick = (event: MouseEvent | KeyboardEvent, messageDetails: MessageDetails): boolean => {
    if (isUndefined(messageDetails.href)) {
      event.preventDefault();

      return false;
    }
    const href = messageDetails.href;

    const parsed = parseAccountDeepLink(href, CONFIG.URL.ACCOUNT_BASE);

    if (parsed?.type === 'user-profile') {
      event.preventDefault();
      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
        await openUserProfile(parsed.id, parsed.domain);
      });
      return false;
    }

    if (parsed?.type === 'conversation-join') {
      event.preventDefault();

      window.dispatchEvent(
        new CustomEvent(WebAppEvents.CONVERSATION.JOIN, {
          detail: {
            key: parsed.key,
            code: parsed.code,
            domain: parsed.domain,
          },
        }),
      );
      return false;
    }
    PrimaryModal.show(
      PrimaryModal.type.CONFIRM,
      {
        primaryAction: {
          action: () => {
            return safeWindowOpen(href);
          },
          text: translate('modalOpenLinkAction'),
        },
        text: {
          translatedMessage: {
            compatibilityReplacements: [],
            components: [],
            kind: 'translation',
            layout: 'default',
            translationKey: 'modalOpenLinkMessage',
            values: [
              {
                alternatePlaceholders: [],
                placeholder: 'link',
                runtimeText: href,
              },
            ],
          },
          title: translate('modalOpenLinkTitle'),
        },
      },
      undefined,
      translate,
    );
    event.preventDefault();
    return false;
  };

  const userMentionClick = (messageDetails: MessageDetails): void => {
    const userId = messageDetails.userId;
    const domain = messageDetails.userDomain;

    if (isNonEmptyString(userId)) {
      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
        try {
          const userEntity = await repositories.user.getUserById({domain: domain ?? '', id: userId});
          await showUserDetails(userEntity);
        } catch (error: unknown) {
          if (error instanceof UserError && error.type !== UserError.TYPE.USER_NOT_FOUND) {
            throw error;
          }
        }
      });
    }
  };

  const handleClickOnMessage = (
    event: MouseEvent | KeyboardEvent,
    elementType: ElementType,
    messageDetails: MessageDetails = {
      href: '',
      userId: '',
      userDomain: '',
    },
  ): boolean => {
    if (isMouseRightClickEvent(event) || isAuxRightClickEvent(event)) {
      // Default browser behavior on right click
      return true;
    }

    switch (elementType) {
      case 'email':
        handleEmailClick(event, messageDetails);
        break;
      case 'markdownLink':
        handleMarkdownLinkClick(event, messageDetails);
        break;
      case 'mention':
        userMentionClick(messageDetails);
        break;
    }

    // need to return `true` because knockout will prevent default if we return anything else (including undefined)
    return true;
  };

  const showDetail = async (messageEntity: ContentMessage, event: UIEvent): Promise<void> => {
    if (messageEntity.isExpired() || event.currentTarget.classList.contains('image-asset--no-image')) {
      return;
    }

    showDetailViewModal({
      assetRepository: repositories.asset,
      conversationRepository: repositories.conversation,
      currentMessageEntity: messageEntity,
      fireAndForgetInvoker,
      messageRepository: repositories.message,
      selfUser,
      translate,
      isOutboxEnabled: isFeatureToggleEnabled(pendingOfflineMessagesFeatureToggleName),
    });
  };

  const onSessionResetClick = async (messageEntity: DecryptErrorMessage): Promise<void> => {
    const resetProgress = (): void => {
      setTimeout(() => {
        PrimaryModal.show(PrimaryModal.type.SESSION_RESET, {}, undefined, translate);
      }, MotionDuration.LONG);
    };

    try {
      if (isNonEmptyString(messageEntity.fromDomain) && !isNullOrUndefined(activeConversation)) {
        await repositories.message.resetSession(
          {domain: messageEntity.fromDomain, id: messageEntity.from},
          messageEntity.clientId,
          activeConversation,
        );
        resetProgress();
      }
    } catch (error: unknown) {
      messageListLogger.warn('Error while trying to reset session', {error});
      resetProgress();
    }
  };

  const updateConversationLastRead = (conversationEntity: ConversationEntity, messageEntity?: Message): void => {
    const conversationLastRead = conversationEntity.last_read_timestamp();
    const lastKnownTimestamp = conversationEntity.getLastKnownTimestamp(repositories.serverTime.toServerTimestamp());
    const needsUpdate = conversationLastRead < lastKnownTimestamp;

    // if no message provided it means we need to jump to the last message
    if (needsUpdate && (isUndefined(messageEntity) || isLastReceivedMessage(messageEntity, conversationEntity))) {
      conversationEntity.setTimestamp(lastKnownTimestamp, ConversationEntity.TIMESTAMP_TYPE.LAST_READ);
      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
        await repositories.message.markAsRead(conversationEntity);
      });
    }
  };

  const getInViewportCallback = useCallback(
    (conversationEntity: ConversationEntity, messageEntity: Message) => {
      const messageTimestamp = messageEntity.timestamp();

      const callbacks: Function[] = [];

      if (!messageEntity.isEphemeral()) {
        const isCreationMessage = messageEntity.isMember() && messageEntity.isCreation();
        if (conversationEntity.is1to1() && isCreationMessage) {
          fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
            await repositories.integration.addProviderNameToParticipant((messageEntity as MemberMessage).otherUser());
          });
        }
      }

      const updateLastRead = (): void => {
        conversationEntity.setTimestamp(messageEntity.timestamp(), ConversationEntity.TIMESTAMP_TYPE.LAST_READ);
      };

      const startTimer = async (): Promise<void> => {
        if (messageEntity.conversation_id === conversationEntity.id) {
          repositories.conversation.checkMessageTimer(messageEntity as ContentMessage);
        }
      };

      if (messageEntity.isEphemeral()) {
        callbacks.push(startTimer);
      }

      const isUnreadMessage = messageTimestamp > conversationEntity.last_read_timestamp();
      const isNotOwnMessage = !messageEntity.user().isMe;
      const manualUnreadTimestamp = conversationEntity.manualUnreadTimestamp();

      if (isNumber(manualUnreadTimestamp) && messageTimestamp >= manualUnreadTimestamp) {
        callbacks.push(
          withAutoReadGuard(conversationEntity, () => {
            conversationEntity.clearManualUnreadMarker();
          }),
        );
      }

      let shouldSendReadReceipt = false;

      if (messageEntity.expectsReadConfirmation) {
        if (conversationEntity.is1to1()) {
          shouldSendReadReceipt = repositories.conversation.expectReadReceipt(conversationEntity);
        } else if (
          conversationEntity.isGroupOrChannel() &&
          (conversationEntity.inTeam() ||
            conversationEntity.isGuestRoom() ||
            conversationEntity.isGuestAndServicesRoom())
        ) {
          shouldSendReadReceipt = true;
        }
      }

      if (isLastReceivedMessage(messageEntity, conversationEntity)) {
        callbacks.push(
          withAutoReadGuard(conversationEntity, () => {
            return updateConversationLastRead(conversationEntity, messageEntity);
          }),
        );
      }

      if (isUnreadMessage && isNotOwnMessage) {
        callbacks.push(withAutoReadGuard(conversationEntity, updateLastRead));
        if (shouldSendReadReceipt) {
          callbacks.push(
            withAutoReadGuard(conversationEntity, () => {
              return addReadReceiptToBatch(conversationEntity, messageEntity);
            }),
          );
        }
      }

      return () => {
        const trigger = (): void => {
          return callbacks.forEach(callback => {
            callback();
          });
        };

        return document.hasFocus()
          ? trigger()
          : window.addEventListener(
              'focus',
              () => {
                return trigger();
              },
              {once: true},
            );
      };
    },
    [
      addReadReceiptToBatch,
      fireAndForgetInvoker,
      repositories.conversation,
      repositories.integration,
      updateConversationLastRead,
    ],
  );

  const isFileTabActive = activeTabIndex === 1;

  const isCellsEnabled = Config.getConfig().FEATURE.ENABLE_CELLS && cellsState !== CONVERSATION_CELLS_STATE.DISABLED;
  const isFileUploadAllowed = isConversationFileUploadAllowed({
    conversationTeamId: activeConversation?.teamId,
    selfUserTeamId: activeConversation?.selfUser()?.teamId,
    isCellsEnabled,
    isCellsEnabledForTeam,
  });

  useEffect(() => {
    if (!isFileTabActive && isSharedDriveSearchViewOpen) {
      setIsSharedDriveSearchViewOpen(false);
    }
  }, [isFileTabActive, isSharedDriveSearchViewOpen]);

  const {getRootProps, getInputProps, openAllFilesView, openImageFilesView, handlePastedFile, isDragAccept} =
    useFilesUploadDropzone({
      isTeam: inTeam,
      cellsRepository: repositories.cells,
      fireAndForgetInvoker,
      conversation: activeConversation,
      isCellsEnabled: isCellsEnabled,
      isDisabled: false,
      isFileDropAllowed: isFileUploadAllowed,
      translate,
    });

  const currentFolderName = getCurrentFolderName(getCellsFilesPath());
  const selfUserDriveRole = getSelfUserDriveRole({
    conversationTeamId: activeConversation?.teamId,
    selfUserTeamId: selfUser.teamId,
  });
  const driveRestriction = getConversationDriveRestriction({
    conversationTeamId: Maybe.of(activeConversation.teamId),
    selfUserTeamId: Maybe.of(selfUser.teamId),
    selfUserDriveRole,
    cellsState,
    isCellsEnabled,
    isCellsEnabledForTeam,
  });
  const isDriveOffboardingEnabled = driveRestriction === 'offboarding';
  const showViewerPermission = driveRestriction === 'viewer';

  return (
    <CellsDriveAccessProvider
      selfUserDriveRole={selfUserDriveRole}
      isDriveOffboardingEnabled={isDriveOffboardingEnabled}
    >
      <ConversationFileDropzone
        isDragAccept={isDragAccept}
        isFileDropAllowed={isFileUploadAllowed}
        isCellsEnabled={isCellsEnabled}
        isConversationFileDropzoneEnabled={!isFileTabActive}
        isConversationLoaded={isConversationLoaded}
        activeConversationId={activeConversation?.id}
        onFileDropped={checkFileSharingPermission(uploadDroppedFiles, translate)}
        rootProps={getRootProps()}
        inputProps={getInputProps()}
      >
        {!isNullOrUndefined(activeConversation) && (
          <SharedDriveUploadStatusScope
            enabled={!isFeatureToggleEnabled(driveBulkActionProgressFeatureToggleName)}
            scopeKey={Maybe.just(
              `${activeConversation.qualifiedId.id}@${activeConversation.qualifiedId.domain}:${isFileTabActive ? getCellsFilesPath() : 'outside-files'}`,
            )}
          >
            <TitleBarComponent
              repositories={repositories}
              conversation={activeConversation}
              selfUser={selfUser}
              teamState={teamState}
              callActions={mainViewModel.calling.callActions}
              openRightSidebar={openRightSidebar}
              isRightSidebarOpen={isRightSidebarOpen}
              isReadOnlyConversation={isReadOnlyConversation || isSelfUserRemoved}
              withBottomDivider={!isCellsEnabled || isSharedDriveSearchViewOpen}
              isSharedDriveSearchViewOpen={isSharedDriveSearchViewOpen}
              onCloseSharedDriveSearchView={() => {
                return setIsSharedDriveSearchViewOpen(false);
              }}
            />

            {isCellsEnabled && (
              <>
                <div css={tabsWrapperStyles}>
                  <div
                    aria-hidden={isSharedDriveSearchViewOpen || undefined}
                    css={isSharedDriveSearchViewOpen ? tabsHiddenStyles : undefined}
                  >
                    <ConversationTabs
                      activeTabIndex={activeTabIndex}
                      onIndexChange={setActiveTabIndex}
                      conversationQualifiedId={activeConversation.qualifiedId}
                      sharedDriveUploadController={sharedDriveUploadController}
                      isUploadStatusIndicatorEnabled
                    />
                  </div>
                  {isSharedDriveSearchViewOpen && (
                    <div css={searchResultsOverlayStyles}>
                      <h3 css={searchResultsHeadingStyles}>
                        {isNonEmptyString(currentFolderName)
                          ? translate('cells.search.resultsIn', {folderName: currentFolderName})
                          : translate('cells.search.results')}
                      </h3>
                    </div>
                  )}
                </div>
                {isDriveOffboardingEnabled && (
                  <ConversationDriveOffboardingBanner
                    title={translate('conversationDriveOffboardingTitle')}
                    description={translate('conversationDriveOffboardingDescription')}
                  />
                )}
                <ConversationTabPanel id="files" isActive={isFileTabActive}>
                  {isFileTabActive && (
                    <SharedDriveUploadProvider controller={sharedDriveUploadController}>
                      <ConversationCellsComponent
                        key={`${activeConversation.qualifiedId.id}@${activeConversation.qualifiedId.domain}`}
                        activeConversation={activeConversation}
                        userRepository={repositories.user}
                        cellsRepository={repositories.cells}
                        conversationRepository={conversationRepository}
                        isSearchViewOpen={isSharedDriveSearchViewOpen}
                        onOpenSearchView={() => {
                          return setIsSharedDriveSearchViewOpen(true);
                        }}
                        onCloseSearchView={() => {
                          return setIsSharedDriveSearchViewOpen(false);
                        }}
                        isFileUploadAllowed={isFileUploadAllowed}
                        showViewerPermission={showViewerPermission}
                        isDriveOffboardingEnabled={isDriveOffboardingEnabled}
                      />
                    </SharedDriveUploadProvider>
                  )}
                </ConversationTabPanel>
              </>
            )}

            <ConversationMessagesWrapper isCellsEnabled={isCellsEnabled} isPanelHidden={isFileTabActive}>
              {activeCalls.map(call => {
                const {conversation} = call;
                const callingViewModel = mainViewModel.calling;
                const callingRepository = callingViewModel.callingRepository;

                if (!smBreakpoint) {
                  return null;
                }

                return (
                  <CallingCell
                    key={conversation.id}
                    classifiedDomains={classifiedDomains}
                    call={call}
                    callActions={callingViewModel.callActions}
                    callingRepository={callingRepository}
                    propertiesRepository={repositories.properties}
                  />
                );
              })}

              <MessageListWrapperComponent
                fireAndForgetInvoker={fireAndForgetInvoker}
                conversation={activeConversation}
                selfUser={selfUser}
                conversationRepository={conversationRepository}
                assetRepository={repositories.asset}
                messageRepository={repositories.message}
                loadUsersByIdsFromDb={repositories.user.getUsersByIdsFromDb}
                messageActions={mainViewModel.actions}
                invitePeople={clickOnInvitePeople}
                cancelConnectionRequest={clickOnCancelRequest}
                showUserDetails={showUserDetails}
                showMessageDetails={showMessageDetails}
                showMessageReactions={showMessageReactions}
                showParticipants={showParticipants}
                showImageDetails={showDetail}
                resetSession={onSessionResetClick}
                onClickMessage={handleClickOnMessage}
                isConversationLoaded={isConversationLoaded}
                onLoading={loading => {
                  return setIsConversationLoaded(!loading);
                }}
                getVisibleCallback={getInViewportCallback}
                isMsgElementsFocusable={isMsgElementsFocusable}
                setMsgElementsFocusable={setMsgElementsFocusable}
                isRightSidebarOpen={isRightSidebarOpen}
                updateConversationLastRead={updateConversationLastRead}
                cancelPendingReadReceiptsForConversation={cancelPendingReadReceiptsForConversation}
                isOutboxEnabled={isFeatureToggleEnabled(pendingOfflineMessagesFeatureToggleName)}
                offlineNotice={offlineNotice}
              />

              {driveRestriction !== 'none' && !isFileTabActive && (
                <ConversationViewerPermissionBanner
                  key={`${activeConversation.qualifiedId.id}@${activeConversation.qualifiedId.domain}:${driveRestriction}`}
                  restrictionReason={driveRestriction}
                  conversationId={`${activeConversation.qualifiedId.id}@${activeConversation.qualifiedId.domain}`}
                />
              )}

              {isConversationLoaded &&
                !isSelfUserRemoved &&
                (isReadOnlyConversation ? (
                  <ReadOnlyConversationMessage reloadApp={reloadApp} conversation={activeConversation} />
                ) : (
                  <InputBar
                    key={activeConversation?.id}
                    conversation={activeConversation}
                    conversationRepository={repositories.conversation}
                    cellsRepository={repositories.cells}
                    eventRepository={repositories.event}
                    messageRepository={repositories.message}
                    openGiphy={openGiphy}
                    propertiesRepository={repositories.properties}
                    searchRepository={repositories.search}
                    storageRepository={repositories.storage}
                    teamState={teamState}
                    selfUser={selfUser}
                    isCellsEnabled={isCellsEnabled}
                    onShiftTab={() => {
                      return setMsgElementsFocusable(false);
                    }}
                    uploadDroppedFiles={uploadDroppedFiles}
                    uploadImages={uploadImages}
                    uploadFiles={uploadFiles}
                    uploadPastedFiles={checkFileSharingPermission(handlePastedFile, translate)}
                    onCellImageUpload={openImageFilesView}
                    onCellAssetUpload={openAllFilesView}
                  />
                ))}

              <div className="conversation-loading">
                <div className="icon-spinner spin accent-text"></div>
              </div>
            </ConversationMessagesWrapper>

            <SharedDriveUploadStatusPopupHost
              controller={sharedDriveUploadController}
              conversationQualifiedId={`${activeConversation.qualifiedId.id}@${activeConversation.qualifiedId.domain}`}
              isEnabled
              isFileTabActive={isFileTabActive}
            />
          </SharedDriveUploadStatusScope>
        )}

        {isGiphyModalOpen && isNonEmptyString(inputValue) && (
          <Giphy giphyRepository={repositories.giphy} inputValue={inputValue} onClose={closeGiphy} />
        )}
      </ConversationFileDropzone>
    </CellsDriveAccessProvider>
  );
}
