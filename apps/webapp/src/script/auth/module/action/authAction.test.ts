/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {VerificationActionType} from '../../../apiClient/auth/verificationActionType';
import {Maybe, task, type Task} from 'true-myth';
import {asyncNoop} from 'noop-esm';
import {ClientRemovedError} from '../../../core/client/clientRemovedError';
import type {MetaClient} from '../../../core/client/clientService';
import {ClientType} from '../../../apiClient/client/clientType';
import {BackendError} from '../../../apiClient/http/backendError';
import {BackendErrorLabel, SyntheticErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import type {RecursivePartial} from '../../../commons/util/typeUtil';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {arrayLast} from 'ts-extras';
import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import type {APIClient} from '../../../apiClient/apiClient';

import {AuthActionCreator} from './creator/authActionCreator';
import {conversationAction} from './conversationAction';
import {joinLinkAction} from './joinLinkAction';

import {getJoinLink} from '../../util/joinLink';
import {mockStoreFactory} from '../../util/test/mockStoreFactory';
import {initialRootState} from '../reducer';

import {ActionRoot, actionRoot} from './';
import {LabeledError} from './labeledError';

import {
  createCoreCryptoDatabaseOpenError,
  isCoreCryptoDatabaseOpenError,
} from '../../../core/messagingProtocols/proteus/proteusService/cryptoClient/coreCryptoWrapper/coreCryptoDatabaseOpenError';

describe.each(['password', 'SSO'] as const)('Meeting link login with %s', mode => {
  const conversation = {id: 'conversation-id', domain: 'example.com'};
  const meeting = {
    qualified_id: {id: 'meeting-id', domain: 'example.com'},
    qualified_conversation: conversation,
    title: 'Meeting',
    start_time: '2026-01-01T12:00:00Z',
  };

  beforeEach(() => {
    window.history.replaceState(
      {},
      '',
      '/auth/?meeting_domain=example.com&meeting_key=key&meeting_code=code#/join-meeting',
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
    window.localStorage.removeItem('LOGIN_CONVERSATION_KEY');
    window.localStorage.removeItem('__amplify__z.storage.StorageKey.AUTH.PERSIST');
  });

  const createLogin = (initializeClient: () => Promise<void>): {login: () => Promise<void>; sendJSON: Mock} => {
    const sendJSON = vi.fn().mockResolvedValue({data: meeting});
    const store = mockStoreFactory({
      apiClient: {backendFeatures: {version: 19}, transport: {http: {sendJSON}}},
      core: {login: vi.fn().mockResolvedValue(undefined), init: vi.fn().mockResolvedValue(undefined)},
      actions: {
        ...actionRoot,
        authAction: {
          ...actionRoot.authAction,
          doSilentLogout: () => {
            return async () => {
              return undefined;
            };
          },
        },
        selfAction: {
          fetchSelf: () => {
            return async () => {
              return undefined;
            };
          },
        },
        clientAction: {
          doInitializeClient: () => {
            return async () => {
              return initializeClient();
            };
          },
        },
      },
      localStorage: window.localStorage,
    })(initialRootState);
    const login = (): Promise<void> => {
      const link = getJoinLink();
      if (mode === 'SSO') {
        return store.dispatch(
          actionRoot.authAction.doFinalizeSSOLogin(
            {
              clientType: ClientType.PERMANENT,
              ...(link.kind === 'meeting' ? {meetingLink: link, password: 'secret'} : {}),
            },
            joinLinkAction,
          ),
        );
      }
      return store.dispatch(
        actionRoot.authAction.doLoginAndJoin(
          {email: 'test@example.com', password: 'login-password', clientType: ClientType.PERMANENT},
          'key',
          'code',
          undefined,
          undefined,
          'secret',
          joinLinkAction,
          link.kind === 'meeting' ? link : undefined,
        ),
      );
    };
    return {login, sendJSON};
  };

  it('keeps meeting credentials after client initialization fails and retries the meeting endpoint', async () => {
    const error = new Error('Client initialization failed');
    const initializeClient = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce(undefined);
    const conversationJoin = vi.spyOn(conversationAction, 'doJoinConversationByCode');
    const {login, sendJSON} = createLogin(initializeClient);

    await expect(login()).rejects.toBe(error);
    expect(getJoinLink()).toEqual({
      kind: 'meeting',
      domain: 'example.com',
      key: 'key',
      code: 'code',
    });

    await login();

    expect(initializeClient).toHaveBeenCalledTimes(2);
    expect(sendJSON).toHaveBeenCalledTimes(2);
    expect(sendJSON).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        method: 'post',
        url: '/meeting/example.com/key/code/join',
        params: {password: 'secret'},
      }),
    );
    expect(conversationJoin).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
    expect(JSON.parse(window.localStorage.getItem('LOGIN_CONVERSATION_KEY') ?? '{}').data).toEqual({
      conversation: conversation.id,
      domain: conversation.domain,
      meetingPrep: {
        meetingTitle: meeting.title,
        meetingStartTime: meeting.start_time,
        qualifiedMeetingId: meeting.qualified_id,
        qualifiedConversationId: conversation,
      },
    });
  });

  it('clears meeting credentials at the device-limit handoff and keeps the destination', async () => {
    const error = new BackendError('Device limit', BackendErrorLabel.TOO_MANY_CLIENTS, HTTP_STATUS.FORBIDDEN);
    const {login} = createLogin(vi.fn().mockRejectedValue(error));

    await expect(login()).rejects.toBe(error);

    expect(window.location.search).toBe('');
    expect(JSON.parse(window.localStorage.getItem('LOGIN_CONVERSATION_KEY') ?? '{}').data.meetingPrep).toEqual(
      expect.objectContaining({qualifiedConversationId: conversation}),
    );
  });
});

describe('AuthAction', () => {
  it.each([Maybe.just({id: 'existing-client'} as MetaClient), Maybe.nothing<MetaClient>()])(
    'requests entropy only when the client is confirmed missing: %s',
    async localClient => {
      const entropy = new Uint8Array([1, 2, 3]);
      const getEntropy = vi.fn().mockResolvedValue(entropy);
      const doInitializeClient = vi.fn(() => {
        return asyncNoop;
      });
      const store = mockStoreFactory({
        actions: {
          clientAction: {doInitializeClient},
          selfAction: {
            fetchSelf(): typeof asyncNoop {
              return asyncNoop;
            },
          },
          localStorageAction: {
            setLocalStorage(): typeof asyncNoop {
              return asyncNoop;
            },
          },
        },
        core: {
          login: vi.fn().mockResolvedValue(undefined),
          getLocalClient(): Task<Maybe<MetaClient>, Error> {
            return task.resolve(localClient);
          },
        },
      })({});

      await store.dispatch(
        actionRoot.authAction.doLoginPlain(
          {clientType: ClientType.PERMANENT, email: 'test@example.com', password: 'password'},
          undefined,
          undefined,
          getEntropy,
        ),
      );

      expect(getEntropy).toHaveBeenCalledTimes(localClient.isNothing ? 1 : 0);
      expect(doInitializeClient).toHaveBeenCalledWith(
        ClientType.PERMANENT,
        'password',
        undefined,
        localClient.isNothing ? entropy : undefined,
      );
      expect(store.getActions()).toEqual([AuthActionCreator.startLogin(), AuthActionCreator.successfulLogin()]);
    },
  );

  it('stops authentication before entropy collection or initialization when the client Task fails', async () => {
    const lookupError = new Error('Database unavailable');
    const getEntropy = vi.fn();
    const doInitializeClient = vi.fn();
    const store = mockStoreFactory({
      actions: {
        clientAction: {doInitializeClient},
        selfAction: {
          fetchSelf(): typeof asyncNoop {
            return asyncNoop;
          },
        },
        localStorageAction: {
          setLocalStorage(): typeof asyncNoop {
            return asyncNoop;
          },
        },
      },
      core: {
        login: vi.fn().mockResolvedValue(undefined),
        getLocalClient(): Task<Maybe<MetaClient>, Error> {
          return task.reject(lookupError);
        },
      },
    })({});

    await expect(
      store.dispatch(
        actionRoot.authAction.doLoginPlain(
          {clientType: ClientType.PERMANENT, email: 'test@example.com', password: 'password'},
          undefined,
          undefined,
          getEntropy,
        ),
      ),
    ).rejects.toBe(lookupError);
    expect(getEntropy).not.toHaveBeenCalled();
    expect(doInitializeClient).not.toHaveBeenCalled();
    expect(store.getActions()).toEqual([AuthActionCreator.startLogin(), AuthActionCreator.failedLogin(lookupError)]);
  });

  it('requests entropy when the local client was removed on the backend', async () => {
    const entropy = new Uint8Array([1, 2, 3]);
    const getEntropy = vi.fn().mockResolvedValue(entropy);
    const doInitializeClient = vi.fn(() => {
      return asyncNoop;
    });
    const store = mockStoreFactory({
      actions: {
        clientAction: {doInitializeClient},
        selfAction: {
          fetchSelf(): typeof asyncNoop {
            return asyncNoop;
          },
        },
        localStorageAction: {
          setLocalStorage(): typeof asyncNoop {
            return asyncNoop;
          },
        },
      },
      core: {
        login: vi.fn().mockResolvedValue(undefined),
        getLocalClient(): Task<Maybe<MetaClient>, Error> {
          return task.reject(new ClientRemovedError('removed-client'));
        },
      },
    })({});

    await store.dispatch(
      actionRoot.authAction.doLoginPlain(
        {clientType: ClientType.PERMANENT, email: 'test@example.com', password: 'password'},
        undefined,
        undefined,
        getEntropy,
      ),
    );

    expect(getEntropy).toHaveBeenCalledTimes(1);
    expect(doInitializeClient).toHaveBeenCalledWith(ClientType.PERMANENT, 'password', undefined, entropy);
  });

  it('authenticates a user successfully', async () => {
    const email = 'test@example.com';
    const password = 'password';
    const accessToken =
      'Ntc8CsuNMeGFaRCqhah1dSyDFmNq6m8zL1R2h5TEtLQy_4Up8jLI8CA==.v=1.k=1.d=1494355813.tda7f3557-b40c-4b00-9a4c-4710fdc07709.c=16347884158313001066';
    const response = JSON.parse(`{"expires_in":900,"access_token":"${accessToken}","token_type":"Bearer"}`);
    const spies = {
      doInitializeClient: vi.fn(() => {
        return () => {
          return Promise.resolve();
        };
      }),
      fetchSelf: vi.fn(() => {
        return () => {
          return Promise.resolve();
        };
      }),
      generateClientPayload: vi.fn(() => {
        return {};
      }),
      setLocalStorage: vi.fn(() => {
        return () => {
          return Promise.resolve();
        };
      }),
    };
    const mockedActions = {
      clientAction: {
        doInitializeClient: spies.doInitializeClient,
        generateClientPayload: spies.generateClientPayload,
      },
      localStorageAction: {
        setLocalStorage: spies.setLocalStorage,
      },
      selfAction: {
        fetchSelf: spies.fetchSelf,
      },
    };
    const mockedApiClient = {
      accessTokenStore: {accessToken: response},
    };
    const mockedCore = {
      login: () => {
        return Promise.resolve({});
      },
    };

    const store = mockStoreFactory({
      actions: mockedActions,
      apiClient: mockedApiClient as RecursivePartial<APIClient>,
      core: mockedCore,
    })({});
    await store.dispatch(actionRoot.authAction.doLoginPlain({clientType: ClientType.PERMANENT, email, password}));

    expect(store.getActions()).toEqual([AuthActionCreator.startLogin(), AuthActionCreator.successfulLogin()]);
    expect(spies.setLocalStorage).toHaveBeenCalledTimes(1);
    expect(spies.fetchSelf).toHaveBeenCalledTimes(1);
    expect(spies.doInitializeClient).toHaveBeenCalledTimes(1);
  });

  it('successful authenticates with too many clients error', async () => {
    const email = 'test@example.com';
    const password = 'password';
    const accessToken =
      'Ntc8CsuNMeGFaRCqhah1dSyDFmNq6m8zL1R2h5TEtLQy_4Up8jLI8CA==.v=1.k=1.d=1494355813.tda7f3557-b40c-4b00-9a4c-4710fdc07709.c=16347884158313001066';
    const response = JSON.parse(`{"expires_in":900,"access_token":"${accessToken}","token_type":"Bearer"}`);
    const spies = {
      doInitializeClient: vi.fn(() => {
        return () => {
          return Promise.reject({label: BackendErrorLabel.TOO_MANY_CLIENTS});
        };
      }),
      fetchSelf: vi.fn(() => {
        return () => {
          return Promise.resolve();
        };
      }),
      generateClientPayload: vi.fn(() => {
        return {};
      }),
      setLocalStorage: vi.fn(() => {
        return () => {
          return Promise.resolve();
        };
      }),
    };
    const mockedActions = {
      clientAction: {
        doInitializeClient: spies.doInitializeClient,
        generateClientPayload: spies.generateClientPayload,
      },
      localStorageAction: {
        setLocalStorage: spies.setLocalStorage,
      },
      selfAction: {
        fetchSelf: spies.fetchSelf,
      },
    };
    const mockedApiClient = {
      accessTokenStore: {accessToken: response},
    };
    const mockedCore = {
      login: () => {
        return Promise.resolve({});
      },
    };

    const store = mockStoreFactory({
      actions: mockedActions,
      apiClient: mockedApiClient as RecursivePartial<APIClient>,
      core: mockedCore,
    })({});

    await expect(
      store.dispatch(actionRoot.authAction.doLoginPlain({clientType: ClientType.PERMANENT, email, password})),
    ).rejects.toMatchObject({
      label: BackendErrorLabel.TOO_MANY_CLIENTS,
    });
    expect(store.getActions()).toEqual([AuthActionCreator.startLogin(), AuthActionCreator.successfulLogin()]);
    expect(spies.doInitializeClient).toHaveBeenCalledTimes(1);
  });

  it('treats a rate-limited two-factor login code as successfully sent', async () => {
    const emailAddress = 'test@example.com';
    const verificationCodeRequests: {
      readonly email: string;
      readonly action: VerificationActionType;
    }[] = [];
    const rateLimitError = new BackendError(
      'Verification code was already sent',
      SyntheticErrorLabel.TOO_MANY_REQUESTS,
      HTTP_STATUS.TOO_MANY_REQUESTS,
    );
    const mockedApiClient = {
      api: {
        user: {
          postVerificationCode: (email: string, action: VerificationActionType): Promise<void> => {
            verificationCodeRequests.push({email, action});
            return Promise.reject(rateLimitError);
          },
        },
      },
    } as RecursivePartial<APIClient>;
    const store = mockStoreFactory({apiClient: mockedApiClient})();

    await store.dispatch(actionRoot.authAction.doSendTwoFactorLoginCode(emailAddress));

    expect(verificationCodeRequests).toEqual([
      {
        action: VerificationActionType.LOGIN,
        email: emailAddress,
      },
    ]);

    const actualActions = store.getActions();
    const expectedActions = [
      AuthActionCreator.startSendTwoFactorCode(),
      AuthActionCreator.successfulSendTwoFactorCode(),
    ];

    expect(actualActions).toEqual(expectedActions);
  });

  it('handles failed authentication', async () => {
    const email = 'test@example.com';
    const backendError = new Error() as any;
    backendError.code = HTTP_STATUS.FORBIDDEN;
    backendError.label = 'invalid-credentials';
    backendError.message = 'Authentication failed.';

    const mockedActions = {
      clientAction: {
        generateClientPayload: vi.fn().mockReturnValue({}),
      },
    } as RecursivePartial<ActionRoot>;
    const mockedCore = {
      login: () => {
        return Promise.reject(backendError);
      },
    };
    const store = mockStoreFactory({
      actions: mockedActions,
      apiClient: {},
      core: mockedCore,
    })();
    await expect(
      store.dispatch(
        actionRoot.authAction.doLoginPlain({clientType: ClientType.PERMANENT, email, password: 'password'}),
      ),
    ).rejects.toMatchObject({
      code: backendError.code,
      label: backendError.label,
      message: backendError.message,
    });
    expect(store.getActions()).toEqual([AuthActionCreator.startLogin(), AuthActionCreator.failedLogin(backendError)]);
  });

  it('labels CoreCrypto database open errors and allows a later login retry', async () => {
    const loginData = {clientType: ClientType.PERMANENT, email: 'test@example.com', password: 'password'};
    const databaseOpenCause = new Error('Opaque database open failure');
    const databaseOpenError = createCoreCryptoDatabaseOpenError(databaseOpenCause);
    let hasServerAccessToken = false;
    let clientInitializationAttempts = 0;
    const logout = vi.fn(async () => {
      hasServerAccessToken = false;
    });
    const login = vi.fn(async () => {
      hasServerAccessToken = true;
    });
    const doInitializeClient = vi.fn(() => {
      return async () => {
        expect(hasServerAccessToken).toBe(true);
        clientInitializationAttempts += 1;
        if (clientInitializationAttempts === 1) {
          throw databaseOpenError;
        }
      };
    });
    const store = mockStoreFactory({
      actions: {
        authAction: {doSilentLogout: actionRoot.authAction.doSilentLogout},
        clientAction: {doInitializeClient},
        localStorageAction: {setLocalStorage: vi.fn().mockReturnValue(asyncNoop)},
        selfAction: {fetchSelf: vi.fn().mockReturnValue(asyncNoop)},
      },
      core: {login, logout},
    })({});

    const firstLoginError = await store.dispatch(actionRoot.authAction.doLogin(loginData)).catch((error: unknown) => {
      return error;
    });

    expect(firstLoginError).toBeInstanceOf(LabeledError);
    expect(firstLoginError).toMatchObject({
      cause: databaseOpenError,
      label: LabeledError.GENERAL_ERRORS.CORE_CRYPTO_DATABASE_OPEN,
    });
    if (!(firstLoginError instanceof LabeledError)) {
      throw new Error('Expected a labeled CoreCrypto database open error');
    }
    const firstErrorCause = firstLoginError.cause;
    expect(firstErrorCause).toBe(databaseOpenError);
    expect(Object.prototype.propertyIsEnumerable.call(firstLoginError, 'cause')).toBe(false);
    if (isCoreCryptoDatabaseOpenError(firstErrorCause)) {
      expect(firstErrorCause.cause).toBe(databaseOpenCause);
      expect(Object.prototype.propertyIsEnumerable.call(firstErrorCause, 'cause')).toBe(false);
    }
    const firstFailedLoginAction = store.getActions().find(action => {
      return action.type === 'LOGIN_FAILED';
    });
    expect(firstFailedLoginAction?.error).toBe(firstLoginError);

    await store.dispatch(actionRoot.authAction.doLogin(loginData));

    expect(logout).toHaveBeenCalledTimes(2);
    expect(login).toHaveBeenCalledTimes(2);
    expect(doInitializeClient).toHaveBeenCalledTimes(2);
    expect(arrayLast(store.getActions())).toEqual(AuthActionCreator.successfulLogin());
  });

  it('labels a CoreCrypto database open error after SSO and stops the login loading state', async () => {
    const databaseOpenError = createCoreCryptoDatabaseOpenError(new Error('Opaque database open failure'));
    const doInitializeClient = vi.fn().mockReturnValue(async () => {
      throw databaseOpenError;
    });
    const store = mockStoreFactory({
      actions: {
        clientAction: {doInitializeClient},
        localStorageAction: {setLocalStorage: vi.fn().mockReturnValue(asyncNoop)},
        selfAction: {fetchSelf: vi.fn().mockReturnValue(asyncNoop)},
      },
      core: {init: vi.fn().mockResolvedValue(undefined)},
    })({});

    const loginError = await store
      .dispatch(actionRoot.authAction.doFinalizeSSOLogin({clientType: ClientType.PERMANENT}))
      .catch((error: unknown) => {
        return error;
      });

    expect(loginError).toBeInstanceOf(LabeledError);
    expect(loginError).toMatchObject({label: LabeledError.GENERAL_ERRORS.CORE_CRYPTO_DATABASE_OPEN});
    expect(store.getActions()).toEqual([
      AuthActionCreator.startLogin(),
      AuthActionCreator.failedLogin(loginError as Error),
    ]);
  });

  it('handles failed logout', async () => {
    const backendError = new Error() as any;
    backendError.code = HTTP_STATUS.FORBIDDEN;
    backendError.label = 'invalid-credentials';
    backendError.message = 'Missing token';
    const mockedCore = {
      logout: () => {
        return Promise.reject(backendError);
      },
    };
    const store = mockStoreFactory({
      actions: {},
      apiClient: {},
      core: mockedCore,
    })({});
    await store.dispatch(actionRoot.authAction.doLogout());

    expect(store.getActions()).toEqual([AuthActionCreator.failedLogout(backendError)]);
  });

  it('validates SSO code', async () => {
    const ssoCode = 'wire-uuid';
    const mockedApiClient = {
      api: {
        auth: {
          headInitiateLogin: () => {
            return Promise.resolve();
          },
        },
      },
    };

    const store = mockStoreFactory({
      apiClient: mockedApiClient,
    })({});
    await store.dispatch(actionRoot.authAction.validateSSOCode(ssoCode));
  });
});
