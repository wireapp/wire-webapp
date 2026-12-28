/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import cx from 'classnames';
import {container} from 'tsyringe';

import {cellControlsList, cellControlsWrapper} from './callingControls.styles';

import {useApplicationContext} from '../../../../page/rootProvider';
import {Call} from '../../../../repositories/calling/call';
import {DesktopScreenShareMenu} from '../../../../repositories/calling/callState';
import {Participant} from '../../../../repositories/calling/participant';
import {TeamState} from '../../../../repositories/team/teamState';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {CallActions} from '../../../../viewModel/callingViewModel';
import * as Icon from '../../../icon';
import {useCallGuestsControl} from '../../callGuests/useCallGuestsControl';
import {useCallAlertState} from '../../useCallAlertState';

interface CallingControlsProps {
  answerCall: () => void;
  call: Call;
  callActions: CallActions;
  isDetachedWindow: boolean;
  isFullUi?: boolean;
  isMuted?: boolean;
  isIncoming: boolean;
  isOutgoing: boolean;
  isOngoing: boolean;
  isDeclined: boolean;
  isGroup: boolean;
  isVideoCall: boolean;
  isConnecting?: boolean;
  selfParticipant: Participant;
  disableScreenButton: boolean;
  teamState: TeamState;
  supportsVideoCall: boolean;
  isAnswerButtonDisabled?: boolean;
}

export const CallingControls: FunctionComponent<CallingControlsProps> = ({
  answerCall,
  call,
  callActions,
  isFullUi,
  isMuted,
  isConnecting,
  isIncoming,
  isOutgoing,
  isDeclined,
  disableScreenButton,
  isVideoCall,
  isOngoing,
  isGroup,
  selfParticipant,
  teamState = container.resolve(TeamState),
  supportsVideoCall,
  isAnswerButtonDisabled = false,
}: CallingControlsProps) => {
  const {translate} = useApplicationContext();
  const {isVideoCallingEnabled} = useKoSubscribableChildren(teamState, ['isVideoCallingEnabled']);
  const {sharesScreen: selfSharesScreen, sharesCamera: selfSharesCamera} = useKoSubscribableChildren(selfParticipant, [
    'sharesScreen',
    'sharesCamera',
  ]);

  const {showAlert, clearShowAlert} = useCallAlertState();
  const callGuests = useCallGuestsControl(call, teamState);
  const isFullUiEnabled = isFullUi === true;
  const isMutedEnabled = isMuted === true;
  const isConnectingEnabled = isConnecting === true;

  const isVideoUnsupported = !selfSharesCamera && !supportsVideoCall;
  const showVideoButton = isVideoCallingEnabled && (isVideoCall || isOngoing);
  const disableVideoButton = (isOutgoing && selfSharesCamera) || isVideoUnsupported;

  return (
    <div css={cellControlsWrapper}>
      <ul css={cellControlsList}>
        {isFullUiEnabled && (
          <>
            <li>
              <button
                className={cx('call-ui__button', {'call-ui__button--active': !isMutedEnabled})}
                onClick={() => {
                  return callActions.toggleMute(call, !isMutedEnabled);
                }}
                data-uie-name="do-toggle-mute"
                data-uie-value={isMutedEnabled ? 'active' : 'inactive'}
                title={translate('videoCallOverlayMicrophone')}
                type="button"
                role="switch"
                aria-checked={!isMutedEnabled}
                disabled={isConnectingEnabled}
              >
                {isMutedEnabled ? (
                  <Icon.MicOffIcon className="small-icon" />
                ) : (
                  <Icon.MicOnIcon className="small-icon" />
                )}
              </button>
            </li>

            {showVideoButton && (
              <li>
                <button
                  className={cx('call-ui__button', {'call-ui__button--active': selfSharesCamera})}
                  onClick={() => {
                    return callActions.toggleCamera(call);
                  }}
                  disabled={disableVideoButton}
                  data-uie-name="do-toggle-video"
                  title={translate('videoCallOverlayCamera')}
                  type="button"
                  role="switch"
                  aria-checked={selfSharesCamera}
                  data-uie-value={selfSharesCamera ? 'active' : 'inactive'}
                >
                  {selfSharesCamera ? (
                    <Icon.CameraIcon className="small-icon" />
                  ) : (
                    <Icon.CameraOffIcon className="small-icon" />
                  )}
                </button>
              </li>
            )}

            {isOngoing && (
              <li>
                <button
                  className={cx('call-ui__button', {
                    'call-ui__button--active': selfSharesScreen,
                    'call-ui__button--disabled': disableScreenButton,
                    'with-tooltip with-tooltip--bottom': disableScreenButton,
                  })}
                  data-tooltip={disableScreenButton ? translate('videoCallScreenShareNotSupported') : undefined}
                  onClick={() => {
                    return callActions.toggleScreenshare(call, DesktopScreenShareMenu.MAIN_WINDOW);
                  }}
                  type="button"
                  data-uie-name="do-call-controls-toggle-screenshare"
                  data-uie-value={selfSharesScreen ? 'active' : 'inactive'}
                  data-uie-enabled={disableScreenButton ? 'false' : 'true'}
                  title={translate('videoCallOverlayShareScreen')}
                  role="switch"
                  aria-checked={selfSharesScreen}
                  disabled={disableScreenButton}
                >
                  {selfSharesScreen ? (
                    <Icon.ScreenshareIcon className="small-icon" />
                  ) : (
                    <Icon.ScreenshareOffIcon className="small-icon" />
                  )}
                </button>
              </li>
            )}

            {isOngoing && callGuests.isVisible && (
              <li>
                <button
                  className={cx('call-ui__button', {'call-ui__button--active': callGuests.hasGuests})}
                  onClick={callGuests.openCallGuests}
                  type="button"
                  data-uie-name="do-call-controls-call-guests"
                  data-uie-value={callGuests.hasGuests ? 'active' : 'inactive'}
                  title={translate('callGuestsButtonLabel')}
                  aria-label={translate('callGuestsButtonLabel')}
                >
                  <Icon.AddParticipantsIcon className="small-icon" />
                </button>
              </li>
            )}
          </>
        )}
      </ul>

      <ul css={cellControlsList}>
        {(isIncoming || isOutgoing) && !isDeclined && (
          <li>
            <button
              ref={element => {
                if (showAlert && !isGroup) {
                  element?.focus();
                }
              }}
              className="call-ui__button call-ui__button--red call-ui__button--large"
              onClick={() => {
                return isIncoming ? callActions.reject(call) : callActions.leave(call);
              }}
              onBlur={() => {
                return clearShowAlert();
              }}
              title={translate('videoCallOverlayHangUp')}
              aria-label={translate('videoCallOverlayHangUp')}
              type="button"
              data-uie-name="do-call-controls-call-decline"
            >
              <Icon.HangupIcon className="small-icon" style={{maxWidth: 17}} />
            </button>
          </li>
        )}

        {isIncoming && (
          <li>
            {isDeclined ? (
              <button
                className="call-ui__button call-ui__button--green call-ui__button--join call-ui__button--join--large "
                onClick={answerCall}
                type="button"
                data-uie-name="do-call-controls-call-join"
                disabled={isAnswerButtonDisabled}
              >
                {translate('callJoin')}
              </button>
            ) : (
              <button
                className="call-ui__button call-ui__button--green call-ui__button--large"
                onClick={answerCall}
                type="button"
                title={translate('callAccept')}
                aria-label={translate('callAccept')}
                data-uie-name="do-call-controls-call-accept"
                disabled={isAnswerButtonDisabled}
              >
                <Icon.PickupIcon className="small-icon" />
              </button>
            )}
          </li>
        )}

        {(isConnectingEnabled || isOngoing) && (
          <li>
            <button
              className="call-ui__button call-ui__button--red"
              onClick={() => {
                return callActions.leave(call);
              }}
              title={translate('videoCallOverlayHangUp')}
              type="button"
              data-uie-name="do-call-controls-call-leave"
            >
              <Icon.HangupIcon className="small-icon" style={{maxWidth: 17}} />
            </button>
          </li>
        )}
      </ul>
    </div>
  );
};
