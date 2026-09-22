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

import {useState, type FunctionComponent, type ReactNode} from 'react';

import {bodyCss, contentContainerCss, leftSectionCss, whiteFontCss} from './layout.styles';
import {WavesPattern} from './wavesPattern';

import {Config} from '../../config';
import {useApplicationContext} from '../../page/rootProvider';
import {COLOR_V2} from '../../uiKit/identity/colorsV2/colorsV2';
import {Logo} from '../../uiKit/identity/logo/logo';
import {FlexBox} from '../../uiKit/layout/flexBox/flexBox';
import {Link} from '../../uiKit/typography/link/link';
import {Bold, Text} from '../../uiKit/typography/text/text';

export const Layout: FunctionComponent<{children: ReactNode}> = ({children}: {children: ReactNode}) => {
  const {translate} = useApplicationContext();
  const [loginLogoUnavailable, setLoginLogoUnavailable] = useState(false);
  return (
    <FlexBox css={bodyCss}>
      <div css={leftSectionCss}>
        {loginLogoUnavailable ? (
          <Logo color={COLOR_V2.WHITE} scale={1.9} ariaLabel={translate('accessibility.logo.wire')} />
        ) : (
          <img
            src={`${Config.getConfig().APP_BASE}/image/logo/login.svg`}
            alt={translate('accessibility.logo.wire')}
            css={{width: 'auto', height: '34px'}}
            data-uie-name="ui-login-logo"
            onError={() => setLoginLogoUnavailable(true)}
          />
        )}
        <div css={{margin: '4rem 0'}}>
          <Text bold css={whiteFontCss} fontSize="1.5rem">
            {translate('layoutSidebarHeader')}
          </Text>
          <br />
          <div css={{marginTop: '0.5rem'}}>
            <Text css={{...whiteFontCss, lineHeight: '1.5rem'}}>{translate('layoutSidebarContent')}</Text>
            <br />
            <Link href={Config.getConfig().URL.WEBSITE_BASE} target="_blank" rel="noopener noreferrer">
              <Bold css={{...whiteFontCss, textDecoration: 'underline'}}> {translate('layoutSidebarLink')}</Bold>
            </Link>
          </div>
        </div>
        <span aria-hidden="true">
          <WavesPattern />
        </span>
      </div>

      <div css={contentContainerCss}>{children}</div>
    </FlexBox>
  );
};
