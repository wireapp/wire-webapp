# Repository Structure

This is a monorepo with two applications managed with Just. Dependency management is centralized in the root npm project, using a single `package.json` and `package-lock.json` for application and build dependencies. Runtime application dependencies belong in root `dependencies`; development-only types and tooling belong in root `devDependencies`.

The application structure is:

```
apps/
├── webapp/           # React frontend application
└── server/           # Node.js/Express backend API
```

## Communication core

Located in `apps/webapp/src/script/core/`, the communication core provides:
- Account authentication and management
- WebSocket connections for real-time communication
- Protocol message handling (send/receive Protobuf messages)
- Cryptographic operations for secure messaging

The webapp uses these modules for all backend communication. When making changes to core functionality:
- Run unit tests: `npx just test`

## Vitest tests

Ordinary `*.test.*` and `*.spec.*` files are discovered automatically under `apps/server/`, `apps/webapp/{bin,src,test}/` and `tools/`. Adding a test there does not require a Vitest config edit. Vitest selects the environment from the project directory, not the test file extension. The `node` project covers server, tooling, webapp build scripts and the platform-independent `apiClient`, `logger` and `outbox` directories. The `webapp` project uses jsdom by default under `apps/webapp/src/` and `apps/webapp/test/`, excluding those three Node directories and `src/script/core/`. The `core-lib` project keeps its specialized Core Crypto boundary. Add `/** @vitest-environment node */` only when a webapp test depends on Node runtime behavior that fails under jsdom.

Import only the focused setup a suite needs. React Testing Library tests normally import `reactTestSetup` from `apps/webapp/test/vitest/`; it sets React's act environment and registers cleanup once per test. Suites with custom cleanup ordering import `reactActTestSetup` and retain their local cleanup. Import `@testing-library/jest-dom/vitest` for its matchers, `testIdAttributeTestSetup` for `data-uie-name` queries, and `intersectionObserverTestSetup` when a suite needs the observer stub. Import `core-js/full/reflect` before modules that need decorator metadata, and `core-js/stable/structured-clone` when the test exercises structured cloning. Import `wireEnvMock` before modules that read runtime configuration, and `teamStateTestSetup` when a suite resolves the TeamState token. Add browser capability stubs such as `cryptoMock`, `resizeObserver.mock`, or `webRtcMock` only to suites that need them.

Tests under `apps/webapp/src/script/core/` use the `core-lib` project and its Core Crypto fixture. A small retained set of genuine multi-service application integration suites still imports `webappLegacyTestSetup` for existing application services and container registrations, including authentication and navigation flows, application preferences and stores, and asset, message, calling, or notification workflows. Keep new suites on focused setup and explicit dependencies. For rendering, prefer React Testing Library's render and wrapper options, `ThemeProvider` or `StyledApp` when its extra behavior is needed, explicit root context, and translation functions passed at the call site. Keep domain fixtures near the tests that use them instead of adding shared rendering or domain utility modules.
