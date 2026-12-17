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

import '../../../util/test/mock/wireEnvMock';

import '../../../../../test/vitest/reactTestSetup';

import {render} from '@testing-library/react';
import {toHaveTextContent} from '@testing-library/jest-dom/matchers';
import {isNull} from '@sindresorhus/is';

import en from '../../../../i18n/en-US.json';
import {FederationStopMessage as FederationStopMessageEntity} from '../../../repositories/entity/message/federationStopMessage';
import {RootProvider} from '../../../page/rootProvider';
import {createRootContextValueForTest} from '../../../page/testSupport/rootContextTestSupport';
import {THEME_ID} from '../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../uiKit/layout/styledApp/styledApp';
import {setStrings, translate} from '../../../util/localizerUtil/translate';

import {FederationStopMessage} from './federationStopMessage';
import {describe, expect, it} from 'vitest';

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

function createFederationStopMessage(domains: string[]): FederationStopMessageEntity {
  return new FederationStopMessageEntity(domains, 0, translate);
}

function getTranslationTextContainer(container: HTMLElement): HTMLElement {
  const translationTextContainer = container.querySelector<HTMLElement>('.message-header-label > span');
  if (isNull(translationTextContainer)) {
    throw new Error('Expected the federation translation text container to be rendered');
  }
  return translationTextContainer;
}

describe('FederationStopMessage', () => {
  it(
    'renders the one-domain translation with React formatting',
    withTranslationStrings(en, () => {
      const {container} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <FederationStopMessage message={createFederationStopMessage(['example.test'])} isMessageFocused={false} />
          </RootProvider>
        </StyledApp>,
      );
      const translationTextContainer = getTranslationTextContainer(container);

      expect(translationTextContainer).toHaveTextContent('Your backend stopped federating with example.test.');
      expect(translationTextContainer.querySelectorAll('strong')).toHaveLength(2);
    }),
  );

  it(
    'renders the two-domain translation with React formatting',
    withTranslationStrings(en, () => {
      const {container} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <FederationStopMessage
              message={createFederationStopMessage(['example-one.test', 'example-two.test'])}
              isMessageFocused={false}
            />
          </RootProvider>
        </StyledApp>,
      );
      const translationTextContainer = getTranslationTextContainer(container);

      expect(translationTextContainer).toHaveTextContent(
        'The backends example-one.test and example-two.test stopped federating.',
      );
      expect(translationTextContainer.querySelectorAll('strong')).toHaveLength(2);
    }),
  );

  it(
    'renders HTML-looking runtime domains as text',
    withTranslationStrings(en, () => {
      const {container} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <FederationStopMessage message={createFederationStopMessage(['R&D <Test>'])} isMessageFocused={false} />
          </RootProvider>
        </StyledApp>,
      );
      const translationTextContainer = getTranslationTextContainer(container);

      expect(translationTextContainer).toHaveTextContent('Your backend stopped federating with R&D <Test>.');
      expect(translationTextContainer.querySelector('test')).toBeNull();
      expect(translationTextContainer.querySelectorAll('strong')).toHaveLength(2);
    }),
  );

  it(
    'keeps translation-looking runtime domains literal',
    withTranslationStrings(en, () => {
      const {container} = render(
        <StyledApp themeId={THEME_ID.DEFAULT}>
          <RootProvider value={createRootContextValueForTest({translate})}>
            <FederationStopMessage
              message={createFederationStopMessage(['[bold]example[/bold]'])}
              isMessageFocused={false}
            />
          </RootProvider>
        </StyledApp>,
      );
      const translationTextContainer = getTranslationTextContainer(container);

      expect(translationTextContainer).toHaveTextContent('Your backend stopped federating with [bold]example[/bold].');
      expect(translationTextContainer.querySelectorAll('strong')).toHaveLength(2);
    }),
  );

  it(
    'renders a runtime domain outside translation-authored formatting',
    withTranslationStrings(
      {
        ...en,
        federationDelete: '{backendUrl} stopped federating with [bold]Wire[/bold].',
      },
      () => {
        const {container} = render(
          <StyledApp themeId={THEME_ID.DEFAULT}>
            <RootProvider value={createRootContextValueForTest({translate})}>
              <FederationStopMessage message={createFederationStopMessage(['example.test'])} isMessageFocused={false} />
            </RootProvider>
          </StyledApp>,
        );
        const translationTextContainer = getTranslationTextContainer(container);

        expect(translationTextContainer).toHaveTextContent('example.test stopped federating with Wire.');
        expect(translationTextContainer.querySelectorAll('strong')).toHaveLength(1);
        expect(translationTextContainer.querySelector('strong')).toHaveTextContent('Wire');
      },
    ),
  );

  it(
    'keeps unsupported translation markup as text',
    withTranslationStrings(
      {
        ...en,
        federationDelete:
          '<img src="example">[bold]Your backend[/bold] stopped federating with [bold]{backendUrl}.[/bold]',
      },
      () => {
        const {container} = render(
          <StyledApp themeId={THEME_ID.DEFAULT}>
            <RootProvider value={createRootContextValueForTest({translate})}>
              <FederationStopMessage message={createFederationStopMessage(['example.test'])} isMessageFocused={false} />
            </RootProvider>
          </StyledApp>,
        );
        const translationTextContainer = getTranslationTextContainer(container);

        expect(translationTextContainer).toHaveTextContent(
          '<img src="example">Your backend stopped federating with example.test.',
        );
        expect(translationTextContainer.querySelector('img')).toBeNull();
        expect(translationTextContainer.querySelectorAll('strong')).toHaveLength(2);
      },
    ),
  );
});
