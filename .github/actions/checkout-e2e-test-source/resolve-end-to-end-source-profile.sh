#!/usr/bin/env bash

set -euo pipefail

source_root="${1:?A checked out E2E source root is required}"
source_compatibility_identity="${2:-}"
source_contract="${source_root}/tools/endToEnd/continuous-integration.sh"

if [[ -f "${source_contract}" ]]; then
  if [[ "$(bash "${source_contract}" contract-version)" != 'wire-e2e-v1' ]]; then
    echo "E2E source entry point ${source_contract} does not implement wire-e2e-v1." >&2
    exit 1
  fi

  printf 'source-contract-v1\n'
  exit 0
fi

case "${source_compatibility_identity}" in
  2026-09-23.1-production)
    printf 'legacy-yarn-nx\n'
    ;;
  v1.1.0|release/1.1.0)
    printf 'legacy-npm-nx\n'
    ;;
  v1.2.0|v1.2.1|release/1.2.0|release/1.2.1)
    printf 'legacy-npm-just-build-libraries\n'
    ;;
  v1.3.0|release/1.3.0)
    printf 'legacy-npm-just-snake-case\n'
    ;;
  v1.4.0|release/1.4.0)
    printf 'legacy-npm-just-camel-case\n'
    ;;
  *)
    echo "E2E source ${source_root} has no wire-e2e-v1 entry point and source identity '${source_compatibility_identity}' has no supported legacy profile. Add the source-owned E2E contract or explicitly support this immutable source identity in resolve-end-to-end-source-profile.sh." >&2
    exit 1
    ;;
esac
