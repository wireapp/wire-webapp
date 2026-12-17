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

/** @vitest-environment jsdom */

import '../../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../../test/vitest/reactTestSetup';

import {render} from '@testing-library/react';
import {toHaveTextContent} from '@testing-library/jest-dom/matchers';
import {isNull} from '@sindresorhus/is';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import en from '../../../../../../../i18n/en-US.json';
import {RootProvider} from '../../../../../../page/rootProvider';
import {createRootContextValueForTest} from '../../../../../../page/testSupport/rootContextTestSupport';
import {THEME_ID} from '../../../../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../../../../uiKit/layout/styledApp/styledApp';
import {setStrings, translate} from '../../../../../../util/localizerUtil/translate';
import {registerTestIdAttributeForEachTest} from '../../../../../../util/test/registerTestIdAttributeForEachTest';

import {CompleteFailureToSendWarning} from './completeFailureToSend';

expect.extend({toHaveTextContent} as unknown as Parameters<typeof expect.extend>[0]);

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

function getWarningTextContainer(container: HTMLElement): HTMLElement {
  const warningTextContainer = container.querySelector<HTMLElement>('p > span');

  if (isNull(warningTextContainer)) {
    throw new Error('Expected the complete send failure warning text to be rendered');
  }

  return warningTextContainer;
}

describe('CompleteFailureToSendWarning', () => {
  registerTestIdAttributeForEachTest({beforeEach, afterEach, testIdAttribute: 'data-uie-name'});

  it(
    'renders the translated warning with React formatting',
    withTranslationStrings(en, () => {
      const {container, getByTestId} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <CompleteFailureToSendWarning isMessageFocused={false} onRetry={vi.fn()} unreachableDomain="example.test" />
          </RootProvider>
        </StyledApp>,
      );
      const warningTextContainer = getWarningTextContainer(container);

      expect(warningTextContainer).toHaveTextContent(
        'Message could not be sent as the back-end of example.test could not be reached.',
      );
      expect(warningTextContainer.querySelectorAll('strong')).toHaveLength(1);
      expect(getByTestId('go-offline-backend')).not.toBeNull();
    }),
  );

  it(
    'renders an HTML-looking runtime domain as text',
    withTranslationStrings(en, () => {
      const {container} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <CompleteFailureToSendWarning isMessageFocused={false} onRetry={vi.fn()} unreachableDomain="R&D <Test>" />
          </RootProvider>
        </StyledApp>,
      );
      const warningTextContainer = getWarningTextContainer(container);

      expect(warningTextContainer).toHaveTextContent(
        'Message could not be sent as the back-end of R&D <Test> could not be reached.',
      );
      expect(warningTextContainer.querySelector('test')).toBeNull();
      expect(warningTextContainer.querySelectorAll('strong')).toHaveLength(1);
    }),
  );

  it(
    'keeps a translation-looking runtime domain literal',
    withTranslationStrings(en, () => {
      const {container} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <CompleteFailureToSendWarning
              isMessageFocused={false}
              onRetry={vi.fn()}
              unreachableDomain="[bold]example[/bold]"
            />
          </RootProvider>
        </StyledApp>,
      );
      const warningTextContainer = getWarningTextContainer(container);

      expect(warningTextContainer).toHaveTextContent(
        'Message could not be sent as the back-end of [bold]example[/bold] could not be reached.',
      );
      expect(warningTextContainer.querySelectorAll('strong')).toHaveLength(1);
    }),
  );

  it(
    'renders a runtime domain outside translation-authored formatting',
    withTranslationStrings(
      {
        ...en,
        messageCouldNotBeSentBackEndOffline: 'Backend {domain} is unavailable.',
      },
      () => {
        const {container} = render(
          <StyledApp themeId={THEME_ID.DEFAULT}>
            <RootProvider value={createRootContextValueForTest({translate})}>
              <CompleteFailureToSendWarning
                isMessageFocused={false}
                onRetry={vi.fn()}
                unreachableDomain="example.test"
              />
            </RootProvider>
          </StyledApp>,
        );
        const warningTextContainer = getWarningTextContainer(container);

        expect(warningTextContainer).toHaveTextContent('Backend example.test is unavailable.');
        expect(warningTextContainer.querySelectorAll('strong')).toHaveLength(0);
      },
    ),
  );

  it(
    'keeps unsupported translation markup as text',
    withTranslationStrings(
      {
        ...en,
        messageCouldNotBeSentBackEndOffline:
          '<img src="example">Message could not be sent as the back-end of [bold]{domain}[/bold] could not be reached.',
      },
      () => {
        const {container} = render(
          <StyledApp themeId={THEME_ID.DEFAULT}>
            <RootProvider value={createRootContextValueForTest({translate})}>
              <CompleteFailureToSendWarning
                isMessageFocused={false}
                onRetry={vi.fn()}
                unreachableDomain="example.test"
              />
            </RootProvider>
          </StyledApp>,
        );
        const warningTextContainer = getWarningTextContainer(container);

        expect(warningTextContainer).toHaveTextContent(
          '<img src="example">Message could not be sent as the back-end of example.test could not be reached.',
        );
        expect(warningTextContainer.querySelector('img')).toBeNull();
        expect(warningTextContainer.querySelectorAll('strong')).toHaveLength(1);
      },
    ),
  );

  describe.each([
    ['expired', 'Message could not be sent in time.'],
    ['declined', 'Message was not sent because it was declined.'],
    ['removed', 'Message could not be sent as you are no longer in this conversation.'],
    ['rejected', 'Message was rejected and could not be sent.'],
    ['generic', 'Message could not be sent.'],
    ['target-failed', 'Message could not be sent.'],
  ] as const)('with the failed reason %s', (failedReason, expectedText) => {
    it(
      'replaces the connectivity text',
      withTranslationStrings(en, () => {
        const {container} = render(
          <StyledApp themeId={THEME_ID.DEFAULT}>
            <RootProvider value={createRootContextValueForTest({translate})}>
              <CompleteFailureToSendWarning failedReason={failedReason} isMessageFocused={false} onRetry={vi.fn()} />
            </RootProvider>
          </StyledApp>,
        );

        expect(container).toHaveTextContent(expectedText);
        expect(container).not.toHaveTextContent('connectivity issues');
      }),
    );
  });

  it(
    'keeps the unreachable backend text of a federation error with a failed reason',
    withTranslationStrings(en, () => {
      const {container} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <CompleteFailureToSendWarning
              failedReason="rejected"
              isMessageFocused={false}
              onRetry={vi.fn()}
              unreachableDomain="example.test"
            />
          </RootProvider>
        </StyledApp>,
      );

      expect(container).toHaveTextContent('back-end of example.test could not be reached');
    }),
  );

  it(
    'renders the connectivity warning without an offline backend link',
    withTranslationStrings(en, () => {
      const {container, queryByTestId} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <CompleteFailureToSendWarning isMessageFocused={false} onRetry={vi.fn()} />
          </RootProvider>
        </StyledApp>,
      );

      expect(container).toHaveTextContent('Message could not be sent due to connectivity issues.');
      expect(queryByTestId('go-offline-backend')).toBeNull();
    }),
  );
});
