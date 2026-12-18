/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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
import 'core-js/full/reflect';

import './../../../util/test/mock/wireEnvMock';

import {translate as translateForRootContext} from '../../../util/localizerUtil/translate';

import '../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../test/vitest/reactActTestSetup';

import {render, type RenderResult} from '@testing-library/react';

import {afterEach, describe, expect, it, vi} from 'vitest';

import {CONVERSATION_CELLS_STATE} from '../../../apiClient/conversation/conversation';

import type {RecursivePartial} from '../../../commons/util/typeUtil';
import {Conversation} from '../../../repositories/entity/conversation';
import {Config, type Configuration} from '../../../config';
import {translateForTest} from '../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {ControlButtons} from './controlButtons';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const configurationSource: {readonly getConfig: () => RecursivePartial<Configuration>} = Config;

type PropsType = React.ComponentProps<typeof ControlButtons>;
const defaultParams: PropsType = {
  conversation: undefined as unknown as Conversation,
  input: '',
  onCancelEditing: vi.fn(),
  onClickPing: vi.fn(),
  onGifClick: vi.fn(),
  onSelectFiles: vi.fn(),
  onSelectImages: vi.fn(),
  showGiphyButton: true,
  showFormatButton: true,
  showEmojiButton: true,
  isFormatActive: true,
  isEmojiActive: true,
  onFormatClick: vi.fn(),
  onEmojiClick: vi.fn(),
  onCellImageUpload: vi.fn(),
  onCellAssetUpload: vi.fn(),
};

const allButtonTitles = [
  'tooltipConversationPing',
  'tooltipConversationAddImage',
  'tooltipConversationFile',
  'extensionsBubbleButtonGif',
];

const rootContextValue = createRootContextValueForTest({translate: translateForTest});
const rootProviderWrapper = createRootProviderWrapperForTest(rootContextValue);

describe('ControlButtons', () => {
  afterEach(vi.restoreAllMocks);

  it.each<[Partial<PropsType>, string[]]>([
    [{disableFilesharing: true}, ['tooltipConversationPing']],
    [{isEditing: true}, []],
  ])('renders the right buttons depending on props (%s)', (overrides, buttonTitles) => {
    const params = {...defaultParams, ...overrides};
    const {getByTitle, queryByTitle} = render(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <ControlButtons {...params} />})}</ThemeProvider>,
      {
        wrapper: rootProviderWrapper,
      },
    );
    // check that the relevant buttons are present
    buttonTitles.forEach(button => {
      expect(getByTitle(button)).not.toBe(null);
    });

    // check that the relevant buttons are hidden
    allButtonTitles
      .filter(button => {
        return !buttonTitles.includes(button);
      })
      .forEach(button => {
        expect(queryByTitle(button)).toBe(null);
      });
  });
  it.each(['', 'message'])('hides cells upload buttons when cells uploads are disallowed (input: %s)', input => {
    vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
      FEATURE: {ALLOWED_FILE_UPLOAD_EXTENSIONS: ['*'], ENABLE_CELLS: true},
    });
    const conversation = {
      cellsState: () => {
        return CONVERSATION_CELLS_STATE.READY;
      },
    } as Conversation;

    const {getByTitle, queryByTitle} = render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <ControlButtons
              {...defaultParams}
              conversation={conversation}
              input={input}
              isCellsFeatureEnabled
              isCellsUploadAllowed={false}
            />
          ),
        })}
      </ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );

    if (input.length === 0) {
      expect(getByTitle('tooltipConversationPing')).not.toBe(null);
    }
    expect(queryByTitle('tooltipConversationAddImage')).toBe(null);
    expect(queryByTitle('tooltipConversationFile')).toBe(null);
  });

  const renderCellsControls = (cellsState: CONVERSATION_CELLS_STATE): RenderResult => {
    vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
      FEATURE: {ALLOWED_FILE_UPLOAD_EXTENSIONS: ['*'], ENABLE_CELLS: true},
    });
    const conversation = {
      cellsState: () => {
        return cellsState;
      },
    } as Conversation;

    return render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <ControlButtons
              {...defaultParams}
              conversation={conversation}
              input="message"
              isCellsFeatureEnabled
              isCellsUploadAllowed
            />
          ),
        })}
      </ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );
  };

  it('shows cells upload buttons when input has content in a cells conversation', () => {
    const {getByTitle} = renderCellsControls(CONVERSATION_CELLS_STATE.READY);

    expect(getByTitle('tooltipConversationAddImage')).toBeInTheDocument();
    expect(getByTitle('tooltipConversationFile')).toBeInTheDocument();
  });

  it('hides cells upload buttons when input has content outside a cells conversation', () => {
    const {queryByTitle} = renderCellsControls(CONVERSATION_CELLS_STATE.DISABLED);

    expect(queryByTitle('tooltipConversationAddImage')).not.toBeInTheDocument();
    expect(queryByTitle('tooltipConversationFile')).not.toBeInTheDocument();
  });

  it.each<[string, string[]]>([
    [
      '',
      allButtonTitles.filter(button => {
        return button != 'extensionsBubbleButtonGif';
      }),
    ],
    ['hello', ['extensionsBubbleButtonGif']],
  ])('Shows the right buttons depending on the input (input: %s)', (input, buttonTitles) => {
    const params = {...defaultParams, ...{input}};
    const {getByTitle, queryByTitle} = render(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <ControlButtons {...params} />})}</ThemeProvider>,
      {
        wrapper: rootProviderWrapper,
      },
    );

    // check that the relevant buttons are present
    buttonTitles.forEach(button => {
      expect(getByTitle(button)).not.toBe(null);
    });

    // check that the relevant buttons are hidden
    allButtonTitles
      .filter(button => {
        return !buttonTitles.includes(button);
      })
      .forEach(button => {
        expect(queryByTitle(button)).toBe(null);
      });
  });
});
