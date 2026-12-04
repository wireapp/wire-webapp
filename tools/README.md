# Repository tooling

Repository-owned tooling belongs under `tools/<capability>/`, grouped by the capability it implements. A capability directory may contain implementation, application-owned command models, automation entrypoints, shell orchestration, configuration, and the tests for that tooling.

Tests belong beside the tooling capability they exercise. Repository automation should invoke capability-owned entrypoints directly; new tooling must not default to the root `bin/` directory.

The root `bin/` directory is reserved for small, intentionally stable repository-wide command wrappers invoked as `./bin/<name>` or added to `PATH`. It currently contains `bin/semver`.

Application-local directories such as `apps/*/bin/` are governed separately and are outside this repository-wide convention.

## Native ECMAScript modules

Standalone Node.js tools and configurations use `.mjs` or `.mts` extensions while the root package remains CommonJS. The i18next-scanner configuration stays `i18next-scanner.config.cjs` because the installed scanner loads it with `require()` and then mutates the configuration object.

The root Jest configuration and Express server remain CommonJS during this step. `apps/webapp/jest.config.ts` uses `createRequire()` to read the shared root Jest configuration, and `apps/server/server.ts` uses it to synchronously load the development Rspack configuration while the server migration is deferred.
