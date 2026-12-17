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

import {FC, ReactNode, useCallback, useEffect, useRef, useState} from 'react';

import {isNonEmptyString, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import cx from 'classnames';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';

import {useLegalHoldModalState} from './legalHoldModal.state';

import {LegalHoldMemberStatus} from '../../../apiClient/team/legalhold/legalHoldMemberStatus';
import {useUserDevicesHistory} from '../../../hooks/useUserDevicesHistory/useUserDevicesHistory';
import {useApplicationContext} from '../../../page/rootProvider';
import {ClientRepository} from '../../../repositories/client/clientRepository';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {MessageRepository} from '../../../repositories/conversation/messageRepository';
import {CryptographyRepository} from '../../../repositories/cryptography/cryptographyRepository';
import {User} from '../../../repositories/entity/user/user';
import {SearchRepository} from '../../../repositories/search/searchRepository';
import {TeamRepository} from '../../../repositories/team/teamRepository';
import {handleEnterDown} from '../../../util/keyboardUtil';
import {
  createReactTranslationMarker,
  renderReactTranslation,
  replaceReactComponents,
} from '../../../util/localizerUtil/reactLocalizerUtil';
import type {Translate} from '../../../util/localizerUtil/translationTypes';
import {splitFingerprint} from '../../../util/stringUtil';
import {toError} from '../../../util/toError';
import {isErrorWithCode} from '../../../util/typePredicateUtil';
import * as Icon from '../../icon';
import {LegalHoldDot} from '../../legalHoldDot/legalHoldDot';
import {UserDevices} from '../../userDevices/userDevices';
import {UserDevicesState} from '../../userDevices/userDevices.types';
import {UserSearchableList} from '../../userSearchableList/userSearchableList';
import {ModalComponent} from '../modalComponent/modalComponent';

const DISABLE_SUBMIT_TEXT_LENGTH = 1;
const legalHoldModalLineBreakMarker = createReactTranslationMarker('legal-hold-modal-line-break');
const legalHoldModalFingerprintMarker = createReactTranslationMarker('legal-hold-modal-fingerprint');

const legalHoldDescriptionReactReplacements = [
  {
    exactMatch: '<br />',
    render(): ReactNode {
      return <br />;
    },
  },
];

type RenderLegalHoldModalRequestTextOptions = {
  readonly fingerprint: string;
  readonly translate: Translate;
};

function renderLegalHoldModalRequestText(options: RenderLegalHoldModalRequestTextOptions): ReactNode[] {
  const {fingerprint, translate} = options;
  const translatedText = translate('legalHoldModalText', undefined, {
    br: legalHoldModalLineBreakMarker.substitution,
    fingerprint: legalHoldModalFingerprintMarker.substitution,
  });

  return renderReactTranslation({
    translatedText,
    componentReplacements: [],
    nodeReplacements: [
      {
        marker: legalHoldModalLineBreakMarker,
        render(): ReactNode {
          return <br />;
        },
      },
      {
        marker: legalHoldModalFingerprintMarker,
        render(): ReactNode {
          return (
            <span className="legal-hold-modal__fingerprint" data-uie-name="status-modal-fingerprint">
              {splitFingerprint(fingerprint).map((fingerprintPart, fingerprintPartIndex) => {
                return <span key={fingerprintPartIndex}>{fingerprintPart} </span>;
              })}
            </span>
          );
        },
      },
    ],
    valueReplacements: [],
  });
}

type RenderLegalHoldDescriptionOptions = {
  readonly isSelfInfo: boolean;
  readonly translate: Translate;
};

function renderLegalHoldDescription(options: RenderLegalHoldDescriptionOptions): ReactNode {
  const {isSelfInfo, translate} = options;
  const translatedText = isSelfInfo ? translate('legalHoldDescriptionSelf') : translate('legalHoldDescriptionOthers');

  return replaceReactComponents(translatedText, legalHoldDescriptionReactReplacements);
}

export enum LegalHoldModalType {
  REQUEST = 'request',
  USERS = 'users',
}

export interface LegalHoldModalProps {
  clientRepository: ClientRepository;
  conversationRepository: ConversationRepository;
  cryptographyRepository: CryptographyRepository;
  messageRepository: MessageRepository;
  searchRepository: SearchRepository;
  teamRepository: TeamRepository;
  selfUser: User;
}

const LegalHoldModal: FC<LegalHoldModalProps> = ({
  selfUser,
  conversationRepository,
  searchRepository,
  teamRepository,
  clientRepository,
  cryptographyRepository,
  messageRepository,
}) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const skipShowUsersRef = useRef(false);

  const {
    fingerprint,
    setFingerprint,
    closeModal,
    closeRequestModal,
    type,
    setType,
    isLoading,
    isOpen,
    setIsLoading,
    isInitialized,
    setIsModalOpen,
    conversation: currentConversation,
    isSelfInfo,
    users,
    setUsers,
  } = useLegalHoldModalState();

  const isRequest = type === LegalHoldModalType.REQUEST;
  const isUsers = type === LegalHoldModalType.USERS;
  const currentFingerprint = isUndefined(fingerprint) ? '' : fingerprint;

  const [isPending, setIsPending] = useState<boolean>(false);
  const [isSendingApprove, setIsSendingApprove] = useState<boolean>(false);
  const [passwordValue, setPasswordValue] = useState<string>('');
  const [requestError, setRequestError] = useState<string>('');
  const [userDevices, setUserDevices] = useState<User | undefined>(undefined);

  const requiresPassword = isRequest && !selfUser.isNoPasswordSSO;
  const disableSubmit = requiresPassword && passwordValue.length < DISABLE_SUBMIT_TEXT_LENGTH;

  const userDevicesHistory = useUserDevicesHistory();
  const showDeviceList = userDevicesHistory.current.state === UserDevicesState.DEVICE_LIST;

  const onClose = useCallback(() => {
    closeModal();

    setUserDevices(undefined);
    setPasswordValue('');
    setRequestError('');
  }, [closeModal]);

  const onBgClick = useCallback(() => {
    if (!isRequest) {
      onClose();
    }
  }, [isRequest, onClose]);

  const onBackClick = (): void => {
    if (!showDeviceList) {
      return userDevicesHistory.goBack();
    }

    setUserDevices(undefined);
  };

  const closeRequest = (): void => {
    if (isRequest) {
      closeRequestModal();
    }
  };

  const acceptRequest = async (): Promise<void> => {
    if (disableSubmit) {
      return;
    }

    setRequestError('');
    setIsSendingApprove(true);

    try {
      if (selfUser.teamId === undefined || selfUser.teamId === '') {
        return;
      }

      const password = requiresPassword ? passwordValue : undefined;
      // @ts-ignore Need to check if it will work with undefined password for SSO login
      await teamRepository.teamService.sendLegalHoldApproval(selfUser.teamId, selfUser.id, password);
      selfUser.hasPendingLegalHold(false);

      await clientRepository.updateClientsForSelf();

      setIsSendingApprove(false);
      skipShowUsersRef.current = true;
      closeRequest();
      setUserDevices(undefined);
      setPasswordValue('');
      setRequestError('');
    } catch (error: unknown) {
      switch (isErrorWithCode(error) ? error.code : undefined) {
        case HTTP_STATUS.BAD_REQUEST: {
          setRequestError(translate('BackendError.LABEL.BAD_REQUEST'));
          break;
        }
        case HTTP_STATUS.FORBIDDEN: {
          setRequestError(translate('BackendError.LABEL.ACCESS_DENIED'));
          break;
        }
        default: {
          setRequestError(toError(error).message);
        }
      }

      setIsSendingApprove(false);
    }
  };

  const showRequestModal = useCallback(async () => {
    const setModalParams = (value: boolean): void => {
      setIsModalOpen(value);
      setIsLoading(value);

      if (!value) {
        setType(null);
      }
    };

    if (isLoading) {
      setModalParams(true);
    }

    if (selfUser.teamId === undefined || selfUser.teamId === '') {
      setModalParams(false);

      return;
    }

    if ((fingerprint === undefined || fingerprint === '') && selfUser.teamId !== undefined && selfUser.teamId !== '') {
      const response = await teamRepository.teamService.getLegalHoldState(selfUser.teamId, selfUser.id);
      if (response.status === LegalHoldMemberStatus.PENDING) {
        const newFingerprint = await cryptographyRepository.getRemoteFingerprint(
          selfUser,
          response.client.id,
          response.last_prekey,
        );
        selfUser.hasPendingLegalHold(true);
        setFingerprint(newFingerprint);
        setIsModalOpen(true);
        setIsLoading(false);
      } else {
        setModalParams(false);

        if (!isInitialized) {
          setType(LegalHoldModalType.USERS);
        }
      }
    }
  }, [
    isInitialized,
    cryptographyRepository,
    fingerprint,
    isLoading,
    selfUser,
    setFingerprint,
    setIsLoading,
    setIsModalOpen,
    setType,
    teamRepository.teamService,
  ]);

  const checkLegalHoldState = useCallback(async () => {
    if (selfUser.teamId === undefined || selfUser.teamId === '') {
      return;
    }

    const response = await teamRepository.teamService.getLegalHoldState(selfUser.teamId, selfUser.id);
    const isPendingStatus = response.status === LegalHoldMemberStatus.PENDING;

    if (isPendingStatus) {
      setIsPending(isPendingStatus);
      setIsModalOpen(true);
    }
  }, [selfUser.id, selfUser.teamId, setIsModalOpen, teamRepository.teamService]);

  useEffect(() => {
    if (type !== null) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await checkLegalHoldState();
      });
    }
  }, [type, checkLegalHoldState, fireAndForgetInvoker]);

  useEffect(() => {
    if (isPending && isOpen && isRequest) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await showRequestModal();
      });
    }
  }, [isPending, showRequestModal, isOpen, isRequest, fireAndForgetInvoker]);

  // Show users
  const getLegalHoldUsers = useCallback(async () => {
    if (skipShowUsersRef.current) {
      skipShowUsersRef.current = false;

      closeModal();

      return;
    }

    if (!isNullOrUndefined(currentConversation)) {
      await messageRepository.updateAllClients(currentConversation, false);
      const allUsers = await conversationRepository.getAllUsersInConversation(currentConversation);
      const legalHoldUsers = allUsers.filter(user => {
        return user.isOnLegalHold();
      });

      if (legalHoldUsers.length === 0) {
        setIsModalOpen(false);

        return;
      }

      setUsers(legalHoldUsers);
    } else {
      setUsers([selfUser]);
    }

    setIsLoading(false);
    setIsModalOpen(true);
  }, [
    closeModal,
    conversationRepository,
    currentConversation,
    messageRepository,
    selfUser,
    setIsLoading,
    setIsModalOpen,
    setUsers,
  ]);

  useEffect(() => {
    if (isOpen && isUsers) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await getLegalHoldUsers();
      });
    }
  }, [getLegalHoldUsers, isOpen, isUsers, fireAndForgetInvoker]);

  return (
    <ModalComponent
      isShown={isOpen}
      onBgClick={onBgClick}
      onClosed={onClose}
      data-uie-name="legal-hold-modal"
      showLoading={isLoading}
      id="legal-hold-modal"
      className="legal-hold-modal"
    >
      <div className="modal__header">
        {isNullOrUndefined(userDevices) ? (
          userDevices
        ) : (
          <button
            className="button-reset-default modal__header__button modal__header__button__left"
            type="button"
            onClick={onBackClick}
            data-uie-name="go-back-participant-devices"
          >
            <Icon.ArrowLeftIcon />
          </button>
        )}

        {isRequest ? (
          <h2 className="modal__header__title" data-uie-name="status-modal-title">
            {translate('legalHoldModalTitle')}
          </h2>
        ) : (
          <button className="button-reset-default modal__header__button" data-uie-name="do-close" onClick={onBgClick}>
            <Icon.CloseIcon />
          </button>
        )}
      </div>

      <div className={cx('modal__body legal-hold-modal__wrapper', {'legal-hold-modal__wrapper--request': isRequest})}>
        {isRequest && (
          <>
            <div className="modal__text" data-uie-name="status-modal-text">
              <p>{renderLegalHoldModalRequestText({fingerprint: currentFingerprint, translate})}</p>

              {requiresPassword && <div>{translate('legalHoldModalTextPassword')}</div>}
            </div>

            {requiresPassword && (
              <input
                className="modal__input"
                type="password"
                value={passwordValue}
                placeholder={translate('login.passwordPlaceholder')}
                onChange={ev => {
                  return setPasswordValue(ev.target.value);
                }}
                onKeyDown={ev => {
                  return handleEnterDown(ev, acceptRequest);
                }}
              />
            )}

            {isNonEmptyString(requestError) ? (
              <div className="modal__input__error" data-uie-name="status-error">
                {requestError}
              </div>
            ) : (
              requestError
            )}

            <div className="modal__buttons">
              <button
                type="button"
                className="modal__button modal__button--secondary"
                data-uie-name="do-secondary"
                onClick={closeRequest}
              >
                {translate('legalHoldModalSecondaryAction')}
              </button>

              {!isSendingApprove ? (
                <button
                  type="button"
                  className={cx('modal__button modal__button--primary', {'modal__button--disabled': disableSubmit})}
                  data-uie-name="do-action"
                  onClick={acceptRequest}
                >
                  {translate('legalHoldModalPrimaryAction')}
                </button>
              ) : (
                <div className="modal__button modal__button--primary legal-hold-modal__loading-button">
                  <Icon.LoadingIcon />
                </div>
              )}
            </div>
          </>
        )}

        {!isRequest && (
          <>
            {isNullOrUndefined(userDevices) ? (
              <>
                <div className="legal-hold-modal__logo">
                  <LegalHoldDot large dataUieName="status-modal-legal-hold-icon" />
                </div>

                <div className="legal-hold-modal__headline" data-uie-name="status-modal-title">
                  {translate('legalHoldHeadline')}
                </div>

                <p className="legal-hold-modal__info" data-uie-name="status-modal-text">
                  {renderLegalHoldDescription({isSelfInfo, translate})}
                </p>

                <div className="legal-hold-modal__subjects">{translate('legalHoldSubjects')}</div>

                <UserSearchableList
                  users={users}
                  conversationRepository={conversationRepository}
                  searchRepository={searchRepository}
                  teamRepository={teamRepository}
                  onClick={setUserDevices}
                  selfUser={selfUser}
                  noUnderline
                />
              </>
            ) : (
              <UserDevices
                clientRepository={clientRepository}
                cryptographyRepository={cryptographyRepository}
                messageRepository={messageRepository}
                user={userDevices as User}
                current={userDevicesHistory.current}
                goTo={userDevicesHistory.goTo}
                noPadding
              />
            )}
          </>
        )}
      </div>
    </ModalComponent>
  );
};

export {LegalHoldModal};
