# Repository tooling

Repository-owned tooling belongs under `tools/<capability>/`, grouped by the capability it implements. A capability directory may contain implementation, application-owned command models, automation entrypoints, shell orchestration, configuration, and the tests for that tooling.

Tests belong beside the tooling capability they exercise. Repository automation should invoke capability-owned entrypoints directly; new tooling must not default to the root `bin/` directory.

The root `bin/` directory is reserved for small, intentionally stable repository-wide command wrappers invoked as `./bin/<name>` or added to `PATH`. It currently contains `bin/semver`.

Application-local directories such as `apps/*/bin/` are governed separately and are outside this repository-wide convention.

## Native ECMAScript modules

Standalone Node.js tools and configurations use `.mjs` or `.mts` extensions while the root package remains CommonJS. The i18next-scanner configuration stays `i18next-scanner.config.cjs` because the installed scanner loads it with `require()` and then mutates the configuration object.

The Express server remains CommonJS. `apps/server/server.ts` uses `createRequire()` to synchronously load the development Rspack configuration.

The manual **Generate test reports** workflow saves execution logs for each Vitest project. The **Unit tests** CI job runs `just test-ci` to enforce coverage thresholds and upload the unified report.
