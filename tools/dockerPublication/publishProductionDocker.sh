#!/usr/bin/env bash

set -euo pipefail

: "${DOCKER_PASSWORD:?DOCKER_PASSWORD is required}"
: "${DOCKER_USERNAME:?DOCKER_USERNAME is required}"
: "${DOCKER_REPOSITORY:?DOCKER_REPOSITORY is required}"
: "${PRODUCTION_IMAGE_TAG_OUTPUT_PATH:?PRODUCTION_IMAGE_TAG_OUTPUT_PATH is required}"
: "${PRODUCTION_TAG:?PRODUCTION_TAG is required}"
: "${RELEASE_COMMIT_SHA:?RELEASE_COMMIT_SHA is required}"

script_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

expected_image_tag="$(node "${script_directory}/pushDocker.mts" "${PRODUCTION_TAG}" --print-image-tag)"
expected_release_commit_short_sha="${RELEASE_COMMIT_SHA:0:7}"
if [[ "${expected_image_tag}" != *"${expected_release_commit_short_sha}"* ]]; then
  echo "Expected immutable image tag does not contain ${expected_release_commit_short_sha}: ${expected_image_tag}" >&2
  exit 1
fi

immutable_image_reference="${DOCKER_REPOSITORY}:${expected_image_tag}"
stable_image_reference="${DOCKER_REPOSITORY}:${PRODUCTION_TAG}"
maintenance_manifest() {
  local manifest
  if manifest="$(docker manifest inspect "$1" 2>&1)"; then
    jq -ceS 'select(.schemaVersion == 2)' <<<"${manifest}"
  elif grep -Eiq 'manifest unknown|no such manifest|manifest not found' <<<"${manifest}"; then
    echo absent
  else
    echo "Unable to inspect $1: ${manifest}" >&2
    return 1
  fi
}

echo "${DOCKER_PASSWORD}" | docker login --username "${DOCKER_USERNAME}" --password-stdin quay.io

if [[ "${MAINTENANCE_RELEASE:-false}" == 'true' ]]; then
  immutable_manifest="$(maintenance_manifest "${immutable_image_reference}")"
  alias_manifest="$(maintenance_manifest "${stable_image_reference}")"
  if [[ "${immutable_manifest}" == absent ]]; then
    if [[ "${alias_manifest}" != absent ]]; then
      echo "Maintenance alias exists without its immutable image." >&2
      exit 1
    fi

    node "${script_directory}/pushDocker.mts" "${PRODUCTION_TAG}" "${PRODUCTION_IMAGE_TAG_OUTPUT_PATH}" --immutable-only
    [[ "$(<"${PRODUCTION_IMAGE_TAG_OUTPUT_PATH}")" == "${expected_image_tag}" ]]
    # pushDocker logs out after publishing the immutable tag.
    echo "${DOCKER_PASSWORD}" | docker login --username "${DOCKER_USERNAME}" --password-stdin quay.io
    immutable_manifest="$(maintenance_manifest "${immutable_image_reference}")"
    [[ "${immutable_manifest}" != absent ]]
    alias_manifest="$(maintenance_manifest "${stable_image_reference}")"
  fi

  if [[ "${alias_manifest}" == absent ]]; then
    docker pull "${immutable_image_reference}"
    docker tag "${immutable_image_reference}" "${stable_image_reference}"
    docker push "${stable_image_reference}"
    alias_manifest="$(maintenance_manifest "${stable_image_reference}")"
  fi
  if [[ "${alias_manifest}" != "${immutable_manifest}" ]]; then
    echo "Maintenance image alias ${stable_image_reference} already points to different content." >&2
    exit 1
  fi
elif docker manifest inspect "${immutable_image_reference}" >/dev/null 2>&1; then
  echo "Reusing existing immutable image ${immutable_image_reference}."
  docker manifest inspect "${immutable_image_reference}" >/dev/null
  docker pull "${immutable_image_reference}"
  docker tag "${immutable_image_reference}" "${stable_image_reference}"
  docker push "${stable_image_reference}"
else
  echo "Building immutable image ${immutable_image_reference} from the downloaded context."
  rm -f "${PRODUCTION_IMAGE_TAG_OUTPUT_PATH}"
  node "${script_directory}/pushDocker.mts" "${PRODUCTION_TAG}" "${PRODUCTION_IMAGE_TAG_OUTPUT_PATH}"
  captured_image_tag="$(<"${PRODUCTION_IMAGE_TAG_OUTPUT_PATH}")"

  if [[ "${captured_image_tag}" != "${expected_image_tag}" ]]; then
    echo "Docker script produced ${captured_image_tag}, expected ${expected_image_tag}." >&2
    exit 1
  fi
fi

docker manifest inspect "${immutable_image_reference}" >/dev/null
docker logout quay.io

echo "docker_image_tag=${expected_image_tag}" >> "${GITHUB_OUTPUT}"
