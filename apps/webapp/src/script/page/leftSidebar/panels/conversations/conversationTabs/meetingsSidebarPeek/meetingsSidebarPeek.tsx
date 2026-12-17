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

import type {FunctionComponent, ReactElement, Ref} from 'react';

import type {CSSObject} from '@emotion/react';
import {maybe} from 'true-myth';
import {match} from 'ts-pattern';

import {
  accentRowStyles,
  earlierStyles,
  emptyStyles,
  errorStyles,
  headerStyles,
  headingStyles,
  liveLabelStyles,
  liveRowStyles,
  listStyles,
  moreStyles,
  linkButtonStyles,
  peekStyles,
  rowMetaStyles,
  rowStyles,
  rowTextStyles,
  rowTitleStyles,
  soonCountdownStyles,
  upcomingCountdownStyles,
} from './meetingsSidebarPeek.styles';
import type {MeetingsSidebarPeekRowText, MeetingsSidebarPeekText} from './meetingsSidebarPeek.types';

import {
  calendarIconStyles,
  leftStyles,
  metaStyles,
  titleStyles,
} from '../../../../../../components/meeting/meetingList/meetingListItemGroup/meetingListItem/meetingListItem.styles';
import {MeetingStatusView} from '../../../../../../components/meeting/meetingList/meetingListItemGroup/meetingListItem/meetingStatus/meetingStatusView';
import {MeetingTemporalStatuses} from '../../../../../../components/meeting/utils/meetingStatusUtil';
import {CalendarIcon} from '../../../../../../uiKit/dataDisplay/icon/calendarIcon';

export interface MeetingsSidebarPeekProps {
  readonly id: string;
  readonly text: MeetingsSidebarPeekText;
  readonly regionRef: Ref<HTMLDivElement>;
  readonly firstControlRef: Ref<HTMLButtonElement>;
  readonly onOpenMeetings: () => void;
  readonly onRefresh: () => void;
  readonly onJoin: (rowKey: string) => void;
}

const getRowStyles = (tone: MeetingsSidebarPeekRowText['tone']): readonly CSSObject[] => {
  return match(tone)
    .with('soon', (): readonly CSSObject[] => {
      return [rowStyles, accentRowStyles];
    })
    .with('upcoming', (): readonly CSSObject[] => {
      return [rowStyles];
    })
    .with('live', (): readonly CSSObject[] => {
      return [rowStyles, liveRowStyles];
    })
    .with('attending', (): readonly CSSObject[] => {
      return [rowStyles, accentRowStyles];
    })
    .exhaustive();
};

/** Today's meetings next to the Meetings sidebar entry, with Join on the meetings that are on. */
export const MeetingsSidebarPeek: FunctionComponent<MeetingsSidebarPeekProps> = ({
  id,
  text,
  regionRef,
  firstControlRef,
  onOpenMeetings,
  onRefresh,
  onJoin,
}: MeetingsSidebarPeekProps) => {
  const headingId = `${id}-heading`;

  const renderMeta = (row: MeetingsSidebarPeekRowText): ReactElement => {
    if (row.tone !== 'live') {
      return <div css={metaStyles}>{row.timeRange}</div>;
    }

    return (
      <div css={[metaStyles, rowMetaStyles]}>
        <span css={liveLabelStyles}>{text.live}</span>
        <span aria-hidden="true">·</span>
        <span>{row.timeRange}</span>
      </div>
    );
  };

  const renderAction = (row: MeetingsSidebarPeekRowText, titleId: string): ReactElement => {
    return match(row)
      .with({tone: 'soon'}, {tone: 'upcoming'}, ({tone, countdown}): ReactElement => {
        return (
          <span
            css={tone === 'soon' ? soonCountdownStyles : upcomingCountdownStyles}
            data-uie-name="meetings-peek-countdown"
          >
            {countdown}
          </span>
        );
      })
      .with({tone: 'live'}, {tone: 'attending'}, ({key, tone}): ReactElement => {
        return (
          <MeetingStatusView
            temporalStatus={MeetingTemporalStatuses.ON_GOING}
            joinMeeting={() => {
              onJoin(key);
            }}
            isJoinDisabled={false}
            isCallActive={tone === 'attending'}
            joinDescribedBy={titleId}
            joinLabel={text.join}
            participatingLabel={text.participating}
          />
        );
      })
      .exhaustive();
  };

  return (
    <div
      ref={regionRef}
      id={id}
      role="region"
      aria-label={text.label}
      tabIndex={-1}
      css={peekStyles}
      data-uie-name="meetings-peek"
    >
      <div css={headerStyles}>
        <h3 id={headingId} css={headingStyles}>
          {text.heading}
        </h3>
        <button
          ref={firstControlRef}
          type="button"
          css={linkButtonStyles}
          onClick={onOpenMeetings}
          data-uie-name="meetings-peek-open"
        >
          {text.openMeetings}
        </button>
      </div>

      {maybe.isJust(text.loadError) ? (
        <div css={errorStyles} data-uie-name="meetings-peek-error">
          <span>{text.loadError.value.message}</span>
          <button type="button" css={linkButtonStyles} onClick={onRefresh} data-uie-name="meetings-peek-refresh">
            {text.loadError.value.refresh}
          </button>
        </div>
      ) : (
        <>
          {maybe.isJust(text.empty) && (
            <div css={emptyStyles} data-uie-name="meetings-peek-empty">
              {text.empty.value}
            </div>
          )}

          {maybe.isJust(text.earlier) && (
            <div css={earlierStyles} data-uie-name="meetings-peek-earlier">
              {text.earlier.value}
            </div>
          )}

          {text.rows.length > 0 && (
            <ul css={listStyles}>
              {text.rows.map((row, index) => {
                const titleId = `${id}-title-${index}`;

                return (
                  <li
                    key={row.key}
                    css={getRowStyles(row.tone)}
                    data-uie-name="meetings-peek-row"
                    data-uie-value={row.tone}
                  >
                    <div css={[leftStyles, rowTextStyles]}>
                      <div css={calendarIconStyles}>
                        <CalendarIcon />
                      </div>
                      <div css={rowTextStyles}>
                        <div id={titleId} css={[titleStyles, rowTitleStyles]}>
                          {row.title}
                        </div>
                        {renderMeta(row)}
                      </div>
                    </div>
                    {renderAction(row, titleId)}
                  </li>
                );
              })}
            </ul>
          )}

          {maybe.isJust(text.more) && (
            <div css={moreStyles}>
              <button type="button" css={linkButtonStyles} onClick={onOpenMeetings} data-uie-name="meetings-peek-more">
                {text.more.value}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
