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

import React, {useState, type FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';

import {Runtime} from '../../../commons/util/runtime';
import {Config} from '../../../config';
import {User} from '../../../repositories/entity/user/user';
import type {Translate} from '../../../util/localizerUtil/translationTypes';
import {renderElement} from '../../../util/renderElement';
import * as Icon from '../../icon';
import {ModalComponent} from '../modalComponent/modalComponent';

interface InviteModalProps {
  translate: Translate;
  readonly selfUser: User;
  onClose?: () => void;
}

const {BRAND_NAME: brandName} = Config.getConfig();

const InviteModal: FunctionComponent<InviteModalProps> = ({translate, selfUser, onClose}: InviteModalProps) => {
  const [isInviteMessageSelected, setIsInviteMessageSelected] = useState<boolean>(false);
  const userName = selfUser.username();
  const inviteMessage = isNonEmptyString(userName)
    ? translate('inviteMessage', {brandName: brandName, username: `@${userName}`})
    : translate('inviteMessageNoEmail', {brandName});

  const metaKey = Runtime.isMacOS() ? translate('inviteMetaKeyMac') : translate('inviteMetaKeyPc');
  const inviteHint = isInviteMessageSelected
    ? translate('inviteHintSelected', {metaKey})
    : translate('inviteHintUnselected', {metaKey});

  const onTextClick = (): void => {
    return setIsInviteMessageSelected(true);
  };
  const onBlur = (): void => {
    return setIsInviteMessageSelected(false);
  };

  const onClick = (ev: React.MouseEvent<HTMLTextAreaElement, MouseEvent>): void => {
    (ev.target as HTMLTextAreaElement).select();
    onTextClick();
  };

  const onFocus = (ev: React.FocusEvent<HTMLTextAreaElement, Element>): void => {
    ev.target.select();
    onTextClick();
  };

  return (
    <ModalComponent
      isShown
      onBgClick={onClose}
      onClosed={onClose}
      data-uie-name="modal-invite"
      className="invite-modal"
    >
      <div className="modal__header">
        <h2 className="modal__header__title" data-uie-name="status-modal-title">
          {translate('inviteHeadline', {brandName})}
        </h2>

        <button type="button" className="modal__header__button" onClick={onClose} data-uie-name="do-close">
          <Icon.CloseIcon />
        </button>
      </div>

      <div className="modal__body invite-modal__body">
        <textarea
          defaultValue={inviteMessage}
          onClick={onClick}
          onFocus={onFocus}
          onBlur={onBlur}
          className="modal__input reset-textarea invite-modal__message"
          dir="auto"
          data-uie-name="invite-modal-message"
        />

        <div className="modal__info invite-modal__info">{inviteHint}</div>
      </div>
    </ModalComponent>
  );
};

const showInviteModal = renderElement<InviteModalProps>(InviteModal);

export {InviteModal, showInviteModal};
