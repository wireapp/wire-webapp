#!/usr/bin/env bash

set -euo pipefail

: "${DISTRIBUTION_CONTEXT_PATH:?DISTRIBUTION_CONTEXT_PATH is required}"
: "${EXPECTED_COMMIT_SHA:?EXPECTED_COMMIT_SHA is required}"
: "${PRODUCTION_TAG:?PRODUCTION_TAG is required}"
: "${SOURCE_RUN_ID:?SOURCE_RUN_ID is required}"

script_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "${PRODUCTION_TAG}" != v* ]]; then
  echo 'Production distribution requires a stable vX.Y.Z tag.' >&2
  exit 1
fi
node "${script_directory}/../releaseCli/releaseMetadataCli.mts" validate-webapp-production-tag "${PRODUCTION_TAG}" >/dev/null

git ls-remote --exit-code --tags origin "refs/tags/${PRODUCTION_TAG}" >/dev/null
git fetch --no-tags origin "refs/tags/${PRODUCTION_TAG}:refs/tags/${PRODUCTION_TAG}"

if [[ "$(git cat-file -t "refs/tags/${PRODUCTION_TAG}")" != 'tag' ]]; then
  echo "Production tag ${PRODUCTION_TAG} is not an annotated tag." >&2
  exit 1
fi

production_tag_commit_sha="$(git rev-parse "refs/tags/${PRODUCTION_TAG}^{commit}")"
manifest_path="${DISTRIBUTION_CONTEXT_PATH}/distribution-manifest.json"

validation_options=(
  --artifact-metadata-path "${DISTRIBUTION_CONTEXT_PATH}/apps/server/dist/version.json"
  --manifest-path "${manifest_path}"
  --production-tag "${PRODUCTION_TAG}"
  --production-tag-commit-sha "${production_tag_commit_sha}"
  --source-run-id "${SOURCE_RUN_ID}"
)

if [[ -n "${EXPECTED_COMMIT_SHA}" ]]; then
  validation_options+=(--expected-commit-sha "${EXPECTED_COMMIT_SHA}")
fi

"${script_directory}/runProductionDistributionCli.sh" \
  validate-manifest "${validation_options[@]}"

bash "${script_directory}/../serverPackaging/validateDistributionRuntime.sh" \
  "${DISTRIBUTION_CONTEXT_PATH}" "${production_tag_commit_sha}" package-lock.json .npmrc

cloud_artifact_checksum="$(jq --raw-output '.cloudArtifactChecksum' "${manifest_path}")"
actual_cloud_artifact_checksum="$(sha256sum "${DISTRIBUTION_CONTEXT_PATH}/apps/server/dist/s3/ebs.zip" | awk '{print $1}')"
if [[ "${actual_cloud_artifact_checksum}" != "${cloud_artifact_checksum}" ]]; then
  echo 'The distribution context EBS checksum does not match its manifest.' >&2
  exit 1
fi

{
  echo "production_tag_commit_sha=${production_tag_commit_sha}"
  echo "release_version=${PRODUCTION_TAG#v}"
  git for-each-ref --format='released_at=%(taggerdate:format:%Y-%m-%d)' "refs/tags/${PRODUCTION_TAG}"
} >> "${GITHUB_OUTPUT}"
