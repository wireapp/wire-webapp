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

/** @vitest-environment jsdom */

import '../../../../../test/vitest/reactTestSetup';

import {render} from '@testing-library/react';
import ko from 'knockout';

import type {QualifiedUserId} from '@wireapp/protocol-messaging';

import type {VerificationMessage as VerificationMessageEntity} from '../../../repositories/entity/message/verificationMessage';
import type {User} from '../../../repositories/entity/user/user';
import {VerificationMessageType} from '../../../message/verificationMessageType';
import {RootProvider} from '../../../page/rootProvider';
import {createRootContextValueForTest} from '../../../page/testSupport/rootContextTestSupport';
import {THEME_ID} from '../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../uiKit/layout/styledApp/styledApp';
import {translate} from '../../../util/localizerUtil/translate';
import {registerTestIdAttributeForEachTest} from '../../../util/test/registerTestIdAttributeForEachTest';

import {VerificationMessage} from './verificationMessage';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

const createVerificationMessage = (
  partialVerificationMessage: Partial<VerificationMessageEntity>,
): VerificationMessageEntity => {
  const verificationMessage: Partial<VerificationMessageEntity> = {
    isSelfClient: ko.pureComputed(() => {
      return false;
    }),
    unsafeSenderName: ko.pureComputed(() => {
      return 'senderName';
    }),
    userEntities: ko.observableArray([] as User[]),
    userIds: ko.observableArray([] as QualifiedUserId[]),
    ...partialVerificationMessage,
  };
  return verificationMessage as VerificationMessageEntity;
};

describe('VerificationMessage', () => {
  registerTestIdAttributeForEachTest({beforeEach, afterEach, testIdAttribute: 'data-uie-name'});

  describe('with verified message', () => {
    it('shows verified icon when message is verified', async () => {
      const message = createVerificationMessage({
        VerificationMessageType: ko.observable<VerificationMessageType>(VerificationMessageType.VERIFIED),
      });

      const {queryByTestId, getByTestId} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <VerificationMessage message={message} />
          </RootProvider>
        </StyledApp>,
      );

      const elementMessageVerification = getByTestId('element-message-verification');
      expect(elementMessageVerification.getAttribute('data-uie-value')).toEqual(VerificationMessageType.VERIFIED);
      expect(queryByTestId('user-device-verified')).not.toBeNull();
    });

    it('shows unverified icon when message is not verified', async () => {
      const message = createVerificationMessage({});

      const {queryByTestId} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <VerificationMessage message={message} />
          </RootProvider>
        </StyledApp>,
      );

      expect(queryByTestId('element-message-verification')).not.toBeNull();
      expect(queryByTestId('user-device-not-verified')).not.toBeNull();
    });
  });

  describe('with unverified message', () => {
    it('shows unverified message', async () => {
      const message = createVerificationMessage({
        VerificationMessageType: ko.observable<VerificationMessageType>(VerificationMessageType.UNVERIFIED),
      });

      const {queryByTestId, getByTestId} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <VerificationMessage message={message} />
          </RootProvider>
        </StyledApp>,
      );

      const elementMessageVerification = getByTestId('element-message-verification');
      expect(elementMessageVerification.getAttribute('data-uie-value')).toEqual(VerificationMessageType.UNVERIFIED);

      expect(queryByTestId('user-device-verified')).toBeNull();
      expect(queryByTestId('user-device-not-verified')).not.toBeNull();
    });
  });

  describe('with new device message', () => {
    it('shows new device message', async () => {
      const message = createVerificationMessage({
        VerificationMessageType: ko.observable<VerificationMessageType>(VerificationMessageType.NEW_DEVICE),
      });

      const {queryByTestId, getByTestId} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <VerificationMessage message={message} />
          </RootProvider>
        </StyledApp>,
      );

      const elementMessageVerification = getByTestId('element-message-verification');
      expect(elementMessageVerification.getAttribute('data-uie-value')).toEqual(VerificationMessageType.NEW_DEVICE);

      expect(queryByTestId('user-device-verified')).toBeNull();
      expect(queryByTestId('user-device-not-verified')).not.toBeNull();
    });
  });

  describe('with new member message', () => {
    it('shows new member message', async () => {
      const message = createVerificationMessage({
        VerificationMessageType: ko.observable<VerificationMessageType>(VerificationMessageType.NEW_MEMBER),
      });

      const {queryByTestId, getByTestId} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <VerificationMessage message={message} />
          </RootProvider>
        </StyledApp>,
      );

      const elementMessageVerification = getByTestId('element-message-verification');
      expect(elementMessageVerification.getAttribute('data-uie-value')).toEqual(VerificationMessageType.NEW_MEMBER);

      expect(queryByTestId('user-device-verified')).toBeNull();
      expect(queryByTestId('user-device-not-verified')).not.toBeNull();
    });
  });
});
