import {fn} from '@vitest/spy';

type AmplifyMockModule = {
  readonly amplify: {
    readonly publish: ReturnType<typeof fn>;
    readonly subscribe: ReturnType<typeof fn>;
    readonly unsubscribe: ReturnType<typeof fn>;
  };
};

export function createAmplifyMockModule(): AmplifyMockModule {
  return {amplify: {publish: fn(), subscribe: fn(), unsubscribe: fn()}};
}
