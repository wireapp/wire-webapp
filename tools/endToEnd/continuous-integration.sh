#!/usr/bin/env bash

set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
webapp_root="${repository_root}/apps/webapp"
test_root="${webapp_root}/test/e2eTests"
report_root="${webapp_root}/playwright-report"
playwright_binary="${repository_root}/node_modules/.bin/playwright"

function require_file() {
  local required_file_path="${1:?A required E2E source path is required}"

  if [[ ! -f "${required_file_path}" ]]; then
    echo "The E2E source contract requires ${required_file_path}." >&2
    exit 1
  fi
}

function write_path_output() {
  local output_name="${1:?A path output name is required}"
  local output_value="${2:?A path output value is required}"

  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
    printf '%s=%s\n' "${output_name}" "${output_value}" >> "${GITHUB_OUTPUT}"
  else
    printf '%s=%s\n' "${output_name}" "${output_value}"
  fi
}

function emit_paths() {
  require_file "${webapp_root}/playwright.config.ts"
  require_file "${test_root}/.env.tpl"
  require_file "${test_root}/specs/criticalFlow/startupHasNoConsoleErrors.spec.ts"
  require_file "${test_root}/scripts/sendPlaywrightResultsToTestiny.ts"

  write_path_output playwrightConfig "apps/webapp/playwright.config.ts"
  write_path_output startupTest "apps/webapp/test/e2eTests/specs/criticalFlow/startupHasNoConsoleErrors.spec.ts"
  write_path_output environmentTemplate "apps/webapp/test/e2eTests/.env.tpl"
  write_path_output environmentFile "apps/webapp/test/e2eTests/.env"
  write_path_output reportRoot "apps/webapp/playwright-report"
  write_path_output blobReportRoot "apps/webapp/playwright-report/blob-reports"
}

function run_playwright() {
  if [[ ! -x "${playwright_binary}" ]]; then
    echo "The E2E source contract requires its installed Playwright CLI at ${playwright_binary}. Run setup first." >&2
    exit 1
  fi

  "${playwright_binary}" "$@"
}

function install_dependencies() {
  cd "${repository_root}"
  npm clean-install
  npm exec --no -- just setup
}

function merge_reports() {
  cd "${webapp_root}"

  run_playwright merge-reports \
    --config ./playwright.config.ts \
    playwright-report/blob-reports

  rm -rf "${report_root}/blob-reports"
}

function publish_test_results() {
  local test_run_name="${1:?A Testiny run name is required}"
  local testiny_script="${test_root}/scripts/sendPlaywrightResultsToTestiny.ts"

  require_file "${report_root}/report.json"
  require_file "${testiny_script}"
  node "${testiny_script}" \
    --report "${report_root}/report.json" \
    --run-name "${test_run_name}"
}

case "${1:-}" in
  contract-version)
    printf 'wire-e2e-v1\n'
    ;;
  paths)
    emit_paths
    ;;
  setup)
    install_dependencies
    ;;
  playwright)
    shift
    run_playwright "$@"
    ;;
  test)
    shift
    run_playwright test "$@"
    ;;
  merge)
    merge_reports
    ;;
  publish-test-results)
    publish_test_results "${2-}"
    ;;
  *)
    echo 'Usage: tools/endToEnd/continuous-integration.sh {contract-version|paths|setup|playwright|test|merge|publish-test-results}' >&2
    exit 2
    ;;
esac
