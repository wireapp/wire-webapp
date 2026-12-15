/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {CSSProperties, type FunctionComponent} from 'react';
import * as React from 'react';

import {CSSObject} from '@emotion/react';
import Color from 'color';
import {noop} from 'noop-esm';

import {OverlayBackgroundProps, OverlayWrapper, overlayBackgroundStyle} from './overlay';

import {CloseIcon} from '../../dataDisplay/icon/closeIcon';
import {SVGIconProps} from '../../dataDisplay/icon/svgIcon';
import {COLOR} from '../../identity/colors/colors';
import type {Theme} from '../../identity/theme/theme';
import {QueryKeys, media} from '../../utils/mediaQueries';
import {filterProps} from '../../utils/util';

const modalBackgroundOpacity = 0.04;
const modalBorderOpacity = 0.08;
const modalPrimaryButtonBlackMix = 0.16;

export interface ModalBodyProps<T = HTMLDivElement> extends React.HTMLProps<T> {
  fullscreen?: boolean;
}

const modalBodyStyle: <T>(theme: Theme, props: ModalBodyProps<T>) => CSSObject = (theme, {fullscreen = false}) => {
  return {
    alignItems: 'center',
    backgroundColor: theme.general.backgroundColor,
    borderRadius: fullscreen ? 0 : '8px',
    bottom: fullscreen ? 0 : undefined,
    boxShadow: fullscreen ? 'none' : '0 16px 64px 0 rgba(0, 0, 0, 0.16)',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: fullscreen ? 'center' : 'space-between',
    left: fullscreen ? 0 : undefined,
    margin: 'auto',
    position: fullscreen ? 'fixed' : 'relative',
    right: fullscreen ? 0 : undefined,
    top: fullscreen ? 0 : undefined,
    transform: 'translate3d(0, 0, 0)',
    zIndex: 9999,
    [media[QueryKeys.TABLET_DOWN]]: {
      width: fullscreen ? 'initial' : '100%',
    },
  };
};

const filterModalBodyProps = (props: ModalBodyProps): Object => {
  return filterProps(props, ['fullscreen']);
};

const ModalBody: FunctionComponent<ModalBodyProps> = props => {
  return (
    <div
      css={(theme: Theme) => {
        return modalBodyStyle(theme, props);
      }}
      {...filterModalBodyProps(props)}
    />
  );
};

const ModalClose: FunctionComponent<SVGIconProps<SVGSVGElement>> = props => {
  return (
    <CloseIcon
      width={16}
      height={16}
      css={{
        alignItems: 'center',
        cursor: 'pointer',
        display: 'flex',
        justifyContent: 'center',
        position: 'absolute',
        right: 16,
        top: 16,
      }}
      {...props}
    />
  );
};

const ModalContent: React.FC<React.HTMLProps<HTMLDivElement>> = props => {
  return (
    <div
      css={{
        maxWidth: '100%',
        overflowY: 'auto',
        padding: '40px',
      }}
      {...props}
    />
  );
};

const modalBackgroundStyle: CSSObject = {
  ...overlayBackgroundStyle,
  backgroundColor: 'rgba(50, 54, 57, 0.4)',
};

const ModalBackground: FunctionComponent<OverlayBackgroundProps> = props => {
  return <div css={modalBackgroundStyle} {...props} />;
};

export interface ModalActionItem {
  bold?: boolean;
  dataUieName?: string;
  onClick: (event: React.MouseEvent<HTMLElement>) => void;
  title: string;
}

interface ModalActions {
  actions?: ModalActionItem[];
}

const modalActionsWrapperStyles: () => CSSObject = () => {
  return {
    borderTop: `1px solid ${COLOR.GRAY_LIGHTEN_72}`,
    bottom: 0,
    display: 'flex',
    div: {
      '&:hover': {
        backgroundColor: COLOR.opaque(COLOR.GRAY_DARKEN_72, modalBackgroundOpacity),
      },
      '&:active': {
        backgroundColor: COLOR.opaque(COLOR.GRAY_DARKEN_72, modalBorderOpacity),
      },
      borderRight: `1px solid ${COLOR.GRAY_LIGHTEN_72}`,
    },
    'div:first-child': {
      borderBottomLeftRadius: 8,
    },
    'div:last-child': {
      borderBottomRightRadius: 8,
      borderRight: 0,
    },
    position: 'absolute',
    width: '100%',
  };
};

const modalActionStyles: ({bold}: {bold: boolean}) => CSSObject = ({bold}) => {
  return {
    '&:hover': {
      color: Color(COLOR.BLUE).mix(Color(COLOR.BLACK), modalPrimaryButtonBlackMix).toString(),
    },
    color: COLOR.BLUE,
    cursor: 'pointer',
    display: 'flex',
    flex: 1,
    fontWeight: bold ? 'bold' : 'normal',
    justifyContent: 'center',
    padding: '8px 0',
  };
};

const ModalActions: React.FC<ModalActions> = ({actions = []}) => {
  return (
    <div css={modalActionsWrapperStyles()}>
      {actions.map(action => {
        return (
          <div
            key={action.title}
            role="button"
            tabIndex={0}
            onClick={action.onClick}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                action.onClick(event as unknown as React.MouseEvent<HTMLElement>);
              }
            }}
            css={modalActionStyles({bold: action.bold ?? false})}
            data-uie-name={action.dataUieName}
          >
            {action.title}
          </div>
        );
      })}
    </div>
  );
};

interface ModalProps {
  actions?: ModalActionItem[];
  bodyStyle?: CSSProperties;
  fullscreen?: boolean;
  onBackgroundClick?: () => void;
  onClose?: () => void;
}

export const Modal: React.FC<ModalProps & React.HTMLProps<HTMLDivElement>> = ({
  actions = [],
  children,
  bodyStyle,
  fullscreen = false,
  onClose = noop,
  onBackgroundClick = noop,
  ...props
}) => {
  return (
    <OverlayWrapper {...props} data-uie-name="modal">
      <ModalBody fullscreen={fullscreen} style={bodyStyle} role="dialog">
        <ModalContent>{children}</ModalContent>
        {onClose !== noop && <ModalClose onClick={onClose} data-uie-name="do-close" />}
        {actions.length > 0 && <ModalActions actions={actions} data-uie-name="modal-actions" />}
      </ModalBody>
      {!fullscreen && (
        <ModalBackground
          onClick={onBackgroundClick === noop ? onClose : onBackgroundClick}
          data-uie-name="modal-background"
        />
      )}
    </OverlayWrapper>
  );
};
