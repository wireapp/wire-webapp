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

import '../../../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../../../test/vitest/reactTestSetup';

import {render} from '@testing-library/react';
import {toHaveTextContent} from '@testing-library/jest-dom/matchers';
import {describe, expect, it, vi} from 'vitest';

import en from '../../../../../../../../i18n/en-US.json';
import {RootProvider} from '../../../../../../rootProvider';
import {createRootContextValueForTest} from '../../../../../../testSupport/rootContextTestSupport';
import {THEME_ID} from '../../../../../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../../../../../uiKit/layout/styledApp/styledApp';
import {setStrings, translate} from '../../../../../../../util/localizerUtil/translate';

import {Introduction} from './introduction';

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

function renderIntroduction(): ReturnType<typeof render> {
  return render(
    <StyledApp themeId={THEME_ID.DEFAULT}>
      <RootProvider value={createRootContextValueForTest({translate})}>
        <Introduction
          onNextStep={vi.fn()}
          onPreviousStep={vi.fn()}
          onSuccess={vi.fn()}
          teamName=""
          setTeamName={vi.fn()}
          userName="test-user"
          goToFirstStep={vi.fn()}
        />
      </RootProvider>
    </StyledApp>,
  );
}

describe('Introduction', () => {
  it(
    'renders translated bold formatting as React elements',
    withTranslationStrings(en, () => {
      const {container} = renderIntroduction();
      const listItems = container.querySelectorAll('[data-uie-name="team-creation-intro-list-item"]');

      expect(listItems).toHaveLength(5);
      expect(listItems[0]).toHaveTextContent('Admin Console: Invite team members and manage settings.');
      expect(listItems[0].querySelectorAll('strong')).toHaveLength(1);
      expect(listItems[0].querySelector('strong')).toHaveTextContent('Admin Console:');
    }),
  );

  it(
    'keeps unsupported translation markup as text',
    withTranslationStrings(
      {
        ...en,
        teamCreationIntroListItem1: '<img src="example">[bold]Admin Console:[/bold] Invite team members.',
      },
      () => {
        const {container} = renderIntroduction();
        const listItems = container.querySelectorAll('[data-uie-name="team-creation-intro-list-item"]');

        expect(listItems[0]).toHaveTextContent('<img src="example">Admin Console: Invite team members.');
        expect(listItems[0].querySelectorAll('strong')).toHaveLength(1);
        expect(listItems[0].querySelector('img')).toBeNull();
      },
    ),
  );
});
