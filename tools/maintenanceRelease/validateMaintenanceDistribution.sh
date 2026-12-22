#!/usr/bin/env bash

set -euo pipefail

: "${DISTRIBUTION_ARTIFACT_PATH:?DISTRIBUTION_ARTIFACT_PATH is required}"
: "${DISTRIBUTION_CONTEXT_PATH:?DISTRIBUTION_CONTEXT_PATH is required}"
: "${DISTRIBUTION_ARTIFACT_NAME:?DISTRIBUTION_ARTIFACT_NAME is required}"
: "${EXPECTED_MAINTENANCE_COMMIT_SHA:?EXPECTED_MAINTENANCE_COMMIT_SHA is required}"
: "${EXPECTED_APPLICATION_VERSION:?EXPECTED_APPLICATION_VERSION is required}"
: "${MAINTENANCE_LINE_KEY:?MAINTENANCE_LINE_KEY is required}"
: "${MAINTENANCE_TAG:?MAINTENANCE_TAG is required}"
: "${SOURCE_PRODUCTION_TAG:?SOURCE_PRODUCTION_TAG is required}"
: "${SOURCE_WORKFLOW_RUN_ID:?SOURCE_WORKFLOW_RUN_ID is required}"

script_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
workflow_source_directory="$(cd "${script_directory}/../.." && pwd)"
archive_path="${DISTRIBUTION_ARTIFACT_PATH}/maintenance-docker-context.tar.gz"
manifest_path="${DISTRIBUTION_ARTIFACT_PATH}/distribution-manifest.json"
tag_ref="refs/tags/${MAINTENANCE_TAG}"

validated_application_version="$(node "${workflow_source_directory}/tools/releaseCli/maintenanceReleaseCli.mts" \
  application-version "${MAINTENANCE_TAG}")"

legacy_maintenance_tag='false'
if node "${workflow_source_directory}/tools/releaseCli/releaseMetadataCli.mts" \
  validate-maintenance-tag "${MAINTENANCE_TAG}" >/dev/null 2>&1; then
  legacy_maintenance_tag='true'
fi

if [[ "${validated_application_version}" != "${EXPECTED_APPLICATION_VERSION}" ]]; then
  echo "Release line tag ${MAINTENANCE_TAG} does not identify application version ${EXPECTED_APPLICATION_VERSION}." >&2
  exit 1
fi

node "${workflow_source_directory}/tools/releaseCli/releaseMetadataCli.mts" \
  validate-maintenance-source "${MAINTENANCE_LINE_KEY}" "${SOURCE_PRODUCTION_TAG}" >/dev/null

if [[ "$(git cat-file -t "${tag_ref}")" != 'tag' ]]; then
  echo "Release line tag ${MAINTENANCE_TAG} is not annotated." >&2
  exit 1
fi

maintenance_tag_commit_sha="$(git rev-parse --verify "${tag_ref}^{commit}")"
maintenance_tag_object_sha="$(git rev-parse --verify "${tag_ref}")"
checked_out_commit_sha="$(git rev-parse --verify HEAD)"

if [[ "${maintenance_tag_commit_sha}" != "${EXPECTED_MAINTENANCE_COMMIT_SHA}" ]] ||
  [[ "${checked_out_commit_sha}" != "${EXPECTED_MAINTENANCE_COMMIT_SHA}" ]]; then
  echo "Release line tag ${MAINTENANCE_TAG} does not resolve to the expected source commit." >&2
  exit 1
fi

tag_annotation="$(git for-each-ref --format='%(contents)' "${tag_ref}")"
if [[ "${legacy_maintenance_tag}" == 'true' ]]; then
  tag_source_workflow_run_id="$(awk -F': ' '$1 == "Source workflow run ID" { print substr($0, index($0, ": ") + 2); exit }' <<< "${tag_annotation}")"
  tag_distribution_artifact_name="$(awk -F': ' '$1 == "Distribution artifact" { print substr($0, index($0, ": ") + 2); exit }' <<< "${tag_annotation}")"
  tag_archive_checksum="$(awk -F': ' '$1 == "Distribution archive SHA-256" { print substr($0, index($0, ": ") + 2); exit }' <<< "${tag_annotation}")"
  tag_ebs_artifact_checksum="$(awk -F': ' '$1 == "EBS artifact SHA-256" { print substr($0, index($0, ": ") + 2); exit }' <<< "${tag_annotation}")"
  tag_validation_status="$(awk -F': ' '$1 == "Maintenance validation" { print substr($0, index($0, ": ") + 2); exit }' <<< "${tag_annotation}")"
  tag_source_production_tag="$(awk -F': ' '$1 == "Source Production tag" { print substr($0, index($0, ": ") + 2); exit }' <<< "${tag_annotation}")"
else
  release_identity_json="$(node "${workflow_source_directory}/tools/releaseCli/maintenanceReleaseCli.mts" \
    classify-maintenance-tag \
    --tag-name "${MAINTENANCE_TAG}" \
    --tag-object-sha "${maintenance_tag_object_sha}" \
    --commit-sha "${maintenance_tag_commit_sha}" \
    --annotation "${tag_annotation}")"
  tag_source_workflow_run_id="$(jq --raw-output '.sourceWorkflowRunId' <<< "${release_identity_json}")"
  tag_distribution_artifact_name="$(jq --raw-output '.distributionArtifactName' <<< "${release_identity_json}")"
  tag_archive_checksum="$(jq --raw-output '.distributionArchiveChecksum' <<< "${release_identity_json}")"
  tag_ebs_artifact_checksum="$(jq --raw-output '.ebsArtifactChecksum' <<< "${release_identity_json}")"
  tag_validation_status='passed'
  tag_source_production_tag="$(jq --raw-output '.sourceProductionTag' <<< "${release_identity_json}")"
  tag_application_version="$(jq --raw-output '.applicationVersion' <<< "${release_identity_json}")"
  tag_maintenance_line_key="$(jq --raw-output '.maintenanceLineKey' <<< "${release_identity_json}")"
  tag_release_track="$(jq --raw-output '.releaseTrack' <<< "${release_identity_json}")"
fi
if [[ "${tag_source_workflow_run_id}" != "${SOURCE_WORKFLOW_RUN_ID}" ]] ||
  [[ "${tag_distribution_artifact_name}" != "${DISTRIBUTION_ARTIFACT_NAME}" ]] ||
  [[ "${tag_source_production_tag}" != "${SOURCE_PRODUCTION_TAG}" ]] ||
  [[ "${tag_validation_status}" != 'passed' ]]; then
  echo "Release line tag ${MAINTENANCE_TAG} does not record the validated source workflow and artifact." >&2
  exit 1
fi

if [[ "${legacy_maintenance_tag}" == 'false' ]]; then
  if [[ "${tag_application_version}" != "${EXPECTED_APPLICATION_VERSION}" ]] ||
    [[ "${tag_maintenance_line_key}" != "${MAINTENANCE_LINE_KEY}" ]] ||
    [[ "${tag_release_track}" != "${EXPECTED_RELEASE_TRACK}" ]]; then
    echo "Release line tag ${MAINTENANCE_TAG} has incomplete or inconsistent release metadata." >&2
    exit 1
  fi
fi

node "${workflow_source_directory}/tools/releaseCli/maintenanceReleaseCli.mts" \
  validate-distribution-artifact-name \
  --distribution-artifact-name "${tag_distribution_artifact_name}" \
  --maintenance-tag "${MAINTENANCE_TAG}" >/dev/null

node "${workflow_source_directory}/tools/releaseCli/releaseMetadataCli.mts" \
  validate-maintenance-source "${MAINTENANCE_LINE_KEY}" "${tag_source_production_tag}" >/dev/null

if [[ ! -f "${archive_path}" ]] || [[ ! -f "${manifest_path}" ]]; then
  echo 'Distribution artifact is missing its context archive or identity manifest.' >&2
  exit 1
fi

actual_docker_context_checksum="$(sha256sum "${archive_path}" | awk '{print $1}')"

if [[ "${actual_docker_context_checksum}" != "${tag_archive_checksum}" ]]; then
  echo 'Release line Docker context checksum does not match the immutable tag metadata.' >&2
  exit 1
fi

mkdir -p "${DISTRIBUTION_CONTEXT_PATH}"
tar -xzf "${archive_path}" -C "${DISTRIBUTION_CONTEXT_PATH}"

actual_ebs_artifact_checksum="$(sha256sum "${DISTRIBUTION_CONTEXT_PATH}/apps/server/dist/s3/ebs.zip" | awk '{print $1}')"

if [[ "${actual_ebs_artifact_checksum}" != "${tag_ebs_artifact_checksum}" ]]; then
  echo 'Release line EBS artifact checksum does not match the immutable tag metadata.' >&2
  exit 1
fi

node "${workflow_source_directory}/tools/releaseCli/maintenanceReleaseCli.mts" \
  validate-distribution \
  --manifest-path "${manifest_path}" \
  --artifact-metadata-path "${DISTRIBUTION_CONTEXT_PATH}/apps/server/dist/version.json" \
  --maintenance-tag "${MAINTENANCE_TAG}" \
  --maintenance-line-key "${MAINTENANCE_LINE_KEY}" \
  --application-version "${EXPECTED_APPLICATION_VERSION}" \
  --source-production-tag "${SOURCE_PRODUCTION_TAG}" \
  --release-track "${EXPECTED_RELEASE_TRACK}" \
  --distribution-artifact-name "${DISTRIBUTION_ARTIFACT_NAME}" \
  --maintenance-commit-sha "${EXPECTED_MAINTENANCE_COMMIT_SHA}" \
  --source-run-id "${SOURCE_WORKFLOW_RUN_ID}" \
  --ebs-checksum "${actual_ebs_artifact_checksum}" \
  --context-checksum "${actual_docker_context_checksum}"

(
  cd "${workflow_source_directory}"
  BUILD_ARTIFACT_PATH="${DISTRIBUTION_CONTEXT_PATH}/apps/server/dist/s3/ebs.zip" \
    EXPECTED_COMMIT="${EXPECTED_MAINTENANCE_COMMIT_SHA}" \
    EXPECTED_VERSION="${EXPECTED_APPLICATION_VERSION}" \
    npx just validate-build-artifact
)

bash "${script_directory}/../serverPackaging/validateDistributionRuntime.sh" \
  "${DISTRIBUTION_CONTEXT_PATH}" "${maintenance_tag_commit_sha}" --validate-maintenance-docker-inputs

echo "maintenance_tag_commit_sha=${maintenance_tag_commit_sha}" >> "${GITHUB_OUTPUT}"
echo "maintenance_artifact_name=${tag_distribution_artifact_name}" >> "${GITHUB_OUTPUT}"
echo "application_version=${EXPECTED_APPLICATION_VERSION}" >> "${GITHUB_OUTPUT}"
