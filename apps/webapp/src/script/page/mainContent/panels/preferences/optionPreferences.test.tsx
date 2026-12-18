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
 */
import '@testing-library/jest-dom/vitest';
import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../../test/vitest/reactActTestSetup';

import {render} from '@testing-library/react';

import {describe, expect, it, vi} from 'vitest';

import en from '../../../../../i18n/en-US.json';
import {User} from '../../../../repositories/entity/user/user';
import type {PropertiesRepository} from '../../../../repositories/properties/propertiesRepository';
import {ThemeProvider} from '../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../testSupport/rootContextTestSupport';
import {setStrings, translate} from '../../../../util/localizerUtil/translate';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createUuid} from '../../../../util/uuid';

import {OptionPreferences} from './optionPreferences';

const translationRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

type TranslationTestFunction = () => void | Promise<void>;
type IsolatedTranslationTestFunction = () => Promise<void>;

function withTranslationStrings(
  strings: typeof en,
  testFunction: TranslationTestFunction,
): IsolatedTranslationTestFunction {
  return async function runTranslationTest(): Promise<void> {
    setStrings({en: strings});

    try {
      await testFunction();
    } finally {
      setStrings({en});
    }
  };
}

function createPropertiesRepositoryForTest(): PropertiesRepository {
  return {
    properties: {
      settings: {
        call: {
          enable_press_space_to_unmute: false,
          enable_soundless_incoming_calls: false,
          enable_vbr_encoding: true,
        },
        emoji: {
          replace_inline: true,
        },
        interface: {
          font_size: '16px',
          markdown_preview: true,
          theme: 'default',
          view_folders: false,
        },
        notifications: 'on',
        previews: {
          send: true,
        },
        privacy: {
          marketing_consent: undefined,
          telemetry_data_sharing: undefined,
        },
        sound: {
          alerts: 'all',
        },
      },
    },
    savePreference: vi.fn(),
  } as unknown as PropertiesRepository;
}

function createSelfUserForTest(): User {
  return new User(createUuid(), '', translateForTest);
}

Object.defineProperty(window, 'matchMedia', {
  value: vi.fn((query: string): MediaQueryList => {
    return {
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: true,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    } as MediaQueryList;
  }),
  writable: true,
});

describe('OptionPreferences', () => {
  it(
    'renders the emoji detail icon as a React node',
    withTranslationStrings(en, () => {
      const {container} = render(
        <ThemeProvider>
          {translationRootProviderWrapper({
            children: (
              <OptionPreferences
                propertiesRepository={createPropertiesRepositoryForTest()}
                selfUser={createSelfUserForTest()}
              />
            ),
          })}
        </ThemeProvider>,
      );

      expect(container.querySelector('.icon-emoji')).toBeTruthy();
    }),
  );

  it(
    'follows the translated emoji icon marker position',
    withTranslationStrings(
      {
        ...en,
        preferencesOptionsEmojiReplaceDetail: '[icon] :-)',
      },
      () => {
        const {container} = render(
          <ThemeProvider>
            {translationRootProviderWrapper({
              children: (
                <OptionPreferences
                  propertiesRepository={createPropertiesRepositoryForTest()}
                  selfUser={createSelfUserForTest()}
                />
              ),
            })}
          </ThemeProvider>,
        );

        const emojiDetail = container.querySelector('.preferences-detail-intended');
        expect(emojiDetail?.firstElementChild).toHaveClass('icon-emoji');
      },
    ),
  );

  it(
    'keeps unsupported emoji translation markup as text',
    withTranslationStrings(
      {
        ...en,
        preferencesOptionsEmojiReplaceDetail: '<img src="example"> :-) → [icon]',
      },
      () => {
        const {container} = render(
          <ThemeProvider>
            {translationRootProviderWrapper({
              children: (
                <OptionPreferences
                  propertiesRepository={createPropertiesRepositoryForTest()}
                  selfUser={createSelfUserForTest()}
                />
              ),
            })}
          </ThemeProvider>,
        );

        const emojiDetail = container.querySelector('.preferences-detail-intended');
        expect(emojiDetail).toHaveTextContent('<img src="example"> :-) →');
        expect(emojiDetail?.querySelector('img')).toBeNull();
        expect(emojiDetail?.querySelector('.icon-emoji')).toBeTruthy();
      },
    ),
  );
});
