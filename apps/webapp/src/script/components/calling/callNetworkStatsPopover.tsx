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

import {useEffect, useId, useState, type ReactNode} from 'react';

import {isUndefined} from '@sindresorhus/is';
import {UNSAFE_PortalProvider} from 'react-aria';
import {Button, Dialog, DialogTrigger, Popover} from 'react-aria-components';
import {createPortal} from 'react-dom';

import {QUALITY} from '@wireapp/avs';

import {
  connectionStatsTrigger,
  connectionStatsPopover,
  connectionStatsDetailsButton,
  connectionStatsTextAction,
} from './callNetworkStatsPopover.styles';
import {createCallNetworkStatsReport, downloadCallNetworkStatsReport} from './callNetworkStatsReport';
import {callSecurityExplainerCloseStyles} from './callSecurityLine/callSecurityLine.styles';
import {
  ParticipantNetworkStats,
  networkQualityStatus,
  translateStatsLabel,
  useNetworkStatsSettings,
} from './participantNetworkStats';
import {useWindow} from './useWindow';

import {DEFAULT_NETWORK_QUALITY_INTERVAL} from '../../repositories/calling/networkQualityInterval';
import {
  compareStatsParticipants,
  type NetworkStatsViewParticipant,
} from '../../repositories/calling/networkStatsSource';
import {ChevronDownIcon} from '../../uiKit/dataDisplay/icon/chevronDownIcon';
import {CloseIcon} from '../../uiKit/dataDisplay/icon/closeIcon';
import {
  SignalStrengthIcon,
  SIGNAL_STRENGTH_LEVELS,
  type SignalStrengthLevel,
} from '../../uiKit/dataDisplay/icon/signalStrengthIcon';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {translate} from '../../util/localizerUtil/translate';
import type {TranslationKey} from '../../util/localizerUtil/translationTypes';

const descriptions: Record<number, {title: TranslationKey; body: TranslationKey}> = {
  [QUALITY.NORMAL]: {title: 'videoCallStatsConnectionGoodTitle', body: 'videoCallStatsConnectionGoodBody'},
  [QUALITY.MEDIUM]: {title: 'videoCallStatsConnectionFairTitle', body: 'videoCallStatsConnectionImpairedBody'},
  [QUALITY.POOR]: {title: 'videoCallStatsConnectionPoorTitle', body: 'videoCallStatsConnectionImpairedBody'},
  [QUALITY.NETWORK_PROBLEM]: {
    title: 'videoCallStatsConnectionProblemTitle',
    body: 'videoCallStatsConnectionProblemBody',
  },
  [QUALITY.RECONNECTING]: {
    title: 'videoCallStatsConnectionReconnectingTitle',
    body: 'videoCallStatsConnectionReconnectingBody',
  },
};

export const CallNetworkStatsPopover = <T extends NetworkStatsViewParticipant>({
  selfParticipant,
  renderParticipant,
  downloadReport,
  participants,
  isOpen,
  onOpenChange,
  onDetailsOpenChange: setDetailsVisible,
  detailsContainer,
  detailsVisible: detailsOpen,
  isSelfAudioMuted = false,
}: {
  selfParticipant: T;
  renderParticipant: (participant: T, expanded: boolean, onToggle: () => void) => ReactNode;
  downloadReport: (blob: Blob, filename: string, mimeType?: string) => unknown;
  participants: T[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onDetailsOpenChange: (open: boolean) => void;
  detailsContainer?: HTMLElement | null;
  detailsVisible: boolean;
  isSelfAudioMuted?: boolean;
}): ReactNode => {
  const callWindow = useWindow();
  const {networkStats, networkStatsHistory, sharesScreen} = useKoSubscribableChildren(selfParticipant, [
    'networkStats',
    'networkStatsHistory',
    'sharesScreen',
  ]);
  const {
    connectionQualityEnabled,
    intervalSeconds,
    showOnTiles,
    onShowOnTilesChange,
    requestedParticipant,
    onParticipantRequest,
  } = useNetworkStatsSettings();
  const [expanded, setExpanded] = useState<T | null>(null);
  const selfDetailsId = useId();
  const [reportFailed, setReportFailed] = useState(false);
  const [, refreshOrder] = useState(0);
  const hasValidQuality =
    !isUndefined(networkStats) && networkStats.quality !== null && !isUndefined(descriptions[networkStats.quality]);
  const [hasReceivedSample, setHasReceivedSample] = useState(hasValidQuality);
  const [sampleBeforePause, setSampleBeforePause] = useState<typeof networkStats>();
  useEffect(() => {
    if (intervalSeconds === 0) {
      setHasReceivedSample(false);
      setSampleBeforePause(networkStats);
    } else if (hasValidQuality && networkStats !== sampleBeforePause) {
      setHasReceivedSample(true);
    }
  }, [intervalSeconds, networkStats, sampleBeforePause, hasValidQuality]);
  const displayedQuality = hasReceivedSample ? networkStats?.quality : QUALITY.NORMAL;
  const status = networkQualityStatus(intervalSeconds === 0 ? null : displayedQuality);
  let statusLabel = status.label === 'Unknown' ? '' : translateStatsLabel(status.label);
  if (intervalSeconds === 0) {
    statusLabel = translateStatsLabel('Off');
  }
  const description =
    intervalSeconds === 0
      ? ({title: 'videoCallStatsConnectionOffTitle', body: 'videoCallStatsConnectionOffBody'} as const)
      : (descriptions[networkStats?.quality ?? 0] ??
        ({title: 'videoCallStatsConnectionUnknownTitle', body: 'videoCallStatsWaiting'} as const));
  const levels: Partial<Record<number, SignalStrengthLevel>> = {
    [QUALITY.NORMAL]: SIGNAL_STRENGTH_LEVELS.high,
    [QUALITY.MEDIUM]: SIGNAL_STRENGTH_LEVELS.medium,
    [QUALITY.POOR]: SIGNAL_STRENGTH_LEVELS.low,
  };
  const signalLevel =
    intervalSeconds === 0
      ? SIGNAL_STRENGTH_LEVELS.none
      : (levels[displayedQuality ?? 0] ?? SIGNAL_STRENGTH_LEVELS.none);
  const peers = participants.filter(participant => {
    const sample = participant.networkStats();
    return (
      participant !== selfParticipant && !isUndefined(sample) && (sample.audio.length > 0 || sample.video.length > 0)
    );
  });
  useEffect(() => {
    if (requestedParticipant == null) {
      return;
    }
    const participant = participants.find(candidate => {
      return candidate === requestedParticipant;
    });
    if (!isUndefined(participant) && participant !== selfParticipant) {
      setExpanded(participant);
      setDetailsVisible(true);
      onOpenChange(false);
    }
    onParticipantRequest?.(null);
  }, [requestedParticipant, onParticipantRequest, participants, selfParticipant, onOpenChange, setDetailsVisible]);
  useEffect(() => {
    if (!detailsOpen) {
      return;
    }
    const subscriptions = participants.flatMap(participant => {
      return [
        participant.networkStats,
        participant.sharesScreen,
        participant.sharesCamera,
        participant.isAudioEstablished,
        participant.isMuted,
        participant.user.name,
      ].map(value => {
        return value.subscribe(
          () => {
            refreshOrder(revision => {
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
  }, [participants, detailsOpen]);

  return (
    <UNSAFE_PortalProvider
      getContainer={() => {
        return callWindow.document.body;
      }}
    >
      <DialogTrigger
        isOpen={isOpen}
        onOpenChange={open => {
          if (!open) {
            setExpanded(null);
          }
          onOpenChange(open);
        }}
      >
        <Button
          css={connectionStatsTrigger}
          aria-label={
            statusLabel !== ''
              ? `${translateStatsLabel('Connection statistics')}: ${statusLabel}`
              : translateStatsLabel('Connection statistics')
          }
          data-uie-name="call-connection-quality"
        >
          <SignalStrengthIcon width={14} height={14} level={signalLevel} color={status.color} />
          {statusLabel !== '' && <span>{statusLabel}</span>}
        </Button>
        <Popover css={connectionStatsPopover} placement="bottom" offset={8} isNonModal>
          <Dialog aria-label={translateStatsLabel('Connection statistics')} css={{outline: 'none'}}>
            <header
              css={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                padding: '16px 16px 0',
                gap: 12,
              }}
            >
              <div css={{flex: 1}}>
                <h2 css={{margin: 0, fontSize: 14, fontWeight: 600, lineHeight: '20px'}}>
                  {translate(description.title)}
                </h2>
                <p css={{margin: '4px 0 0', fontSize: 13, lineHeight: '19px', color: 'var(--foreground-fade-56)'}}>
                  {translate(description.body)}
                </p>
              </div>
              <Button slot="close" aria-label={translate('modalCloseButton')} css={callSecurityExplainerCloseStyles}>
                <CloseIcon width={12} height={12} color="var(--foreground-fade-56)" aria-hidden="true" />
              </Button>
            </header>
            <ParticipantNetworkStats
              name={translateStatsLabel('My connection')}
              isSelf
              sample={networkStats}
              history={networkStatsHistory}
              sections="connection"
              connectionSummary
            />
            <div css={{display: 'flex', justifyContent: 'flex-end', padding: '0 16px 12px'}}>
              <button
                type="button"
                css={connectionStatsTextAction}
                onClick={() => {
                  onOpenChange(false);
                  setDetailsVisible(true);
                }}
              >
                {translate('redirectShowDetails')}
              </button>
            </div>
            {connectionQualityEnabled === true && (
              <footer css={{display: 'flex', flexWrap: 'wrap', gap: 8, padding: '8px 16px 16px'}}>
                <button
                  type="button"
                  css={[connectionStatsDetailsButton, {width: 'auto', justifyContent: 'center'}]}
                  onClick={() => {
                    try {
                      downloadCallNetworkStatsReport(
                        createCallNetworkStatsReport({
                          participants,
                          selfParticipant,
                          intervalSeconds: intervalSeconds ?? DEFAULT_NETWORK_QUALITY_INTERVAL,
                        }),
                        downloadReport,
                      );
                      setReportFailed(false);
                    } catch {
                      setReportFailed(true);
                    }
                  }}
                >
                  {translate('videoCallStatsReport')}
                </button>
                <button
                  type="button"
                  css={[connectionStatsTextAction, {marginLeft: 'auto', textAlign: 'right'}]}
                  aria-pressed={showOnTiles === true}
                  onClick={() => {
                    onShowOnTilesChange?.(showOnTiles !== true);
                  }}
                >
                  {translate(showOnTiles === true ? 'videoCallStatsHideOnTiles' : 'videoCallStatsShowOnTiles')}
                </button>
                {reportFailed && (
                  <p role="alert" css={{width: '100%', margin: 0}}>
                    {translate('videoCallStatsReportError')}
                  </p>
                )}
              </footer>
            )}
          </Dialog>
        </Popover>
      </DialogTrigger>
      {detailsOpen &&
        createPortal(
          <aside
            aria-label={translateStatsLabel('Connection statistics')}
            css={{
              width: 360,
              maxWidth: '100vw',
              flexShrink: 0,
              overflowY: 'auto',
              background: 'var(--dropdown-menu-bg)',
              color: 'var(--main-color)',
              borderLeft: '1px solid var(--separator-color)',
            }}
          >
            <header
              css={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '16px 16px 13px',
              }}
            >
              <h2 css={{margin: 0, fontSize: 16, fontWeight: 600}}>{translate('videoCallStatsYourConnectionStats')}</h2>
              <button
                type="button"
                aria-label={translate('modalCloseButton')}
                css={callSecurityExplainerCloseStyles}
                onClick={() => {
                  return setDetailsVisible(false);
                }}
              >
                <CloseIcon width={12} height={12} color="var(--foreground-fade-56)" />
              </button>
            </header>
            <ParticipantNetworkStats
              name={translateStatsLabel('My connection')}
              isSelf
              sections="settings"
              compactSettings
            />
            <div css={{padding: '0 16px 4px'}}>
              <a
                href="https://support.wire.com/hc/en-us/articles/34087740781213-Check-network-quality"
                target="_blank"
                rel="nofollow noopener noreferrer"
                css={connectionStatsTextAction}
              >
                {translate('videoCallStatsInfo')}
              </a>
            </div>
            <ParticipantNetworkStats
              name={translateStatsLabel('My connection')}
              isSelf
              sample={networkStats}
              history={networkStatsHistory}
              sections="connection"
              connectionSummary
            />
            <h3 css={{margin: 0, padding: '5px 16px 0', fontSize: 13}}>
              <button
                type="button"
                aria-expanded={expanded === selfParticipant}
                aria-controls={selfDetailsId}
                css={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  width: '100%',
                  padding: '12px 0',
                  border: 0,
                  background: 'transparent',
                  color: 'var(--main-color)',
                  font: 'inherit',
                  cursor: 'pointer',
                  textAlign: 'left',
                  '&:focus-visible': {outline: '2px solid var(--accent-color)', outlineOffset: 2},
                }}
                onClick={() => {
                  setExpanded(current => {
                    return current === selfParticipant ? null : selfParticipant;
                  });
                }}
              >
                {translate('videoCallStatsYourSending')}
                <ChevronDownIcon
                  width={12}
                  height={12}
                  color="currentColor"
                  aria-hidden="true"
                  css={{flexShrink: 0, transform: expanded === selfParticipant ? 'rotate(180deg)' : undefined}}
                />
              </button>
            </h3>
            <div id={selfDetailsId} hidden={expanded !== selfParticipant}>
              {expanded === selfParticipant && (
                <ParticipantNetworkStats
                  name={translateStatsLabel('My connection')}
                  isSelf
                  sample={networkStats}
                  history={networkStatsHistory}
                  isScreensharing={sharesScreen}
                  sections="media"
                  isAudioMuted={isSelfAudioMuted}
                />
              )}
            </div>
            <h3 css={{margin: 0, padding: '12px 16px', fontSize: 13, borderTop: '1px solid var(--separator-color)'}}>
              {translate('videoCallStatsYourReceiving')}
            </h3>
            <div>
              <ul
                aria-label={translate('videoCallStatsYourReceiving')}
                css={{listStyle: 'none', margin: 0, padding: 0}}
              >
                {peers.toSorted(compareStatsParticipants).map(participant => {
                  return (
                    <li key={`${participant.user.qualifiedId.domain}:${participant.user.id}:${participant.clientId}`}>
                      {renderParticipant(participant, expanded === participant, () => {
                        setExpanded(current => {
                          return current === participant ? null : participant;
                        });
                      })}
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>,
          detailsContainer ?? callWindow.document.body,
        )}
    </UNSAFE_PortalProvider>
  );
};
