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
import '../../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';
import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {translate as translateForRootContext} from '../../../util/localizerUtil/translate';

import '../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../test/vitest/reactActTestSetup';

import {fireEvent, render} from '@testing-library/react';
import {afterEach, describe, expect, it, type MockedFunction, type MockInstance, vi} from 'vitest';
import type {ComponentProps} from 'react';
import {CONVERSATION_CELLS_STATE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

import {Conversation} from '../../../repositories/entity/conversation';
import {ContentMessage as ContentMessageEntity} from '../../../repositories/entity/message/contentMessage';
import {MemberMessage as MemberMessageEntity} from '../../../repositories/entity/message/memberMessage';
import {Text} from '../../../repositories/entity/message/text';
import {User} from '../../../repositories/entity/user/user';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {markAsUnreadFeatureToggleName} from '../../../featureToggles/startupFeatureToggleNames';
import type {StartupFeatureToggleName} from '../../../featureToggles/startupFeatureToggleNames';
import {SystemMessageType} from '../../../message/systemMessageType';
import {translateForTest} from '../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {generateUser} from '../../../../../test/helper/userGenerator';
import {createUuid} from '../../../util/uuid';

import {MessageWrapper} from './messageWrapper';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

function createMemberMessage(systemType: SystemMessageType, users?: User[]): MemberMessageEntity {
  const message = new MemberMessageEntity(translateForTest);
  message.memberMessageType = systemType;
  const actor = generateUser(undefined, {assets: []});
  message.user(actor);
  if (users) {
    message.userIds(
      users.map(user => {
        return user.qualifiedId;
      }),
    );
    message.userEntities(users);
  } else {
    message.userIds([actor.qualifiedId]);
    message.userEntities([actor]);
  }
  message.name('Test Conversation');
  return message;
}

type CreateBasePropsResult = Omit<ComponentProps<typeof MessageWrapper>, 'message'> & {
  message: MemberMessageEntity | ContentMessageEntity;
};
const createBaseProps = (
  conversation: Conversation,
  message: MemberMessageEntity | ContentMessageEntity,
): CreateBasePropsResult => {
  return {
    conversation,
    message,
    cancelPendingReadReceiptsForConversation: vi.fn(),
    selfId: {id: createUuid(), domain: 'test.wire.link'},
    isFocused: false,
    isSelfTemporaryGuest: false,
    isLastDeliveredMessage: false,
    shouldShowInvitePeople: false,
    hideHeader: false,
    hasReadReceiptsTurnedOn: false,
    isHighlighted: false,
    handleFocus: vi.fn(),
    handleArrowKeyDown: vi.fn(),
    setMsgElementsFocusable: vi.fn(),
    onClickAvatar: vi.fn(),
    onClickImage: vi.fn(),
    onClickInvitePeople: vi.fn(),
    onClickReactionDetails: vi.fn(),
    onClickMessage: vi.fn(),
    onClickTimestamp: vi.fn(),
    onClickParticipants: vi.fn(),
    onClickDetails: vi.fn(),
    onClickResetSession: vi.fn(),
    onClickCancelRequest: vi.fn(),
    messageRepository: {
      getMessageInConversationById: vi.fn(),
      getMessageInConversationByReplacementId: vi.fn(),
      ensureMessageSender: vi.fn(),
      sendButtonAction: vi.fn(),
      sendTextWithLinkPreview: vi.fn(),
      retryUploadFile: vi.fn(),
      toggleReaction: vi.fn(),
      getOutboxState: vi.fn().mockReturnValue(undefined),
    } as any,
    loadUsersByIdsFromDb: vi.fn().mockResolvedValue([]),
    messageActions: {
      deleteMessage: vi.fn(),
      deleteMessageEveryone: vi.fn(),
    },
    isMsgElementsFocusable: false,
  };
};

describe('MessageWrapper', () => {
  describe('Cells conversation logic', () => {
    it('computes isCellsConversation as true when cellsState is READY', () => {
      const conversation = new Conversation(
        createUuid(),
        'test.wire.link',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      conversation.cellsState(CONVERSATION_CELLS_STATE.READY);

      const message = createMemberMessage(SystemMessageType.CONVERSATION_CREATE, [
        generateUser(undefined, {assets: []}),
      ]);
      const props = createBaseProps(conversation, message);

      const {getByTitle} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <MessageWrapper {...props} />})}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(getByTitle('conversationCellsConversationEnabledEditor')).toBeInTheDocument();
    });

    it('computes isCellsConversation as true when cellsState is PENDING', () => {
      const conversation = new Conversation(
        createUuid(),
        'test.wire.link',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      conversation.cellsState(CONVERSATION_CELLS_STATE.PENDING);

      const message = createMemberMessage(SystemMessageType.CONVERSATION_CREATE, [
        generateUser(undefined, {assets: []}),
      ]);
      const props = createBaseProps(conversation, message);

      const {getByTitle} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <MessageWrapper {...props} />})}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(getByTitle('conversationCellsConversationEnabledEditor')).toBeInTheDocument();
    });

    it('computes isCellsConversation as false when cellsState is DISABLED', () => {
      const conversation = new Conversation(
        createUuid(),
        'test.wire.link',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      conversation.cellsState(CONVERSATION_CELLS_STATE.DISABLED);

      const message = createMemberMessage(SystemMessageType.CONVERSATION_CREATE, [
        generateUser(undefined, {assets: []}),
      ]);
      const props = createBaseProps(conversation, message);

      const {queryByText} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <MessageWrapper {...props} />})}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(queryByText('conversationCellsConversationEnabledEditor')).not.toBeInTheDocument();
    });

    it('passes the guest Shared Drive system message when self is a conversation guest', () => {
      const conversation = new Conversation(
        createUuid(),
        'test.wire.link',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
      conversation.isGuest(true);

      const message = createMemberMessage(SystemMessageType.CONVERSATION_CREATE, [
        generateUser(undefined, {assets: []}),
      ]);
      const props = createBaseProps(conversation, message);

      const {getByTitle} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <MessageWrapper {...props} />})}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(getByTitle('conversationCellsConversationEnabledViewer')).toBeInTheDocument();
    });
  });

  describe('Self-deleting messages off logic', () => {
    it('computes isSelfDeletingMessagesOff as true when isCellsConversation is true (even with hasGlobalMessageTimer)', () => {
      const conversation = new Conversation(
        createUuid(),
        'test.wire.link',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
      conversation.globalMessageTimer(60000);

      const message = createMemberMessage(SystemMessageType.CONVERSATION_CREATE, [
        generateUser(undefined, {assets: []}),
      ]);
      const props = createBaseProps(conversation, message);

      const {getByText} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <MessageWrapper {...props} />})}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(getByText('conversationDetailsActionTimedMessagesDisabled')).toBeInTheDocument();
    });

    it('computes isSelfDeletingMessagesOff as true when hasGlobalMessageTimer is false', () => {
      const conversation = new Conversation(
        createUuid(),
        'test.wire.link',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      conversation.cellsState(CONVERSATION_CELLS_STATE.DISABLED);
      conversation.globalMessageTimer(0);

      const message = createMemberMessage(SystemMessageType.CONVERSATION_CREATE, [
        generateUser(undefined, {assets: []}),
      ]);
      const props = createBaseProps(conversation, message);

      const {getByText} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <MessageWrapper {...props} />})}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(getByText('conversationDetailsActionTimedMessagesDisabled')).toBeInTheDocument();
    });

    it('computes isSelfDeletingMessagesOff as false only when hasGlobalMessageTimer is true AND isCellsConversation is false', () => {
      const conversation = new Conversation(
        createUuid(),
        'test.wire.link',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      conversation.cellsState(CONVERSATION_CELLS_STATE.DISABLED);
      conversation.globalMessageTimer(60000);

      const message = createMemberMessage(SystemMessageType.CONVERSATION_CREATE, [
        generateUser(undefined, {assets: []}),
      ]);
      const props = createBaseProps(conversation, message);

      const {queryByText} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <MessageWrapper {...props} />})}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(queryByText('conversationDetailsActionTimedMessagesDisabled')).not.toBeInTheDocument();
    });

    it('shows both banners when Cells is enabled with PENDING state', () => {
      const conversation = new Conversation(
        createUuid(),
        'test.wire.link',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      conversation.cellsState(CONVERSATION_CELLS_STATE.PENDING);
      conversation.globalMessageTimer(60000);

      const message = createMemberMessage(SystemMessageType.CONVERSATION_CREATE, [
        generateUser(undefined, {assets: []}),
      ]);
      const props = createBaseProps(conversation, message);

      const {getByText, getByTitle} = render(
        <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <MessageWrapper {...props} />})}</ThemeProvider>,
        {wrapper: rootProviderWrapper},
      );

      expect(getByTitle('conversationCellsConversationEnabledEditor')).toBeInTheDocument();
      expect(getByText('conversationDetailsActionTimedMessagesDisabled')).toBeInTheDocument();
    });
  });

  describe('Mark as unread context menu entry', () => {
    type RenderContentMessageResult = ReturnType<typeof render> & {
      readonly isFeatureToggleEnabledForTest: MockedFunction<(featureToggleName: StartupFeatureToggleName) => boolean>;
      readonly cancelPendingReadReceiptsForConversation: MockedFunction<(conversation: Conversation) => void>;
      readonly conversation: Conversation;
      readonly markUnreadFrom: MockInstance<Conversation['markUnreadFrom']>;
      readonly message: ContentMessageEntity;
      readonly actionOrder: string[];
    };

    function renderContentMessage(isMarkAsUnreadEnabled?: boolean): RenderContentMessageResult {
      const conversation = new Conversation(
        createUuid(),
        'test.wire.link',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      const message = new ContentMessageEntity(createUuid(), translateForTest);
      message.timestamp(1_000);
      message.user(generateUser(undefined, {assets: []}));
      message.addAsset(new Text(createUuid(), 'hello'));
      const actionOrder: string[] = [];
      const markUnreadFromOriginal = conversation.markUnreadFrom.bind(conversation);
      const markUnreadFrom = vi.spyOn(conversation, 'markUnreadFrom').mockImplementation(selectedMessage => {
        actionOrder.push('mark unread');
        markUnreadFromOriginal(selectedMessage);
      });
      const cancelPendingReadReceiptsForConversation = vi.fn((conversationToCancel: Conversation): void => {
        expect(conversationToCancel).toBe(conversation);
        actionOrder.push('cancel pending receipts');
      });
      const props = {
        ...createBaseProps(conversation, message),
        cancelPendingReadReceiptsForConversation,
        isFocused: true,
      };

      const isFeatureToggleEnabledForTest = vi.fn((featureToggleName: StartupFeatureToggleName): boolean => {
        return isMarkAsUnreadEnabled === true && featureToggleName === markAsUnreadFeatureToggleName;
      });

      const rootProviderWrapperForMessage =
        isMarkAsUnreadEnabled === true
          ? createRootProviderWrapperForTest(
              createRootContextValueForTest({
                translate: translateForTest,
                isFeatureToggleEnabled: isFeatureToggleEnabledForTest,
              }),
            )
          : rootProviderWrapper;
      const view = render(
        <ThemeProvider>{rootProviderWrapperForMessage({children: <MessageWrapper {...props} />})}</ThemeProvider>,
      );
      fireEvent.click(view.getByLabelText('accessibility.conversationContextMenuOpenLabel'));

      return {
        ...view,
        cancelPendingReadReceiptsForConversation,
        conversation,
        isFeatureToggleEnabledForTest,
        markUnreadFrom,
        message,
        actionOrder,
      };
    }

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('marks the conversation as unread from the message when the entry is clicked', () => {
      const {
        getByText,
        actionOrder,
        cancelPendingReadReceiptsForConversation,
        conversation,
        isFeatureToggleEnabledForTest,
        markUnreadFrom,
        message,
      } = renderContentMessage(true);

      expect(isFeatureToggleEnabledForTest).toHaveBeenCalledWith(markAsUnreadFeatureToggleName);

      fireEvent.click(getByText('conversationContextMenuMarkUnread'));

      expect(cancelPendingReadReceiptsForConversation).toHaveBeenCalledWith(conversation);
      expect(markUnreadFrom).toHaveBeenCalledWith(message);
      expect(actionOrder).toEqual(['cancel pending receipts', 'mark unread']);
      expect(conversation.manualUnreadTimestamp()).toBe(message.timestamp());
      expect(conversation.effectiveReadTimestamp()).toBe(message.timestamp() - 1);
      expect(conversation.last_read_timestamp()).toBe(0);
      expect(conversation.isAutoReadSuppressed()).toBe(true);
    });

    it('does not offer the entry by default', () => {
      const {queryByText, cancelPendingReadReceiptsForConversation} = renderContentMessage();

      expect(queryByText('conversationContextMenuMarkUnread')).not.toBeInTheDocument();
      expect(cancelPendingReadReceiptsForConversation).not.toHaveBeenCalled();
    });
  });
});
