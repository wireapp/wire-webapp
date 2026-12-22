# Repository tooling

Repository-owned tooling belongs under `tools/<capability>/`, grouped by the capability it implements. A capability directory may contain implementation, application-owned command models, automation entrypoints, shell orchestration, configuration, and the tests for that tooling.

Tests belong beside the tooling capability they exercise. Repository automation should invoke capability-owned entrypoints directly; new tooling must not default to the root `bin/` directory.

The root `bin/` directory is reserved for small, intentionally stable repository-wide command wrappers invoked as `./bin/<name>` or added to `PATH`. It currently contains `bin/semver`.

Application-local directories such as `apps/*/bin/` are governed separately and are outside this repository-wide convention.

## Native ECMAScript modules

The root package uses native ECMAScript modules. Regular `.js` and `.ts` files inherit the package module format within their package scope. Explicit `.mjs`, `.mts`, `.cjs` and `.cts` extensions declare the module format independently of the surrounding package. Direct Node.js TypeScript execution does not require the `.mts` extension. Prefer standard package `exports` and `imports` resolution instead of declaration path mappings or bundler package-entry aliases. The i18next-scanner configuration stays `i18next-scanner.config.cjs` because the installed scanner loads it with `require()` and then mutates the configuration object.

The Express server runs as native ECMAScript modules. Development-only dependencies retain intentional scoped `createRequire()` boundaries in `apps/server/server.ts` for Rspack and `apps/server/index.ts` for the browser opener, keeping them out of the production bundle.

The manual **Generate test reports** workflow saves execution logs for each Vitest project. The **Unit tests** CI job runs `just test-ci` to enforce coverage thresholds and upload the unified report.
