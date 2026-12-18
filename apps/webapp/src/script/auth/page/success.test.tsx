/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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
import '@testing-library/jest-dom/vitest';

import './../../util/test/mock/wireEnvMock';

import '../../../../test/vitest/reactCleanupTestSetup';
import './../../../../test/vitest/reactActTestSetup';

import {afterEach, beforeEach, describe, expect, it, type MockInstance, vi} from 'vitest';
import type {ReactElement} from 'react';

import {fireEvent, render, type RenderResult} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import {HashRouter} from 'react-router';

import {Success} from './success';

import {initialRootState} from '../module/reducer';
import {mockStoreFactory} from '../util/test/mockStoreFactory';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';
import en from '../../../i18n/en-US.json';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {setStrings, translate} from '../../util/localizerUtil/translate';
import * as trackingUtil from '../util/trackingUtil';
import * as urlUtil from '../util/urlUtil';
import * as browserLocationModule from '../../navigation/browserLocation';

describe('Success', () => {
  let replaceLocationMock: MockInstance<typeof browserLocationModule.replaceBrowserLocation>;

  beforeEach(() => {
    vi.spyOn(trackingUtil, 'trackTelemetryPageView').mockImplementation(vi.fn());
    vi.spyOn(trackingUtil, 'resetTelemetrySession').mockImplementation(vi.fn());
    vi.spyOn(urlUtil, 'pathWithParams').mockImplementation((url: string) => {
      return url;
    });
    replaceLocationMock = vi.spyOn(browserLocationModule, 'replaceBrowserLocation').mockImplementation(() => {
      return undefined;
    });
  });

  afterEach(() => {
    replaceLocationMock.mockRestore();
    vi.clearAllMocks();
  });

  const renderComponent = (component: ReactElement): RenderResult => {
    const store = mockStoreFactory()(initialRootState);
    setStrings({en});

    return render(component, {
      wrapper: ({children}) => {
        return (
          <HashRouter>
            <ThemeProvider>
              {createRootProviderWrapperForTest(createRootContextValueForTest({translate}))({
                children: (
                  <Provider store={store}>
                    <IntlProvider locale="en" messages={en}>
                      {children}
                    </IntlProvider>
                  </Provider>
                ),
              })}
            </ThemeProvider>
          </HashRouter>
        );
      },
    });
  };

  it('renders all expected elements', () => {
    const {getByText} = renderComponent(<Success />);
    expect(getByText('Great, your personal account is set up. Now you can connect with people.')).toBeInTheDocument();
    expect(getByText('What do you want to do next?')).toBeInTheDocument();
    expect(getByText('Download Wire')).toBeInTheDocument();
    expect(getByText('Open Wire for web')).toBeInTheDocument();
  });

  it('calls telemetry tracking and reset on mount', () => {
    renderComponent(<Success />);
    expect(trackingUtil.trackTelemetryPageView).toHaveBeenCalledWith(trackingUtil.PageView.ACCOUNT_COMPLETION_SCREEN_4);
    expect(trackingUtil.resetTelemetrySession).toHaveBeenCalled();
  });

  it('navigates to download url when download button is clicked', () => {
    const {getAllByText} = renderComponent(<Success />);
    const downloadButton = getAllByText('Download Wire')[0];
    fireEvent.click(downloadButton);
    expect(replaceLocationMock).toHaveBeenCalledWith('https://wire.com/app-download');
  });

  it('navigates to webapp url when open webapp button is clicked', () => {
    const {getAllByText} = renderComponent(<Success />);
    const openWebAppButton = getAllByText('Open Wire for web')[0];
    fireEvent.click(openWebAppButton);
    expect(replaceLocationMock).toHaveBeenCalledWith(urlUtil.pathWithParams(expect.anything()));
  });
});
