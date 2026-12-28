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

import {KeyboardEvent, type FunctionComponent} from 'react';

import {VIDEO_STATE} from '@wireapp/avs';

import {
  groupVideoActiveSpeaker,
  groupVideoActiveSpeakerTile,
  groupVideoBackgroundInitializingOverlay,
  getGroupVideoElementStyles,
  groupVideoParticipantAudioStatus,
  groupVideoParticipantName,
  groupVideoParticipantNameWrapper,
  groupVideoPauseOverlayLabel,
  groupVideoTileWrapper,
} from './groupVideoGridTile.styles';
import {useNetworkStatsSettings} from './participantNetworkStats';
import {ReceivedNetworkStats} from './receivedNetworkStats';
import {SelfPreviewControls} from './selfPreviewControls';
import {useShowLoadingOverlay} from './useShowLoadingOverlay';
import {Video} from './video';

import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {useApplicationContext} from '../../page/rootProvider';
import type {Participant} from '../../repositories/calling/participant';
import {Loading} from '../../uiKit/dataDisplay/loading/loading';
import {TabIndex} from '../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {isEnterKey} from '../../util/keyboardUtil';
import {Avatar, AVATAR_SIZE} from '../avatar/avatar';
import * as Icon from '../icon';

interface GroupVideoGridTileProps {
  isMaximized: boolean;
  minimized: boolean;
  onTileDoubleClick: (userId: QualifiedId, clientId: string) => void;
  participant: Participant;
  participantCount: number;
  selfParticipant: Participant;
  isSelfPreviewMinimized: boolean;
  allowSelfPreviewMinimize: boolean;
  minimizeSelfPreviewLabel: string;
  restoreSelfPreviewLabel: string;
  onToggleSelfPreviewMinimized: () => void;
}

const GroupVideoGridTile: FunctionComponent<GroupVideoGridTileProps> = ({
  minimized,
  participant,
  selfParticipant,
  participantCount,
  isMaximized,
  onTileDoubleClick,
  isSelfPreviewMinimized,
  allowSelfPreviewMinimize,
  minimizeSelfPreviewLabel,
  restoreSelfPreviewLabel,
  onToggleSelfPreviewMinimized,
}: GroupVideoGridTileProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {showOnTiles, onParticipantRequest} = useNetworkStatsSettings();
  const {
    isMuted,
    videoState,
    handRaisedAt,
    videoStream,
    processedVideoStream,
    isActivelySpeaking,
    isAudioEstablished,
    isSwitchingVideoResolution,
  } = useKoSubscribableChildren(participant, [
    'isMuted',
    'handRaisedAt',
    'videoStream',
    'processedVideoStream',
    'isActivelySpeaking',
    'videoState',
    'isAudioEstablished',
    'isSwitchingVideoResolution',
  ]);

  const {name} = useKoSubscribableChildren(participant?.user, ['name']);

  const isSelfParticipant = participant === selfParticipant;
  const sharesScreen = videoState === VIDEO_STATE.SCREENSHARE;
  const sharesCamera = [VIDEO_STATE.STARTED, VIDEO_STATE.PAUSED].includes(videoState);
  const hasPausedVideo = videoState === VIDEO_STATE.PAUSED;
  const doVideoReconnecting = videoState === VIDEO_STATE.RECONNECTING;
  const hasActiveVideo = (sharesCamera || sharesScreen) && videoStream !== undefined;

  const {showLoadingOverlay, onVideoCanPlay} = useShowLoadingOverlay(
    isSelfParticipant,
    hasActiveVideo,
    processedVideoStream,
  );

  const handleTileClick = (): void => {
    return onTileDoubleClick(participant?.user.qualifiedId, participant?.clientId);
  };

  const handleEnterTileClick = (keyboardEvent: KeyboardEvent): void => {
    if (isEnterKey(keyboardEvent)) {
      handleTileClick();
    }
  };

  let audioStatusUieName = 'status-audio-on';
  if (isActivelySpeaking) {
    audioStatusUieName = 'status-active-speaking';
  } else if (isMuted) {
    audioStatusUieName = 'status-audio-off';
  }

  const nameContainer = !minimized && (
    <div className="group-video-grid__element__label" css={groupVideoActiveSpeaker(isActivelySpeaking)}>
      <span
        data-uie-name={audioStatusUieName}
        css={groupVideoParticipantNameWrapper(isActivelySpeaking, isAudioEstablished)}
      >
        <span
          data-uie-value={participant?.user.id}
          data-uie-name="call-participant-name"
          css={groupVideoParticipantName}
        >
          {name}
        </span>
        {!isAudioEstablished && (
          <span css={groupVideoParticipantAudioStatus(isActivelySpeaking, isAudioEstablished)}>
            {translate('videoCallParticipantConnecting')}
          </span>
        )}
      </span>
    </div>
  );

  return (
    <div
      data-uie-name="item-grid"
      data-user-id={participant?.user.id}
      className="group-video-grid__element"
      onDoubleClick={handleTileClick}
      onKeyDown={handleEnterTileClick}
      role="button"
      // minimized is passed only from CallingCell where we don't want to focus individual the tile on the tab press
      tabIndex={(!minimized || isMaximized) && !isSelfParticipant ? TabIndex.FOCUSABLE : TabIndex.UNFOCUSABLE}
      aria-label={`Focus video ${participant?.user.id}`}
      css={
        isSelfParticipant && isSelfPreviewMinimized
          ? {
              backgroundColor: 'transparent',
              borderRadius: 0,
              height: 40,
              overflow: 'visible',
              position: 'absolute',
              right: 12,
              top: 12,
              width: 72,
              zIndex: 3,
            }
          : undefined
      }
    >
      <div
        aria-hidden={isSelfParticipant && isSelfPreviewMinimized}
        css={{
          height: '100%',
          visibility: isSelfParticipant && isSelfPreviewMinimized ? 'hidden' : 'visible',
        }}
      >
        {hasActiveVideo ? (
          <div className="tile-wrapper">
            <Video
              autoPlay
              playsInline
              /* This is needed to keep playing the video when detached to a new window,
               only muted video can be played automatically without user interacting with the window first,
               see https://developer.mozilla.org/en-US/docs/Web/Media/Autoplay_guide.
            */
              muted
              srcObject={processedVideoStream?.stream ?? videoStream}
              className="group-video-grid__element-video"
              css={getGroupVideoElementStyles(isMaximized || sharesScreen, isSelfParticipant && sharesCamera)}
              onCanPlay={onVideoCanPlay}
            />
          </div>
        ) : (
          <div css={groupVideoTileWrapper}>
            <Avatar
              avatarSize={minimized ? AVATAR_SIZE.MEDIUM : AVATAR_SIZE.LARGE}
              participant={participant?.user}
              fireAndForgetInvoker={fireAndForgetInvoker}
              hideAvailabilityStatus
            />
          </div>
        )}

        {showLoadingOverlay && (
          <div
            aria-busy={showLoadingOverlay}
            css={groupVideoBackgroundInitializingOverlay}
            data-uie-name="background-effect-initializing"
          >
            <Loading size={32} />
          </div>
        )}

        <div css={groupVideoActiveSpeakerTile(isActivelySpeaking)} />

        {!minimized && isMuted && (
          <span className="group-video-grid__element__label__icon">
            <Icon.MicOffIcon data-uie-name="mic-icon-off" data-uie-value={participant?.user.id} />
          </span>
        )}

        {!minimized && handRaisedAt != null && (
          <span
            className="group-video-grid__element__label__hand_icon"
            css={showOnTiles === true && !isSelfParticipant && {top: 42}}
          >
            ✋
          </span>
        )}

        {isMaximized && (
          <div className="group-video-grid__element__overlay">
            <span className="group-video-grid__element__overlay__label">
              {translate('videoCallOverlayFitVideoLabelGoBack')}
            </span>
          </div>
        )}

        {!minimized && participantCount > 1 && (
          <div className="group-video-grid__element__overlay">
            <span className="group-video-grid__element__overlay__label">
              {translate('videoCallOverlayFitVideoLabel')}
            </span>
          </div>
        )}

        {nameContainer}

        {!minimized && !isSelfParticipant && showOnTiles === true && (
          <button
            type="button"
            aria-label={translate('videoCallStatsForParticipant', {name})}
            data-uie-name="tile-network-statistics"
            css={{
              position: 'absolute',
              top: 8,
              left: 8,
              zIndex: 5,
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              maxWidth: 'calc(100% - 16px)',
              minWidth: 0,
              minHeight: 24,
              padding: '3px 7px',
              borderRadius: 4,
              fontSize: 11,
              lineHeight: '16px',
              border: 0,
              background: 'rgba(24, 26, 29, 0.6)',
              color: '#dce0e3',
              cursor: 'pointer',
              opacity: 0.75,
              '&:hover, &:focus-visible': {opacity: 1},
              '&:focus-visible': {outline: '2px solid var(--accent-color)', outlineOffset: 2},
            }}
            onClick={event => {
              event.stopPropagation();
              onParticipantRequest?.(participant);
            }}
            onDoubleClick={event => {
              event.stopPropagation();
            }}
            onKeyDown={event => {
              event.stopPropagation();
            }}
          >
            <ReceivedNetworkStats participant={participant} />
          </button>
        )}

        {(hasPausedVideo || isSwitchingVideoResolution || doVideoReconnecting) && (
          <div className="group-video-grid__pause-overlay">
            <div className="background">
              <div className="background-image"></div>
              <div className="background-darken"></div>
            </div>

            <div
              className="group-video-grid__pause-overlay__label"
              css={groupVideoPauseOverlayLabel(minimized)}
              data-uie-name="status-video-paused"
            >
              {hasPausedVideo ? translate('videoCallPaused') : translate('videoCallParticipantConnecting')}
            </div>
            {nameContainer}
          </div>
        )}
      </div>
      {isSelfParticipant && allowSelfPreviewMinimize && (
        <div
          data-uie-name="self-video-preview-window-header"
          css={{
            backgroundColor: 'transparent',
            border: 0,
            boxShadow: 'none',
            position: 'absolute',
            right: 4,
            top: 4,
            zIndex: 2,
          }}
        >
          {isSelfPreviewMinimized ? (
            <SelfPreviewControls
              isMuted={isMuted}
              isHandRaised={handRaisedAt != null}
              restoreLabel={restoreSelfPreviewLabel}
              onRestore={onToggleSelfPreviewMinimized}
            />
          ) : (
            <button
              type="button"
              aria-label={minimizeSelfPreviewLabel}
              title={minimizeSelfPreviewLabel}
              onClick={event => {
                event.stopPropagation();
                onToggleSelfPreviewMinimized();
              }}
              data-uie-name="minimize-self-video-preview"
              css={{
                alignItems: 'center',
                backgroundColor: 'transparent',
                border: 0,
                borderRadius: 4,
                color: 'var(--foreground)',
                cursor: 'pointer',
                display: 'flex',
                height: 32,
                justifyContent: 'center',
                opacity: 0,
                padding: 6,
                width: 32,
                transition: 'opacity 120ms ease-out',
                '.group-video-grid__element:hover &, .group-video-grid__element:focus-within &': {opacity: 1},
                '&:focus-visible': {
                  outline: '2px solid var(--white)',
                  outlineOffset: 2,
                  opacity: 1,
                },
                '@media (hover: none)': {opacity: 1},
              }}
            >
              <Icon.MinusIcon aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export {GroupVideoGridTile};
