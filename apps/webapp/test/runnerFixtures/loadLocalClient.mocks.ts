declare const vi: typeof import('vitest').vi;

// These cases exercise Axios error classification with the real constructors.
if (typeof jest !== 'undefined') {
  jest.dontMock('axios');
} else {
  vi.doUnmock('axios');
}

export {};
