/** @vitest-environment jsdom */

import '../../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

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
import {afterEach, describe, expect, it, vi} from 'vitest';

import {fireEvent, render, RenderResult} from '@testing-library/react';

import {DetailViewModalFooter} from './detailViewModalFooter';

import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {StatusType} from '../../../message/statusType';
import {MessageRepository} from '../../../repositories/conversation/messageRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {ContentMessage} from '../../../repositories/entity/message/contentMessage';
import {User} from '../../../repositories/entity/user/user';
import {translateForTest} from '../../../util/test/translateForTest';
import {createUuid} from '../../../util/uuid';
import {useNoInternetState} from '../../../viewModel/warningsContainer/noInternetState';

function renderFooter({
  isOffline,
  isOutboxEnabled,
}: {
  isOffline: boolean;
  isOutboxEnabled: boolean;
}): RenderResult & {toggleReaction: ReturnType<typeof vi.fn>} {
  useNoInternetState.setState({hasNoInternet: isOffline});
  const selfUser = new User(createUuid(), 'example.test', translateForTest);
  selfUser.isMe = true;
  const message = new ContentMessage(createUuid(), translateForTest);
  message.user(selfUser);
  message.status(StatusType.SENT);
  const toggleReaction = vi.fn().mockResolvedValue(undefined);
  const messageRepository = {
    getOutboxState: vi.fn().mockReturnValue(undefined),
    toggleReaction,
  } as unknown as MessageRepository;
  const rendered = render(
    <DetailViewModalFooter
      messageEntity={message}
      conversationEntity={
        new Conversation(createUuid(), 'example.test', CONVERSATION_PROTOCOL.PROTEUS, translateForTest)
      }
      onReplyClick={vi.fn()}
      onDownloadClick={vi.fn()}
      messageRepository={messageRepository}
      selfId={selfUser.qualifiedId}
      fireAndForgetInvoker={createExecutingFireAndForgetInvokerForTest()}
      translate={translateForTest}
      isOutboxEnabled={isOutboxEnabled}
    />,
  );
  return {...rendered, toggleReaction};
}

describe('DetailViewModalFooter', () => {
  afterEach(() => {
    useNoInternetState.setState({hasNoInternet: false});
  });

  it('keeps the reactions of a sent image in place but disabled while offline, and the reply enabled', () => {
    const {getByTestId, toggleReaction} = renderFooter({isOffline: true, isOutboxEnabled: true});
    const thumbsUpButton = getByTestId('reactwith-thumbsup-messag');
    const heartButton = getByTestId('reactwith-love-message');

    fireEvent.click(thumbsUpButton);
    fireEvent.click(heartButton);

    expect(thumbsUpButton).toHaveAttribute('aria-disabled', 'true');
    expect(heartButton).toHaveAttribute('aria-disabled', 'true');
    expect(toggleReaction).not.toHaveBeenCalled();
    expect(getByTestId('do-reply-fullscreen-picture')).not.toHaveAttribute('aria-disabled');
  });

  it.each([
    ['online', {isOffline: false, isOutboxEnabled: true}],
    ['offline with the outbox off', {isOffline: true, isOutboxEnabled: false}],
  ])('reacts to a sent image %s', (_, options) => {
    const {getByTestId, toggleReaction} = renderFooter(options);

    fireEvent.click(getByTestId('reactwith-love-message'));

    expect(getByTestId('reactwith-love-message')).not.toHaveAttribute('aria-disabled');
    expect(toggleReaction).toHaveBeenCalledTimes(1);
  });
});
