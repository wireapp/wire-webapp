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

import type {CSSProperties} from 'react';

export const modalHeaderStyles: CSSProperties = {
  padding: '24px 24px 0',
  position: 'relative',
};

export const modalTitleStyles: CSSProperties = {
  fontSize: '20px',
  fontWeight: 600,
  margin: 0,
  textAlign: 'center',
};

export const modalCloseButtonStyles: CSSProperties = {
  background: 'none',
  border: 'none',
  borderRadius: '12px',
  cursor: 'pointer',
  height: '32px',
  padding: '8px 12px',
  position: 'absolute',
  right: '8px',
  top: '8px',
  width: '40px',
};

export const modalBodyStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
  padding: '16px 24px 24px',
};

export const textStyles: CSSProperties = {
  fontSize: '14px',
  lineHeight: '20px',
  margin: 0,
};

export const sectionTitleStyles: CSSProperties = {
  fontSize: '14px',
  fontWeight: 600,
  margin: 0,
};

export const errorStyles: CSSProperties = {
  ...textStyles,
  color: 'var(--danger-color)',
};

export const userListStyles: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  listStyle: 'none',
  margin: 0,
  maxHeight: '240px',
  overflowY: 'auto',
  padding: 0,
};

export const userRowStyles: CSSProperties = {
  alignItems: 'center',
  display: 'flex',
  gap: '8px',
  minHeight: '40px',
};

export const userNameStyles: CSSProperties = {
  flex: 1,
  fontSize: '14px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export const iconButtonStyles: CSSProperties = {
  background: 'none',
  border: 'none',
  borderRadius: '8px',
  cursor: 'pointer',
  padding: '8px',
};

export const checkboxStyles: CSSProperties = {
  accentColor: 'var(--accent-color)',
  flexShrink: 0,
  height: '18px',
  width: '18px',
};

export const searchInputStyles: CSSProperties = {
  border: '1px solid var(--border-color)',
  borderRadius: '12px',
  fontSize: '14px',
  height: '40px',
  padding: '0 12px',
  width: '100%',
};

export const buttonStyles: CSSProperties = {
  borderRadius: '16px',
  height: '48px',
  marginBottom: 0,
  width: '100%',
};
