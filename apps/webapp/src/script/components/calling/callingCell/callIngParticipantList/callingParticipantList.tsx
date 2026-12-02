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

import React, {useEffect, useId, useState, type FunctionComponent, type ReactNode} from 'react';

import cx from 'classnames';
import {noop} from 'noop-esm';

import {
  headerStyles,
  labelStyles,
  labelWithIconStyles,
  participantListWrapperStyles,
} from './callingParticipantList.styles';

import {useApplicationContext} from '../../../../page/rootProvider';
import {CallingRepository} from '../../../../repositories/calling/callingRepository';
import {Participant} from '../../../../repositories/calling/participant';
import {Conversation} from '../../../../repositories/entity/conversation';
import {ContextMenuEntry, showContextMenu} from '../../../../ui/contextMenu';
import {Tooltip} from '../../../../uiKit/dataDisplay/tooltip/tooltip';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {sortUsersByPriority} from '../../../../util/stringUtil';
import {FadingScrollbar} from '../../../fadingScrollbar';
import * as Icon from '../../../icon';
import {CallParticipantsListItem} from '../../callParticipantsListItem';
import {ParticipantNetworkStats, translateStatsLabel} from '../../participantNetworkStats';

interface CallingParticipantListProps {
  callingRepository: Pick<CallingRepository, 'sendModeratorMute'>;
  conversation: Pick<Conversation, 'qualifiedId'>;
  isModerator?: boolean;
  isSelfVerified?: boolean;
  participants: Participant[];
  handRaisedParticipants: Participant[];
  showParticipants?: boolean;
  showStats?: boolean;
  onClose: () => void;
}

export const CallingParticipantList: FunctionComponent<CallingParticipantListProps> = ({
  callingRepository,
  conversation,
  isModerator,
  isSelfVerified,
  participants,
  handRaisedParticipants,
  showParticipants,
  showStats = false,
  onClose,
}: CallingParticipantListProps) => {
  const {translate} = useApplicationContext();
  const selfParticipant = participants.find(participant => {
    return participant.user.isMe;
  });
  const [, refresh] = useState(0);
  const [expanded, setExpanded] = useState<Participant | null>(null);
  useEffect(() => {
    if (!showStats) {
      return;
    }
    const subscriptions = participants.flatMap(participant => {
      return [
        participant.sharesScreen,
        participant.sharesCamera,
        participant.isAudioEstablished,
        participant.isMuted,
        participant.user.name,
      ].map(value => {
        return value.subscribe(
          () => {
            return refresh(revision => {
              return revision + 1;
            });
          },
          undefined,
          'change',
        );
      });
    });
    return () => {
      subscriptions.forEach(subscription => {
        subscription.dispose();
      });
    };
  }, [participants, showStats]);

  const getParticipantContext = (event: React.MouseEvent<HTMLDivElement>, participant: Participant): void => {
    event.preventDefault();

    const muteParticipant = {
      click: () => {
        return callingRepository.sendModeratorMute(conversation.qualifiedId, [participant]);
      },
      icon: Icon.MicOffIcon,
      identifier: `moderator-mute-participant`,
      isDisabled: participant.isMuted(),
      label: translate('moderatorMenuEntryMute'),
    };

    const muteOthers: ContextMenuEntry = {
      click: () => {
        callingRepository.sendModeratorMute(
          conversation.qualifiedId,
          participants.filter(participantCandidate => {
            return participantCandidate !== participant;
          }),
        );
      },
      icon: Icon.MicOffIcon,
      identifier: 'moderator-mute-others',
      label: translate('moderatorMenuEntryMuteAllOthers'),
    };

    const entries: ContextMenuEntry[] = [muteOthers].concat(!participant.user.isMe ? muteParticipant : []);
    showContextMenu({event, entries, identifier: 'participant-moderator-menu'});
  };

  return (
    <div
      className={cx('call-ui__participant-list__wrapper', {
        'call-ui__participant-list__wrapper--active': showParticipants,
      })}
      css={participantListWrapperStyles}
    >
      <FadingScrollbar className="call-ui__participant-list__container">
        <div css={headerStyles}>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            title={translate('videoCallOverlayParticipantsListCloseButton')}
          >
            <Icon.CloseIcon />
          </button>
        </div>
        {showStats && (
          <p css={[labelStyles, {borderBottom: '1px solid var(--border-color)', margin: 0}]}>
            {translateStatsLabel('Connection statistics')}
          </p>
        )}
        {showStats && selfParticipant !== undefined && <SelfConnectionStats participant={selfParticipant} />}
        {!showStats && handRaisedParticipants.length > 0 && (
          <>
            <p css={labelWithIconStyles}>
              {translate('videoCallOverlayParticipantsRaisedHandListLabel', {count: handRaisedParticipants.length})}
              <Tooltip body={translate('videoCallParticipantRaisedSortByTime')} data-uie-name="hand-sort-info">
                <Icon.InfoIcon />
              </Tooltip>
            </p>
            <ul className="call-ui__participant-list" data-uie-name="list-call-ui-participants">
              {handRaisedParticipants.map((participant, index, participantsArray) => {
                return (
                  <li key={participant.clientId} className="call-ui__participant-list__participant">
                    <CallParticipantsListItem
                      handRaisedAt={participant.handRaisedAt()}
                      key={participant.clientId}
                      callParticipant={participant}
                      isSelfVerified={isSelfVerified}
                      showContextMenu={isModerator === true}
                      onContextMenu={event => {
                        return getParticipantContext(event, participant);
                      }}
                      isLast={participantsArray.length === index}
                    />
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <p
          css={[
            labelStyles,
            showStats && {borderTop: '1px solid var(--border-color)', margin: 0, fontSize: 13, fontWeight: 600},
          ]}
        >
          {showStats
            ? translateStatsLabel('Participant statistics')
            : translate('videoCallOverlayParticipantsListLabel', {count: participants.length})}
        </p>
        <ul className="call-ui__participant-list" data-uie-name="list-call-ui-participants">
          {participants
            .slice()
            .toSorted((participantA, participantB) => {
              return showStats
                ? compareStatsParticipants(participantA, participantB)
                : sortUsersByPriority(participantA.user, participantB.user);
            })
            .map((participant, index, participantsArray) => {
              return (
                <li key={participant.clientId} className="call-ui__participant-list__participant">
                  {showStats ? (
                    <ParticipantStatsRow
                      participant={participant}
                      isSelfVerified={isSelfVerified}
                      expanded={expanded === participant}
                      onToggle={() => {
                        return setExpanded(current => {
                          return current === participant ? null : participant;
                        });
                      }}
                    />
                  ) : (
                    <>
                      <CallParticipantsListItem
                        key={participant.clientId}
                        callParticipant={participant}
                        isSelfVerified={isSelfVerified}
                        showContextMenu={isModerator === true}
                        onContextMenu={event => {
                          return getParticipantContext(event, participant);
                        }}
                        isLast={participantsArray.length === index}
                      />
                    </>
                  )}
                </li>
              );
            })}
        </ul>
      </FadingScrollbar>
    </div>
  );
};

/** Keep self first, then active screen, video and audio, alphabetically within each group. */
export const compareStatsParticipants = (first: Participant, second: Participant): number => {
  const selfRank = -1;
  const screenRank = 0;
  const videoRank = 1;
  const audioRank = 2;
  const otherRank = 3;
  const rank = (participant: Participant): number => {
    if (participant.user.isMe) {
      return selfRank;
    }
    if (participant.sharesScreen()) {
      return screenRank;
    }
    if (participant.sharesCamera()) {
      return videoRank;
    }
    if (participant.isAudioEstablished() && !participant.isMuted()) {
      return audioRank;
    }
    return otherRank;
  };
  const difference = rank(first) - rank(second);
  if (difference !== 0) {
    return difference;
  }
  return first.user.name().localeCompare(second.user.name(), undefined, {sensitivity: 'base'});
};

const ParticipantStatsRow = ({
  participant,
  expanded,
  onToggle,
  isSelfVerified,
}: {
  participant: Participant;
  isSelfVerified?: boolean;
  expanded: boolean;
  onToggle: () => void;
}): ReactNode => {
  const {networkStats, networkStatsHistory, sharesScreen, sharesCamera, isAudioEstablished, isMuted} =
    useKoSubscribableChildren(participant, [
      'networkStats',
      'networkStatsHistory',
      'sharesScreen',
      'sharesCamera',
      'isAudioEstablished',
      'isMuted',
    ]);
  const {name} = useKoSubscribableChildren(participant.user, ['name']);
  const id = useId();
  let mediaLabel = 'No active media';
  if (sharesScreen) {
    mediaLabel = 'Screenshare';
  } else if (sharesCamera) {
    mediaLabel = 'Video';
  } else if (isAudioEstablished && !isMuted) {
    mediaLabel = 'Audio';
  }
  return (
    <>
      <CallParticipantsListItem
        callParticipant={participant}
        showContextMenu={false}
        onContextMenu={noop}
        isSelfVerified={isSelfVerified}
        onToggle={onToggle}
        expanded={expanded}
        controlsId={id}
        subtitle={`${translateStatsLabel(mediaLabel)} · ${translateStatsLabel(participant.user.isMe ? 'Sending' : 'Receiving')}`}
      />
      <div id={id} hidden={!expanded}>
        {expanded && (
          <ParticipantNetworkStats
            name={name}
            isSelf={participant.user.isMe}
            sample={networkStats}
            history={networkStatsHistory}
            isScreensharing={sharesScreen}
            sections="media"
          />
        )}
      </div>
    </>
  );
};

const SelfConnectionStats = ({participant}: {participant: Participant}): ReactNode => {
  const {networkStats, networkStatsHistory} = useKoSubscribableChildren(participant, [
    'networkStats',
    'networkStatsHistory',
  ]);
  return (
    <ParticipantNetworkStats
      name={translateStatsLabel('My connection')}
      isSelf
      sample={networkStats}
      history={networkStatsHistory}
      sections="connection"
    />
  );
};
