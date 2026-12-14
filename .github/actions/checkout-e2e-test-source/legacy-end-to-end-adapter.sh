#!/usr/bin/env bash

set -euo pipefail

repository_root="$(pwd)"
webapp_root="${repository_root}/apps/webapp"
report_root="${webapp_root}/playwright-report"
compatibility_profile="${E2E_COMPATIBILITY_PROFILE:?The selected legacy E2E profile is required}"

function resolve_legacy_paths() {
  case "${compatibility_profile}" in
    legacy-yarn-nx|legacy-npm-nx|legacy-npm-just-build-libraries|legacy-npm-just-snake-case)
      test_root="${webapp_root}/test/e2e_tests"
      startup_test="${test_root}/specs/CriticalFlow/startupHasNoConsoleErrors.spec.ts"
      testiny_script="${test_root}/scripts/send-playwright-results-to-testiny.ts"
      ;;
    legacy-npm-just-camel-case)
      test_root="${webapp_root}/test/e2eTests"
      startup_test="${test_root}/specs/criticalFlow/startupHasNoConsoleErrors.spec.ts"
      testiny_script="${test_root}/scripts/sendPlaywrightResultsToTestiny.ts"
      ;;
    *)
      echo "Unsupported legacy E2E compatibility profile '${compatibility_profile}'." >&2
      exit 1
      ;;
  esac

  playwright_config="${webapp_root}/playwright.config.ts"
  environment_template="${test_root}/.env.tpl"

  for required_source_path in \
    "${playwright_config}" \
    "${environment_template}" \
    "${startup_test}" \
    "${testiny_script}"; do
    if [[ ! -f "${required_source_path}" ]]; then
      echo "Legacy E2E profile '${compatibility_profile}' requires source file ${required_source_path}. The selected profile does not match the checked out test source." >&2
      exit 1
    fi
  done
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
  resolve_legacy_paths

  write_path_output playwrightConfig "${playwright_config#${repository_root}/}"
  write_path_output startupTest "${startup_test#${repository_root}/}"
  write_path_output environmentTemplate "${environment_template#${repository_root}/}"
  write_path_output environmentFile "${test_root#${repository_root}/}/.env"
  write_path_output reportRoot "apps/webapp/playwright-report"
  write_path_output blobReportRoot "apps/webapp/playwright-report/blob-reports"
}

function run_playwright() {
  case "${compatibility_profile}" in
    legacy-yarn-nx)
      "${repository_root}/bin/yarn" playwright "$@"
      ;;
    legacy-npm-nx|legacy-npm-just-build-libraries|legacy-npm-just-snake-case|legacy-npm-just-camel-case)
      npm exec --no -- playwright "$@"
      ;;
    *)
      echo "Unsupported legacy E2E compatibility profile '${compatibility_profile}'." >&2
      exit 1
      ;;
  esac
}

function install_dependencies() {
  cd "${repository_root}"

  case "${compatibility_profile}" in
    legacy-yarn-nx)
      ./bin/yarn --immutable
      ./bin/yarn nx run webapp:build-libs
      ;;
    legacy-npm-nx)
      npm clean-install
      npm exec --no -- nx run webapp:build-libs
      ;;
    legacy-npm-just-build-libraries)
      npm clean-install
      npm exec --no -- just setup
      npm exec --no -- just build-libraries
      ;;
    legacy-npm-just-snake-case|legacy-npm-just-camel-case)
      npm clean-install
      npm exec --no -- just setup
      ;;
    *)
      echo "Unsupported legacy E2E compatibility profile '${compatibility_profile}'." >&2
      exit 1
      ;;
  esac
}

function publish_test_results() {
  local test_run_name="${1:?A Testiny run name is required}"

  resolve_legacy_paths
  if [[ ! -f "${report_root}/report.json" ]]; then
    echo "The merged Playwright JSON report is missing at ${report_root}/report.json." >&2
    exit 1
  fi

  node "${testiny_script}" \
    --report "${report_root}/report.json" \
    --run-name "${test_run_name}"
}

case "${1:-}" in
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
    cd "${webapp_root}"
    run_playwright merge-reports --config ./playwright.config.ts playwright-report/blob-reports
    rm -rf "${report_root}/blob-reports"
    ;;
  publish-test-results)
    publish_test_results "${2-}"
    ;;
  *)
    echo 'Usage: legacy-end-to-end-adapter.sh {paths|setup|playwright|test|merge|publish-test-results}' >&2
    exit 2
    ;;
esac
