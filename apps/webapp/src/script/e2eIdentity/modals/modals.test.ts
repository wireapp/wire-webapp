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

/** @vitest-environment jsdom */

import '../../util/test/mock/wireEnvMock';

import nodeAssert from 'node:assert';

import {PrimaryModal} from '../../components/modals/primaryModal';
import {translate} from '../../util/localizerUtil/translate';

import {getModalOptions, ModalType} from './modals';
import {describe, expect, it} from 'vitest';

describe('getModalOptions', () => {
  it('should return modal options with hidden secondary action when hideSecondary is true', () => {
    const options = getModalOptions({type: ModalType.ENROLL, hideSecondary: true}, translate);

    expect(options.modalOptions.secondaryAction).toBeUndefined();
    expect(options.modalType).toEqual(PrimaryModal.type.ACKNOWLEDGE);
  });

  it('should return modal options with hidden secondary action when secondaryActionFn is not provided', () => {
    const options = getModalOptions({type: ModalType.ENROLL, secondaryActionFn: undefined}, translate);

    expect(options.modalOptions.secondaryAction).toBeUndefined();
    expect(options.modalType).toEqual(PrimaryModal.type.ACKNOWLEDGE);
  });

  it('should return modal options with hidden primary action when hidePrimary is true', () => {
    const options = getModalOptions({type: ModalType.ENROLL, hidePrimary: true}, translate);

    expect(options.modalOptions.primaryAction).toBeUndefined();
  });

  it('should return modal options with hidden close button when hideClose is true', () => {
    const options = getModalOptions({type: ModalType.ENROLL, hideClose: true}, translate);

    expect(options.modalOptions.hideCloseBtn).toBeTruthy();
    expect(options.modalOptions.preventClose).toBeTruthy();
  });

  it('should return modal options with hidden secondary and primary actions when both hideSecondary and hidePrimary are true', () => {
    const options = getModalOptions({type: ModalType.ENROLL, hideSecondary: true, hidePrimary: true}, translate);

    expect(options.modalOptions.secondaryAction).toBeUndefined();
    expect(options.modalOptions.primaryAction).toBeUndefined();
  });

  it('should provide React translation data for the success message', () => {
    const options = getModalOptions({type: ModalType.SUCCESS}, translate);
    const translatedMessage = options.modalOptions.text?.translatedMessage;

    expect(translatedMessage).toMatchObject({
      kind: 'translation',
      layout: 'e2ei-success',
      translationKey: 'acme.done.paragraph',
    });
    nodeAssert(translatedMessage?.kind === 'translation');

    expect(translatedMessage.components).toEqual(
      expect.arrayContaining([
        expect.objectContaining({kind: 'bold'}),
        expect.objectContaining({kind: 'line-break'}),
        expect.objectContaining({kind: 'link'}),
      ]),
    );
  });

  // Add more test cases as needed to cover different combinations of hide functionality
});
