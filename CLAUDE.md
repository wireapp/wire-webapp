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

Import only the test setup a suite needs. React Testing Library tests normally import `reactTestSetup` from `apps/webapp/test/vitest/`. It sets React's act environment and registers cleanup once per test. Suites with custom cleanup ordering import only `reactActTestSetup` and retain their local cleanup. Existing legacy suites that use shared React cleanup import `reactCleanupTestSetup` before `webappLegacyTestSetup`. The legacy setup supplies the act lifecycle. Import `@testing-library/jest-dom/vitest` for its matchers, `testIdAttributeTestSetup` for `data-uie-name` queries, and `intersectionObserverTestSetup` when a suite needs the observer stub. Import `core-js/full/reflect` before modules that need decorator metadata. Import `wireEnvMock` before modules that read runtime configuration. Import `teamStateTestSetup` when a suite resolves the TeamState token.

Tests under `apps/webapp/src/script/core/` use the `core-lib` project and its Core Crypto fixture. Some existing application integration suites still import `webappLegacyTestSetup` for legacy services and singletons. New tests should avoid that bootstrap and use focused test fixtures unless they specifically test the legacy integration boundary.
