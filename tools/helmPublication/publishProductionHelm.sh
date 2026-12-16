#!/usr/bin/env bash

set -euo pipefail

: "${CHART_REPOSITORY_NAME:?CHART_REPOSITORY_NAME is required}"
: "${CHART_REPOSITORY_URL:?CHART_REPOSITORY_URL is required}"
: "${HELM_CHART_VERSION:?HELM_CHART_VERSION is required}"
: "${DOCKER_IMAGE_TAG:?DOCKER_IMAGE_TAG is required}"
: "${OCI_REPOSITORY:?OCI_REPOSITORY is required}"
: "${QUAY_USERNAME:?QUAY_USERNAME is required}"
: "${QUAY_PASSWORD:?QUAY_PASSWORD is required}"

helm plugin install https://github.com/hypnoglow/helm-s3.git --version 0.15.1
helm repo add "${CHART_REPOSITORY_NAME}" "${CHART_REPOSITORY_URL}"
helm repo update

chart_package_directory="${RUNNER_TEMP}/webapp-chart"
chart_archive="${chart_package_directory}/webapp-${HELM_CHART_VERSION}.tgz"
mkdir -p "${chart_package_directory}"

published_chart_count() {
  helm search repo "${CHART_REPOSITORY_NAME}/webapp" --version "${HELM_CHART_VERSION}" --output json |
    jq -e --arg name "${CHART_REPOSITORY_NAME}/webapp" --arg version "${HELM_CHART_VERSION}" --arg image "${DOCKER_IMAGE_TAG}" \
      '[.[] | select(.name == $name and .version == $version and .app_version == $image)] | length'
}

# Reuse the S3 archive on retries so OCI receives the same bytes.
published="$(published_chart_count)"
if [[ "$published" == 1 ]]; then
  helm pull "${CHART_REPOSITORY_NAME}/webapp" --version "${HELM_CHART_VERSION}" --destination "${chart_package_directory}"
else
  helm package ./charts/webapp --version "${HELM_CHART_VERSION}" --app-version "${DOCKER_IMAGE_TAG}" \
    --destination "${chart_package_directory}"
  helm s3 push --relative "${chart_archive}" "${CHART_REPOSITORY_NAME}"
  helm repo update
  [[ "$(published_chart_count)" == 1 ]] || { echo 'Chart missing from S3 index' >&2; exit 1; }
fi

printf '%s' "${QUAY_PASSWORD}" | helm registry login quay.io --username "${QUAY_USERNAME}" --password-stdin
trap 'helm registry logout quay.io' EXIT
helm push "${chart_archive}" "${OCI_REPOSITORY}" 2>&1 | tee "${RUNNER_TEMP}/helm-push.log"
chart_digest="$(awk '/^Digest: / {print $2}' "${RUNNER_TEMP}/helm-push.log")"
[[ "${chart_digest}" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo 'Missing OCI chart digest' >&2; exit 1; }
echo "chart_digest=${chart_digest}" >> "${GITHUB_OUTPUT}"

echo "helm_chart_version=${HELM_CHART_VERSION}" >> "${GITHUB_OUTPUT}"
