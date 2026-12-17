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

import type {CSSObject} from '@emotion/react';
import {match} from 'ts-pattern';

import type {MeetingsSidebarPill} from './meetingsSidebarTab.types';

const collapsedRail = '.conversations-sidebar-items[data-is-collapsed="true"]';
const collapsedSidebar = `${collapsedRail} &`;
const expandedSidebar = '.conversations-sidebar-items[data-is-collapsed="false"] &';
const activeTab = '.conversations-sidebar-btn.active &';
const activeExpandedTab = '.conversations-sidebar-items[data-is-collapsed="false"] .conversations-sidebar-btn.active &';

/** Shape shared by every pill: the transparent border keeps outlined and filled pills one size. */
export const pillShape: CSSObject = {
  display: 'inline-flex',
  flexShrink: 0,
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
  border: '1px solid transparent',
  fontVariantNumeric: 'tabular-nums',
  fontWeight: 'var(--font-weight-semibold)',
  letterSpacing: 0,
  lineHeight: 1,
  whiteSpace: 'nowrap',
};

/** Outlined accent pill: a meeting starts within the countdown window. */
export const soonPillColors: CSSObject = {
  borderColor: 'var(--accent-color)',
  backgroundColor: 'var(--app-bg-secondary)',
  color: 'var(--accent-color)',
};

/** Quiet pill: the count of meetings left today, and later starts in the peek. */
export const neutralPillColors: CSSObject = {
  backgroundColor: 'var(--gray-40)',
  color: 'var(--main-color)',
  'body.theme-dark &': {
    backgroundColor: 'var(--gray-90)',
  },
};

const livePillColors: CSSObject = {
  gap: '3px',
  backgroundColor: 'var(--success-color)',
  color: 'var(--app-bg-secondary)',
  '&::before': {
    width: '5px',
    height: '5px',
    borderRadius: '50%',
    backgroundColor: 'currentColor',
    content: '""',
  },
};

const pillColors = (pill: MeetingsSidebarPill): CSSObject => {
  return match(pill.kind)
    .with('soon', (): CSSObject => {
      return soonPillColors;
    })
    .with('live', (): CSSObject => {
      return livePillColors;
    })
    .exhaustive();
};

const selectedRowChipColors = (color: string): CSSObject => {
  return {
    [activeExpandedTab]: {
      borderColor: 'transparent',
      backgroundColor: 'var(--app-bg-secondary)',
      color,
    },
  };
};

const selectedRowPillColor = (pill: MeetingsSidebarPill): string => {
  return match(pill.kind)
    .with('soon', (): string => {
      return 'var(--accent-color)';
    })
    .with('live', (): string => {
      return 'var(--success-color)';
    })
    .exhaustive();
};

const railFontSize = '0.625rem';

export const meetingsTabStyles: CSSObject = {
  textAlign: 'start',
  [collapsedSidebar]: {
    flexDirection: 'column',
    justifyContent: 'flex-start',
    gap: '2px',
    width: 'calc(100% + 18px)',
    padding: 0,
    marginBottom: 0,
    marginInline: '-9px',
    contain: 'inline-size',
    '&, &:hover, &:focus-visible, &.active': {
      backgroundColor: 'transparent',
    },
    '&:focus-visible': {
      outlineOffset: '1px',
    },
  },
  [expandedSidebar]: {
    marginBottom: '16px',
  },
};

export const plateStyles: CSSObject = {
  position: 'relative',
  display: 'flex',
  flexShrink: 0,
  alignItems: 'center',
  justifyContent: 'center',
  [collapsedSidebar]: {
    width: '38px',
    height: '32px',
    borderRadius: '6px',
  },
  '@media (prefers-reduced-motion: no-preference)': {
    [collapsedSidebar]: {
      transition: 'background-color 0.15s ease-in-out',
    },
  },
  [`${collapsedRail} .conversations-sidebar-btn:hover &, ${collapsedRail} .conversations-sidebar-btn:focus-visible &`]:
    {
      backgroundColor: 'var(--app-bg-secondary)',
    },
  [`${collapsedRail} .conversations-sidebar-btn.active &`]: {
    backgroundColor: 'var(--list-item-selected-bg)',
  },
  [`${collapsedRail} && > svg`]: {
    width: '22px',
    height: '15px',
  },
};

export const labelStyles: CSSObject = {
  display: 'flex',
  minWidth: 0,
  flex: 1,
  alignItems: 'center',
  gap: '4px',
};

export const labelTextStyles: CSSObject = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

export const rowTrailingStyles: CSSObject = {
  display: 'flex',
  flexShrink: 0,
  alignItems: 'center',
  gap: '4px',
  marginLeft: 'auto',
  [collapsedSidebar]: {display: 'none'},
};

const rowChipShape: CSSObject = {
  ...pillShape,
  height: '16px',
  minWidth: '16px',
  padding: '0 4px',
  borderRadius: '8px',
  fontSize: 'var(--font-size-xsmall)',
};

export const rowCountStyles: CSSObject = {
  ...rowChipShape,
  ...neutralPillColors,
  ...selectedRowChipColors('var(--accent-color)'),
};

export const rowPillStyles = (pill: MeetingsSidebarPill): CSSObject => {
  return {
    ...rowChipShape,
    ...pillColors(pill),
    ...selectedRowChipColors(selectedRowPillColor(pill)),
  };
};

export const railSlotStyles: CSSObject = {
  display: 'flex',
  height: '14px',
  flexShrink: 0,
  alignItems: 'center',
  justifyContent: 'center',
  [expandedSidebar]: {display: 'none'},
};

export const railLabelStyles: CSSObject = {
  color: 'var(--base-secondary-text)',
  fontWeight: 'var(--font-weight-medium)',
  letterSpacing: 0,
  lineHeight: '14px',
  whiteSpace: 'nowrap',
  fontSize: railFontSize,
};

export const railPillStyles = (pill: MeetingsSidebarPill): CSSObject => {
  return {
    ...pillShape,
    ...pillColors(pill),
    maxWidth: '100%',
    minWidth: 0,
    height: '14px',
    padding: '0 4px',
    borderRadius: '7px',
    overflow: 'hidden',
    fontSize: railFontSize,
  };
};

export const pillTextStyles: CSSObject = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

export const railCountStyles: CSSObject = {
  ...pillShape,
  ...neutralPillColors,
  position: 'absolute',
  top: '-3px',
  left: '26px',
  height: '12px',
  minWidth: '8px',
  padding: '0 2px',
  boxSizing: 'content-box',
  border: '2px solid var(--sidebar-bg)',
  borderRadius: '8px',
  fontSize: railFontSize,
  fontWeight: 'var(--font-weight-bold)',
  [expandedSidebar]: {display: 'none'},
  [activeTab]: {
    backgroundColor: 'var(--app-bg-secondary)',
    color: 'var(--accent-color)',
  },
};
