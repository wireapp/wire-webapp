import {vi} from 'vitest';

type AmplifyMockModule = {
  readonly amplify: {
    readonly publish: ReturnType<typeof vi.fn>;
    readonly subscribe: ReturnType<typeof vi.fn>;
    readonly unsubscribe: ReturnType<typeof vi.fn>;
  };
};

export function createAmplifyMockModule(): AmplifyMockModule {
  return {amplify: {publish: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn()}};
}
