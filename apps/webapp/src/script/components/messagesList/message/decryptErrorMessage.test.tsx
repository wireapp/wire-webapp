/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import {act} from 'react';
import {cleanup, render, fireEvent} from '@testing-library/react';
import {isNull} from '@sindresorhus/is';
import {vi} from 'vitest';
import {ProteusErrors} from '../../../core/messagingProtocols/proteus/proteusService/decryptionErrorGenerator/decryptionErrorGenerator';

import en from '../../../../i18n/en-US.json';
import {DecryptErrorMessage as DecryptErrorMessageEntity} from '../../../repositories/entity/message/decryptErrorMessage';
import {User} from '../../../repositories/entity/user/user';
import {translateForTest} from '../../../util/test/translateForTest';
import {setStrings, translate} from '../../../util/localizerUtil/translate';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {registerTestIdAttributeForEachTest} from '../../../util/test/registerTestIdAttributeForEachTest';

import {DecryptErrorMessage} from './decryptErrorMessage';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);
const translationRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'runAllTimers' | 'clearAllTimers' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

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

function createError(code: number, userName = 'Alice'): DecryptErrorMessageEntity {
  const error = new DecryptErrorMessageEntity('client', code, translateForTest);
  const user = new User('', '', translateForTest);
  user.name(userName);
  error.user(user);

  return error;
}

function getDecryptErrorCaption(container: HTMLElement): HTMLElement {
  const decryptErrorCaption = container.querySelector<HTMLElement>('.message-header-label > p');

  if (isNull(decryptErrorCaption)) {
    throw new Error('Expected the decrypt error caption to be rendered');
  }

  return decryptErrorCaption;
}

describe('DecryptErrorMessage', () => {
  registerTestIdAttributeForEachTest({beforeEach, afterEach, testIdAttribute: 'data-uie-name'});

  afterEach(() => {
    cleanup();
    testTimerApi.clearAllTimers();
    testTimerApi.useRealTimers();
  });

  it(
    'renders conversationUnableToDecrypt1 with React highlighting',
    withTranslationStrings(en, () => {
      const props = {
        message: createError(ProteusErrors.InvalidMessage),
        onClickResetSession: vi.fn(),
      };

      const {container} = render(<DecryptErrorMessage {...props} />, {
        wrapper: translationRootProviderWrapper,
      });
      const decryptErrorCaption = getDecryptErrorCaption(container);

      expect(decryptErrorCaption.textContent).toContain('A message from Alice was not received.');
      expect(decryptErrorCaption.querySelectorAll('.label-bold-xs')).toHaveLength(1);
      expect(decryptErrorCaption.querySelector('.label-bold-xs')?.textContent).toContain('Alice');
    }),
  );

  it(
    'renders conversationUnableToDecrypt2 with React highlighting',
    withTranslationStrings(en, () => {
      const props = {
        message: createError(ProteusErrors.RemoteIdentityChanged),
        onClickResetSession: vi.fn(),
      };

      const {container} = render(<DecryptErrorMessage {...props} />, {
        wrapper: translationRootProviderWrapper,
      });
      const decryptErrorCaption = getDecryptErrorCaption(container);

      expect(decryptErrorCaption.textContent).toContain('Alice´s device identity changed. Undelivered message.');
      expect(decryptErrorCaption.querySelectorAll('.label-bold-xs')).toHaveLength(1);
      expect(decryptErrorCaption.querySelector('.label-bold-xs')?.textContent).toContain('Alice');
    }),
  );

  it(
    'renders a translation without highlight markup correctly',
    withTranslationStrings(
      {
        ...en,
        conversationUnableToDecrypt1: 'A message from {user} was not received.',
      },
      () => {
        const props = {
          message: createError(ProteusErrors.InvalidMessage),
          onClickResetSession: vi.fn(),
        };

        const {container} = render(<DecryptErrorMessage {...props} />, {
          wrapper: translationRootProviderWrapper,
        });
        const decryptErrorCaption = getDecryptErrorCaption(container);

        expect(decryptErrorCaption.textContent).toContain('A message from Alice was not received.');
        expect(decryptErrorCaption.querySelectorAll('.label-bold-xs')).toHaveLength(0);
      },
    ),
  );

  it(
    'renders an HTML-looking runtime user name as text',
    withTranslationStrings(en, () => {
      const props = {
        message: createError(ProteusErrors.InvalidMessage, 'R&D <Test>'),
        onClickResetSession: vi.fn(),
      };

      const {container} = render(<DecryptErrorMessage {...props} />, {
        wrapper: translationRootProviderWrapper,
      });
      const decryptErrorCaption = getDecryptErrorCaption(container);

      expect(decryptErrorCaption.textContent).toContain('A message from R&D <Test> was not received.');
      expect(decryptErrorCaption.querySelector('test')).toBeNull();
      expect(decryptErrorCaption.querySelectorAll('.label-bold-xs')).toHaveLength(1);
      expect(decryptErrorCaption.querySelector('.label-bold-xs')?.textContent).toContain('R&D <Test>');
    }),
  );

  it(
    'keeps a translation-looking runtime user name literal inside highlighting',
    withTranslationStrings(en, () => {
      const props = {
        message: createError(ProteusErrors.InvalidMessage, '[highlight]Alice[/highlight]'),
        onClickResetSession: vi.fn(),
      };

      const {container} = render(<DecryptErrorMessage {...props} />, {
        wrapper: translationRootProviderWrapper,
      });
      const decryptErrorCaption = getDecryptErrorCaption(container);

      expect(decryptErrorCaption.textContent).toContain(
        'A message from [highlight]Alice[/highlight] was not received.',
      );
      expect(decryptErrorCaption.querySelectorAll('.label-bold-xs')).toHaveLength(1);
      expect(decryptErrorCaption.querySelector('.label-bold-xs')?.textContent).toContain(
        '[highlight]Alice[/highlight]',
      );
      expect(decryptErrorCaption.querySelector('.label-bold-xs .label-bold-xs')).toBeNull();
    }),
  );

  it(
    'renders the user name outside translation-authored highlighting',
    withTranslationStrings(
      {
        ...en,
        conversationUnableToDecrypt1: 'A message from {user} was not received.',
      },
      () => {
        const props = {
          message: createError(ProteusErrors.InvalidMessage),
          onClickResetSession: vi.fn(),
        };

        const {container} = render(<DecryptErrorMessage {...props} />, {
          wrapper: translationRootProviderWrapper,
        });
        const decryptErrorCaption = getDecryptErrorCaption(container);

        expect(decryptErrorCaption.textContent).toContain('A message from Alice was not received.');
        expect(decryptErrorCaption.querySelectorAll('.label-bold-xs')).toHaveLength(0);
      },
    ),
  );

  it(
    'keeps a translation-looking runtime user name literal outside highlighting',
    withTranslationStrings(
      {
        ...en,
        conversationUnableToDecrypt1: 'A message from {user} was not received.',
      },
      () => {
        const props = {
          message: createError(ProteusErrors.InvalidMessage, '[highlight]Alice[/highlight]'),
          onClickResetSession: vi.fn(),
        };

        const {container} = render(<DecryptErrorMessage {...props} />, {
          wrapper: translationRootProviderWrapper,
        });
        const decryptErrorCaption = getDecryptErrorCaption(container);

        expect(decryptErrorCaption.textContent).toContain(
          'A message from [highlight]Alice[/highlight] was not received.',
        );
        expect(decryptErrorCaption.querySelectorAll('.label-bold-xs')).toHaveLength(0);
      },
    ),
  );

  it(
    'keeps unsupported translation markup as text',
    withTranslationStrings(
      {
        ...en,
        conversationUnableToDecrypt1:
          '<img src="example">A message from [highlight]{user}[/highlight] was not received.',
      },
      () => {
        const props = {
          message: createError(ProteusErrors.InvalidMessage),
          onClickResetSession: vi.fn(),
        };

        const {container} = render(<DecryptErrorMessage {...props} />, {
          wrapper: translationRootProviderWrapper,
        });
        const decryptErrorCaption = getDecryptErrorCaption(container);

        expect(decryptErrorCaption.textContent).toContain('<img src="example">A message from Alice was not received.');
        expect(decryptErrorCaption.querySelector('img')).toBeNull();
        expect(decryptErrorCaption.querySelectorAll('.label-bold-xs')).toHaveLength(1);
      },
    ),
  );

  it.each([0, Number.NaN])('preserves falsy numeric error code %s in the rendered output', errorCode => {
    const props = {
      message: createError(errorCode),
      onClickResetSession: vi.fn(),
    };

    const {container} = render(<DecryptErrorMessage {...props} />, {wrapper: rootProviderWrapper});
    const decryptErrorLabel = container.querySelector<HTMLElement>('[data-uie-name="status-decrypt-error"]');

    if (isNull(decryptErrorLabel)) {
      throw new Error('Expected the decrypt error label to be rendered');
    }

    expect(decryptErrorLabel.textContent).toContain(String(errorCode));
  });

  it('shows "reset session" action when error is recoverable', async () => {
    const props = {
      message: createError(ProteusErrors.InvalidMessage),
      onClickResetSession: vi.fn(),
    };

    const {getByText} = render(<DecryptErrorMessage {...props} />, {wrapper: rootProviderWrapper});

    expect(getByText('conversationUnableToDecryptResetSession')).not.toBeNull();

    expect(getByText('conversationUnableToDecrypt1')).not.toBeNull();
  });

  it('shows remote identity changed error if sender has changed identity', async () => {
    const props = {
      message: createError(ProteusErrors.RemoteIdentityChanged),
      onClickResetSession: vi.fn(),
    };

    const {getByText, queryByText} = render(<DecryptErrorMessage {...props} />, {wrapper: rootProviderWrapper});

    expect(getByText('conversationUnableToDecrypt2')).not.toBeNull();
    expect(queryByText('conversationUnableToDecryptResetSession')).toBeNull();
  });

  it('shows loading spinner during session reset', async () => {
    testTimerApi.useFakeTimers();
    const props = {
      message: createError(200),
      onClickResetSession: vi.fn(),
    };

    const {getByTestId, queryByTestId} = render(<DecryptErrorMessage {...props} />, {wrapper: rootProviderWrapper});

    const decryptErrorMessage = queryByTestId('element-message-decrypt-error');
    expect(decryptErrorMessage).not.toBeNull();

    const resetEncryptionSessionLoadingSpinner = queryByTestId('status-loading');
    expect(resetEncryptionSessionLoadingSpinner).toBeNull();

    const resetEncryptionSessionLink = getByTestId('do-reset-encryption-session');

    act(() => {
      fireEvent.click(resetEncryptionSessionLink);
    });

    expect(props.onClickResetSession).toHaveBeenCalled();

    expect(queryByTestId('do-reset-encryption-session')).toBeNull();
    expect(queryByTestId('status-loading')).not.toBeNull();

    act(() => {
      testTimerApi.runAllTimers();
    });
    expect(queryByTestId('status-loading')).toBeNull();
    expect(queryByTestId('do-reset-encryption-session')).not.toBeNull();
  });
});
