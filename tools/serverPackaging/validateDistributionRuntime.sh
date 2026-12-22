#!/usr/bin/env bash

set -euo pipefail

context_directory="${1:?Distribution context path is required}"
source_commit_sha="${2:?Validated distribution source commit is required}"

if ! git cat-file -e "${source_commit_sha}^{commit}"; then
  echo "Cannot inspect distribution source commit: ${source_commit_sha}" >&2
  exit 1
fi

# Use the immutable source's production recipe, not the contents of the downloaded
# artifact. Phase 1 sources also had an opt-in bundle recipe but deployed tsc output.
source_build_recipes=''
if git cat-file -e "${source_commit_sha}:justfile" 2>/dev/null; then
  source_build_recipes="$(git show "${source_commit_sha}:justfile")"
fi

required_runtime_paths=(
  apps/server/Dockerfile
  run.sh
  .env.defaults
  apps/server/dist/index.js
)
validate_maintenance_docker_inputs='false'

function require_context_file() {
  local required_context_path="${1:?A required historical Docker input is required}"

  if [[ ! -f "${context_directory}/${required_context_path}" ]]; then
    echo "Required historical Docker input is missing: ${required_context_path} (source ${source_commit_sha})" >&2
    return 1
  fi

  if [[ "${required_context_path}" == '.npmrc' ]]; then
    return 0
  fi

  if [[ ! -s "${context_directory}/${required_context_path}" ]]; then
    echo "Required historical Docker input is empty: ${required_context_path} (source ${source_commit_sha})" >&2
    return 1
  fi
}

function verify_source_yarn_directory() {
  local source_yarn_directory="${1:?A source-owned Yarn directory is required}"
  local tracked_source_files
  local expected_context_paths
  local actual_context_paths
  local tracked_source_file
  local context_file

  tracked_source_files="$(git ls-tree -r --name-only "${source_commit_sha}" -- "${source_yarn_directory}")"
  if [[ -z "${tracked_source_files}" ]]; then
    echo "The immutable source has no tracked Yarn files under ${source_yarn_directory}: ${source_commit_sha}." >&2
    return 1
  fi

  while IFS= read -r tracked_source_file; do
    require_context_file "${tracked_source_file}"
    context_file="${context_directory}/${tracked_source_file}"
    if ! git show "${source_commit_sha}:${tracked_source_file}" | cmp - "${context_file}"; then
      echo "Historical Docker input does not match immutable source file ${tracked_source_file} (source ${source_commit_sha})." >&2
      return 1
    fi
  done <<< "${tracked_source_files}"

  expected_context_paths="$(printf '%s\n' "${tracked_source_files}" | LC_ALL=C sort)"
  actual_context_paths="$(find "${context_directory}/${source_yarn_directory}" -type f -print | while IFS= read -r context_file; do printf '%s\n' "${context_file#${context_directory}/}"; done | LC_ALL=C sort)"

  if [[ "${actual_context_paths}" != "${expected_context_paths}" ]]; then
    echo "Historical Docker context files under ${source_yarn_directory} do not match the tracked files in immutable source ${source_commit_sha}." >&2
    return 1
  fi
}

function verify_historical_docker_inputs() {
  local dockerfile_source
  local dockerfile_path="${context_directory}/apps/server/Dockerfile"

  if ! git show "${source_commit_sha}:apps/server/Dockerfile" | cmp - "${dockerfile_path}"; then
    echo "Historical Dockerfile does not match immutable source ${source_commit_sha}." >&2
    return 1
  fi

  dockerfile_source="$(git show "${source_commit_sha}:apps/server/Dockerfile")"

  if grep -Fq 'yarn workspaces focus @wireapp/server --production' <<< "${dockerfile_source}"; then
    require_context_file package.json
    require_context_file yarn.lock
    require_context_file .yarnrc.yml
    require_context_file .npmrc
    require_context_file bin/yarn
    require_context_file apps/server/package.json
    require_context_file libraries/config/package.json
    require_context_file libraries/config/lib/index.js

    verify_source_yarn_directory .yarn/releases
    verify_source_yarn_directory .yarn/patches
  elif grep -Fq 'npm clean-install --omit=dev --workspace=@wireapp/server --include-workspace-root=false --ignore-scripts' <<< "${dockerfile_source}"; then
    require_context_file package.json
    require_context_file package-lock.json
    require_context_file .npmrc
    require_context_file apps/server/package.json
    require_context_file libraries/config/package.json
    require_context_file libraries/config/lib/index.js
  else
    echo "Historical Dockerfile for source ${source_commit_sha} uses an unsupported dependency installation recipe. Add an explicit validation profile before release line publication." >&2
    return 1
  fi
}

if grep -Eq '^package-server-public:.*[[:space:]]build-server-bundle([[:space:]]|$)' <<< "${source_build_recipes}"; then
  required_runtime_paths+=(apps/server/dist/index.js.map apps/server/dist/dbs/GeoLite2-Country.mmdb)
else
  # Historical Dockerfiles install dependencies from their source-era manifests.
  required_runtime_paths+=(package.json apps/server/package.json)
  # Additional source-era context files need to exist; an empty .npmrc is valid.
  for historical_context_path in "${@:3}"; do
    if [[ "${historical_context_path}" == '--validate-maintenance-docker-inputs' ]]; then
      validate_maintenance_docker_inputs='true'
      continue
    fi

    if [[ ! -f "${context_directory}/${historical_context_path}" ]]; then
      echo "Required historical distribution context file is missing: ${context_directory}/${historical_context_path} (source ${source_commit_sha})" >&2
      exit 1
    fi
  done

  if [[ "${validate_maintenance_docker_inputs}" == 'true' ]]; then
    verify_historical_docker_inputs
  fi
fi

for runtime_path in "${required_runtime_paths[@]}"; do
  if [[ ! -f "${context_directory}/${runtime_path}" ]] || [[ ! -s "${context_directory}/${runtime_path}" ]]; then
    echo "Required distribution runtime file is missing or empty: ${context_directory}/${runtime_path} (source ${source_commit_sha})" >&2
    exit 1
  fi
done
