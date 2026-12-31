# Wire™

[![We are hiring](https://github.com/wireapp/wire/blob/master/assets/header-small.png?raw=true)](https://www.linkedin.com/company/wire-secure-communication/jobs/)

This repository is part of the source code of Wire. You can find more information at [wire.com](https://wire.com) or by contacting opensource@wire.com.

You can find the published source code at [github.com/wireapp/wire](https://github.com/wireapp/wire).

For licensing information, see the attached LICENSE file and the list of third-party licenses at [wire.com/legal/licenses/](https://wire.com/legal/licenses/).

If you compile the open source software that we make available from time to time to develop your own mobile, desktop, or web application, and cause that application to connect to our servers for any purposes, we refer to that resulting application as an "Open Source App". All Open Source Apps are subject to, and may only be used and/or commercialized in accordance with, the Terms of Use applicable to Wire Application, which can be found at https://wire.com/legal/#terms. Additionally, if you choose to build an Open Source App, certain restrictions apply, as follows:

a. You agree not to change the way the Open Source App connects and interacts with our servers;
b. You agree not to weaken any of the security features of the Open Source App;
c. You agree not to use our servers to store data for purposes other than the intended and original functionality of the Open Source App;
d. You acknowledge that you are solely responsible for any and all updates to your Open Source App.

For clarity, if you compile the open source software that we make available from time to time to develop your own mobile, desktop, or web application, and do not cause that application to connect to our servers for any purposes, then that application will not be deemed an Open Source App and the foregoing will not apply to that application.

No license is granted to the Wire trademark and its associated logos, all of which will continue to be owned exclusively by Wire Swiss GmbH. Any use of the Wire trademark and/or its associated logos is expressly prohibited without the express prior written consent of Wire Swiss GmbH.

# Monorepo Layout

- `apps/webapp/`: React client (Rspack internal, public production, and development), plus E2E tests and i18n files
- `apps/server/`: node/express wrapper that serves the built webapp and handles proxying
- `apps/server/configuration/`: configuration generators, environment contracts, and browser-safe build metadata functions
- `apps/webapp/src/script/core/`: communication core handling authentication, WebSocket connections, protocol messaging, and shared storage engines
- This remains a monorepo with two applications. Root-level tooling (`justfile` and `tools/`) provides commands for both applications, and dependency management is centralized in the root npm project using a single `package.json` and `package-lock.json`. Runtime application dependencies live in `dependencies`; development-only types and tooling live in `devDependencies`. Production artifacts run without installed npm packages.

Browser and release clients use Ky 2.3.0 through the `ky` package. Release diagnostics read the parsed HTTP response from Ky's `HTTPError.data` property and redact credentials before exposing GitHub error details. Commander remains on the root tooling's 15.x version; the former webapp 14.x declaration had no application or tooling imports.

Use `npx just --list` to discover repository tasks, including builds, development, type checks, unit tests, linting, E2E, and translation management.

# How to Build the Open Source Client

Prerequisites:

1. Install [Node.js](https://nodejs.org/)
1. Use Node.js 26.12.1, as pinned by `.nvmrc`.
1. Use npm 11.20.0, bundled with Node.js 26.12.1 and declared by the root `package.json` `packageManager` field.
1. The `devEngines` checks require Node.js `>=26.12.1 <27` and npm `>=11.20.0 <12` for `npm install` and `npm clean-install`.
1. Install Git 2.40 or newer, Git LFS 3.2 or newer, and `jq`. Run `git lfs install` to configure Git LFS for your account.

## 1. Install Dependencies & Fetch Configuration

1. Run `npm clean-install` to install dependencies from the committed root lockfile.
1. Run `npx just setup` to apply dependency patches, fetch the webapp configuration, generate React icons, and validate their types.
   - `configure-webapp` uses `apps/webapp/app-config/package.json` to select a config repository version (`wire-web-config-wire` or `wire-web-config-default`), then copies:
     - config content into `apps/webapp/resource/`
     - `.env.defaults` into repository root
   - Runtime priority is: process environment (for example AWS) > `.env` > `.env.defaults` > code fallback.

### Live captions

Live captions transcribe remote participants on the device with [tinyasr](https://github.com/dkaraush/tinyasr) (Apache-2.0). Run `npx just fetch-live-captions-engine` once to download the pinned engine and models, then set `FEATURE_ENABLE_LIVE_CAPTIONS="true"` in `.env`. The files are not part of the repository; a build contains them only when they were fetched before building.

### TypeScript compilers

A clean npm install exposes TypeScript 7 as the `tsc` command. Just recipes invoke `@typescript/native-compiler/bin/tsc` directly so rebuilding the TypeScript 6 compatibility package cannot redirect repository builds or watches. `tsc6` and the `typescript` package provide TypeScript 6 for tooling that still uses its compiler API, including typescript-eslint. The native compiler uses the `@typescript/native-compiler` alias because `@typescript/native` is reserved for a TypeScript 7.1 prerelease peer.

## 2. Build & Run

### Development

1. Copy `.env.localhost` to `.env` to override/extend defaults
1. Add the following entries to your hosts file (macOS / Linux: `/etc/hosts`, Windows 10: `%WINDIR%\system32\drivers\etc\hosts`):
   - `127.0.0.1 local.zinfra.io` (to connect with the staging backend)
   - `127.0.0.1 local.imai.wire.link` (to connect with the imai backend)
1. Run `npx just develop`; Just builds the server output, then starts the Express server and its TypeScript watcher. Rspack compiles the WebApp in memory and serves it at https://local.zinfra.io:8081/auth/ with React Fast Refresh.
1. Just recompiles server TypeScript changes with the native compiler watcher; `node --watch` restarts the compiled Express server when its output changes. `concurrently` stops sibling processes if any watcher exits.
1. In case you're facing a CORS issue after login when the app tries to fetch `self/consent` from the backend, append
   `FEATURE_CHECK_CONSENT="false"` to the env file

#### Install Self-Signed Certificate

If you would like your browser to trust the certificate from "local.wire.com"/"local.zinfra.io"/"local.imai.wire.link":

1. Download [mkcert](https://github.com/FiloSottile/mkcert/releases/latest) - Installation on Mac: `brew install mkcert` (refer to the latest [README.md](https://github.com/FiloSottile/mkcert))
2. Set the `CAROOT` environment variable to `<WebApp Dir>/apps/server/certificate`
3. Run `mkcert -install`

#### Environment Configuration

The application can be configured to connect to different environments by modifying the following environment variables in your `.env` file:

For the full environment variable reference, see [Environment Variables](https://github.com/wireapp/wire-webapp/blob/main/apps/server/configuration/README.md#environment-variables).

**Staging:**

```
APP_BASE="https://local.zinfra.io:8081"
BACKEND_REST="https://staging-nginz-https.zinfra.io"
BACKEND_WS="wss://staging-nginz-ssl.zinfra.io"
```

**Imai:**

```
APP_BASE="https://local.imai.wire.link:8081"
BACKEND_REST="https://nginz-https.imai.wire.link"
BACKEND_WS="https://nginz-ssl.imai.wire.link"
```

**Local:**

```
APP_BASE="http://localhost:8081"
BACKEND_REST="http://localhost:8080"
BACKEND_WS="ws://localhost:8080"
```

After updating the environment variables, the app will be available at the corresponding `APP_BASE` URL.

### Development bundle

Build a one-shot development-mode WebApp bundle with `npx just build-webapp-development`. The static files are written to `apps/webapp/dist/development`. This does not start the live development server: use `npx just develop` for the server with Rspack watch mode and hot reload.

### Production

Rspack bundles the application for internal and public production builds and local development.

1. Build only the internal Rspack WebApp assets: `npx just build-webapp-internal`
1. Type-check and bundle the production server with its runtime assets: `npx just build-server-bundle` (writes to `apps/server/build/bundle`)
1. Build and package the default internal Rspack release: `npx just package-server-internal`
   - This builds both the server and webapp (in production mode) and creates the deployment package at `apps/server/dist/s3/ebs.zip`
1. Build and package the default public Rspack release: `npx just package-server-public`
1. Start the server output from `apps/server/dist` (or build a Docker image with `npx just docker <tag>`)

Both packaging tasks reuse the minified Rspack server bundle and assemble it with the selected browser build into `apps/server/dist`. The artifact includes the server source map, GeoIP database, templates, certificates, robots, telemetry embed, environment defaults, and shared version metadata. The server source map stays alongside `index.js`, outside the HTTP static directories. Docker and Elastic Beanstalk launch Node with `--enable-source-maps` and install no npm packages. Local development continues to use TypeScript compilation and dependencies installed in the root npm project.

Telemetry's TypeScript implementation lives in `apps/webapp/src/script/telemetry`. The server copies the unmodified `countly-sdk-web/lib/countly.min.js` build dependency directly to `libs/wire/telemetry/embed.js`. Both HTML templates load this standalone SDK before the application bundles; telemetry initializes only when explicitly requested by the application.

**Note:** The `zip` command has been deprecated. Packaging is integrated into the build process via `npx just package-server-internal`.

After packaging, `npx just verify-server-package` extracts the ZIP outside the repository with no installed packages and checks startup, `/version`, `/config.js`, template rendering with GeoIP, private source maps, and mapped exception stacks. `npx just verify-server-bundle` also checks Rspack statistics for minification and unexpected external dependencies.

## Testing

All Vitest APIs must be explicitly imported directly from `vitest`. Implicit test runner globals, ambient test runner declarations and automatic imports are prohibited.

Ordinary tests are discovered by convention under `apps/server/`, `apps/webapp/{bin,src,test}/` and `tools/` using the `*.test.*` and `*.spec.*` filename patterns. Adding a test in these locations does not require a configuration change. Vitest selects the environment from the project directory, not the test file extension.

The `node` project runs tests under `apps/server/`, `tools/`, `apps/webapp/bin/` and the platform-independent `apps/webapp/src/script/{apiClient,logger,outbox}/` directories in Node.js. The `webapp` project uses jsdom for tests under `apps/webapp/src/` and `apps/webapp/test/`, excluding those Node directories and `apps/webapp/src/script/core/`. The `core-lib` project keeps the specialized Core Crypto test boundary. Webapp tests use jsdom by default, including tests of pure functions colocated with browser code. Add a `/** @vitest-environment node */` directive only when a test inside the webapp project depends on Node runtime behavior that fails under jsdom.

```typescript
/** @vitest-environment node */
```

Import only the focused setup each suite needs. React Testing Library suites normally import `reactTestSetup` from `apps/webapp/test/vitest/`; it sets React's act environment and registers cleanup once per test. Suites that need custom cleanup ordering import `reactActTestSetup` and retain their local cleanup. Import `@testing-library/jest-dom/vitest` for DOM matchers, `testIdAttributeTestSetup` when querying `data-uie-name`, and `intersectionObserverTestSetup` when a suite needs the observer stub. Import `core-js/full/reflect` before modules that need decorator metadata, and `core-js/stable/structured-clone` when a test exercises structured cloning. Import `wireEnvMock` before modules that read runtime configuration, and `teamStateTestSetup` when a suite resolves the TeamState token. Add browser capability stubs such as `cryptoMock`, `resizeObserver.mock`, or `webRtcMock` only to suites that need them.

The existing Core Crypto boundary remains the `core-lib` project. A small retained set of genuine multi-service application integration suites still imports `webappLegacyTestSetup` for existing application services and container registrations, including authentication and navigation flows, application preferences and stores, and asset, message, calling, or notification workflows. Keep new suites on focused setup and explicit dependencies. For rendering, prefer React Testing Library's render and wrapper options, `ThemeProvider` or `StyledApp` when its extra behavior is needed, explicit root context, and translation functions passed at the call site. Keep domain fixtures near the tests that use them instead of adding shared rendering or domain utility modules.

Configuration tests live alongside the generators and metadata functions in `apps/server/configuration/`. Run `npx just test --project node apps/server/configuration` to check them.

Run all unit tests:

```bash
npx just test
```

Run `npx just test-ci` for unified coverage with thresholds for the webapp, server, core, and API client. CI runs this command inside the network-isolation wrapper and uploads the HTML and LCOV reports from `target/coverage/`. Use `npx just test-watch` for watch mode and `npx just e2e-test` for Playwright.

Core tests run in the `core-lib` Node project with shared IndexedDB and localStorage setup. Run them with `npx just test --project core-lib`. Core coverage thresholds are 49% branches, 53% functions, and 62% lines and statements. Explicit service fixtures live in `src/script/util/test/createCoreTestFixture.ts`.

API-client source lives in `apps/webapp/src/script/apiClient/` and is compiled and watched directly by Rspack. Import individual source modules using relative paths. Browser adapters are passed at the webapp construction boundaries. Node tests pass the Node adapters explicitly and run with `npx just test --project node apps/webapp/src/script/apiClient`. Coverage thresholds are 50% branches, 40% functions, and 53% lines and statements. `tsconfig.api-client.json` preserves the source's stricter checks without emitting a separate library build. `APIClient.VERSION` retains the final standalone SDK version, `27.96.0`, independently of the webapp release version.

UI-kit components live in `apps/webapp/src/script/uiKit/` and are compiled and watched directly by Rspack. Import individual source modules using relative paths. Tests run in jsdom and import the focused React setup they need when they render components. Pure component logic colocated with UI-kit components also runs in jsdom. Run the tests with `npx just test --project webapp apps/webapp/src/script/uiKit`. The Emotion theme augmentation lives beside the components in `emotion.d.ts` and is included by the webapp TypeScript configurations.

Asset encryption uses the browser crypto implementation explicitly. Node asset tests pass the Node implementation through the existing asset functions and `AssetService` constructor. Core source changes are compiled and watched directly by Rspack, without a separate library build or watcher.

Other useful tasks:

- Lint: `npx just lint`
- ESLint only: `npx just eslint`
- Fix ESLint issues: `npx just eslint --fix`
- Type-check: `npx just type-check`
- E2E (Playwright): `npx just e2e-test` (for example, `npx just e2e-test --grep "@regression|@crit-flow-web"`)
- E2E UI mode: `npx just e2e-ui`

## CI Status

[![CI](https://github.com/wireapp/wire-webapp/actions/workflows/continuous-integration.yml/badge.svg?branch=main)](https://github.com/wireapp/wire-webapp/actions/workflows/continuous-integration.yml) [![styled with prettier](https://img.shields.io/badge/styled_with-prettier-ff69b4.svg)](https://github.com/prettier/prettier)

## Translations

All Wire translations are crowdsourced via [Crowdin](https://crowdin.com/projects/wire).

### Local translation tasks

Install dependencies with `npm clean-install` and run `npx just setup`. Create a [Crowdin personal access token](https://crowdin.com/settings#api-key), then set it in your shell:

```sh
export CROWDIN_PERSONAL_TOKEN="<personal-access-token>"
```

The committed `crowdin.yaml` is the CLI configuration. It keeps the Crowdin project ID and translation paths; authentication comes from `CROWDIN_PERSONAL_TOKEN`. Do not add credentials to the configuration file.

Use these Just recipes from the repository root:

- `npx just translate-extract` scans i18next strings in webapp JavaScript, HTML, and template files.
- `npx just translate-merge` extracts FormatJS strings and merges them into `apps/webapp/src/i18n/en-US.json` using the custom formatter.
- `npx just translate-validate` checks translation file structure and placeholder markers against the canonical English file.
- `npx just translate-upload` runs both source extraction steps and explicitly uploads source strings only. It does not upload translated locale files.
- `npx just translate-download` explicitly downloads translated locale files and validates their placeholders.

Uploads and downloads are opt-in local actions. After an English source change is reviewed and merged to `main`, the push workflow prepares the canonical source strings and uses the pinned Crowdin GitHub Action to upload sources. The manually dispatched pull workflow downloads translations, validates placeholders, and opens the existing translation pull request. These workflows remain separate from the local Just commands.

## Contributing

Contributions are welcome! Feel free to check our [issues page](https://github.com/wireapp/wire-webapp/issues).

The following commits will help you get started quickly with our code base:

- [Show a modal / pop-up](https://github.com/wireapp/wire-webapp/commit/00d3d120aacb3f36da80edd1ca829afc045331e9)
- [Sync setting between via backend](https://github.com/wireapp/wire-webapp/commit/3e4595a208189b7b6b51935fd2c41a74bbd16994)
