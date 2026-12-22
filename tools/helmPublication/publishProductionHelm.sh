#!/usr/bin/env bash

set -euo pipefail

: "${APPLICATION_VERSION:?APPLICATION_VERSION is required}"
: "${CHART_REPOSITORY_NAME:?CHART_REPOSITORY_NAME is required}"
: "${CHART_REPOSITORY_URL:?CHART_REPOSITORY_URL is required}"
: "${DOCKER_IMAGE_TAG:?DOCKER_IMAGE_TAG is required}"
: "${RUNNER_TEMP:?RUNNER_TEMP is required}"
: "${GITHUB_OUTPUT:?GITHUB_OUTPUT is required}"

export AWS_REGION="${AWS_REGION:-eu-west-1}"

script_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repository_path="${CHART_REPOSITORY_URL#s3://}"
repository_bucket="${repository_path%%/*}"
repository_prefix=''
if [[ "${repository_path}" == */* ]]; then
  repository_prefix="${repository_path#*/}"
fi
repository_prefix="${repository_prefix%/}"
index_object_key="index.yaml"
if [[ -n "${repository_prefix}" ]]; then
  index_object_key="${repository_prefix}/${index_object_key}"
fi

fetch_repository_object() {
  local object_key="${1}"
  local destination_path="${2}"
  local response

  if response="$(aws s3api get-object --region "${AWS_REGION}" --bucket "${repository_bucket}" --key "${object_key}" "${destination_path}" 2>&1)"; then
    printf '%s' "${response}"

    return 0
  fi

  if [[ "${response}" == *'(404)'* || "${response}" == *'NoSuchKey'* ]]; then
    return 2
  fi

  printf '%s\n' "${response}" >&2

  return 1
}

verify_chart_archive_identity() {
  local archive_path="${1}"
  local chart_version="${2}"
  local image_tag="${3}"
  local chart_metadata
  local actual_chart_version
  local actual_image_tag

  chart_metadata="$(helm show chart "${archive_path}")"
  actual_chart_version="$(yq -r '.version' <<< "${chart_metadata}")"
  actual_image_tag="$(yq -r '.appVersion' <<< "${chart_metadata}")"

  if [[ "${actual_chart_version}" != "${chart_version}" ]]; then
    echo "Helm archive has chart version ${actual_chart_version}, expected ${chart_version}." >&2
    return 1
  fi

  if [[ "${actual_image_tag}" != "${image_tag}" ]]; then
    echo "Helm archive has image tag ${actual_image_tag}, expected ${image_tag}." >&2
    return 1
  fi
}

verify_chart_archive_contents() {
  local expected_archive_path="${1}"
  local published_archive_path="${2}"

  if ! python3 - "${expected_archive_path}" "${published_archive_path}" <<'PYTHON'
import sys
import tarfile
from pathlib import PurePosixPath


def read_chart_archive(archive_path):
    chart_members = {}

    with tarfile.open(archive_path, mode="r:gz") as chart_archive:
        for chart_member in chart_archive.getmembers():
            normalized_member_name = chart_member.name
            while normalized_member_name.startswith("./"):
                normalized_member_name = normalized_member_name[2:]

            member_path = PurePosixPath(normalized_member_name)
            if member_path.is_absolute() or any(part in ("", ".", "..") for part in member_path.parts):
                raise ValueError(f"Invalid chart archive member path: {chart_member.name}")

            if len(member_path.parts) == 0 or member_path.parts[0] != "webapp":
                raise ValueError(f"Unexpected chart archive member: {chart_member.name}")

            normalized_member_name = str(member_path)
            if normalized_member_name in chart_members:
                raise ValueError(f"Duplicate chart archive member: {normalized_member_name}")

            if chart_member.isdir():
                chart_members[normalized_member_name] = ("directory", None)
                continue

            if not chart_member.isfile():
                raise ValueError(f"Non-regular chart archive member: {normalized_member_name}")

            member_stream = chart_archive.extractfile(chart_member)
            if member_stream is None:
                raise ValueError(f"Unable to read chart archive member: {normalized_member_name}")

            chart_members[normalized_member_name] = ("file", member_stream.read())

    return chart_members


try:
    expected_chart_members = read_chart_archive(sys.argv[1])
    published_chart_members = read_chart_archive(sys.argv[2])
except (OSError, tarfile.TarError, ValueError) as archive_error:
    print(archive_error, file=sys.stderr)
    sys.exit(1)

if expected_chart_members != published_chart_members:
    sys.exit(1)
PYTHON
  then
    echo 'Existing Helm chart archive has content that differs from the selected release.' >&2
    return 1
  fi
}

mkdir -p "${RUNNER_TEMP}"
work_directory="$(mktemp -d "${RUNNER_TEMP}/production-webapp-chart.XXXXXX")"
trap 'rm -rf "${work_directory}"' EXIT
index_path="${work_directory}/index.yaml"
index_response="$(fetch_repository_object "${index_object_key}" "${index_path}")"
index_etag="$(jq --raw-output '.ETag' <<< "${index_response}")"

if [[ -z "${index_etag}" || "${index_etag}" == 'null' ]]; then
  echo 'The S3 Helm repository index does not contain an ETag.' >&2
  exit 1
fi

index_chart_entries_path="${work_directory}/published-webapp-charts.json"
yq --output-format=json '.entries.webapp // []' "${index_path}" > "${index_chart_entries_path}"
if ! jq -e 'type == "array" and all(.[]; (.version | type == "string") and ((.appVersion == null) or (.appVersion | type == "string")) and (.urls | type == "array") and (.digest | type == "string"))' \
  "${index_chart_entries_path}" >/dev/null; then
  echo 'The S3 Helm repository index contains invalid WebApp chart metadata.' >&2
  exit 1
fi
cli_chart_entries_path="${work_directory}/published-webapp-charts-for-selector.json"
jq '[.[] | {version: .version, app_version: (.appVersion // "")}]' "${index_chart_entries_path}" > "${cli_chart_entries_path}"

helm_action="$(
  "${script_directory}/../productionDistribution/runProductionDistributionCli.sh" \
    select-helm-chart \
    --charts-path "${cli_chart_entries_path}" \
    --release-version "${APPLICATION_VERSION}" \
    --image-tag "${DOCKER_IMAGE_TAG}"
)"

expected_archive_sha256=''
case "${helm_action}" in
  reuse:*)
    selected_chart_version="${helm_action#reuse:}"
    if [[ "${selected_chart_version}" == *:* ]]; then
      expected_archive_sha256="${selected_chart_version#*:}"
      selected_chart_version="${selected_chart_version%%:*}"
    fi
    chart_was_indexed='true'
    echo "Reusing existing Helm chart version ${selected_chart_version}."
    ;;
  publish:*)
    selected_chart_version="${helm_action#publish:}"
    chart_was_indexed='false'
    ;;
  *)
    echo "Unknown Helm publication action: ${helm_action}" >&2
    exit 1
    ;;
esac

chart_archive_path=''
expected_published_archive_sha256=''
if [[ -z "${expected_archive_sha256}" ]]; then
  chart_package_directory="${work_directory}/package"
  mkdir -p "${chart_package_directory}"
  chart_archive_path="${chart_package_directory}/webapp-${selected_chart_version}.tgz"
  helm package ./charts/webapp \
    --version "${selected_chart_version}" \
    --app-version "${DOCKER_IMAGE_TAG}" \
    --destination "${chart_package_directory}"
  chart_package_sha256="$(sha256sum "${chart_archive_path}" | awk '{print $1}')"
  expected_published_archive_sha256="${chart_package_sha256}"
fi

chart_object_key="webapp-${selected_chart_version}.tgz"
if [[ -n "${repository_prefix}" ]]; then
  chart_object_key="${repository_prefix}/${chart_object_key}"
fi
existing_chart_archive_path="${work_directory}/existing-webapp-chart.tgz"
existing_chart_object='false'
if fetch_repository_object "${chart_object_key}" "${existing_chart_archive_path}" >/dev/null; then
  existing_chart_object='true'
else
  fetch_status=$?
  if [[ "${fetch_status}" != '2' ]]; then
    exit "${fetch_status}"
  fi
fi

if [[ "${chart_was_indexed}" == 'true' && "${existing_chart_object}" != 'true' ]]; then
  echo "Helm index contains ${selected_chart_version}, but its S3 archive is missing." >&2
  exit 1
fi

if [[ "${existing_chart_object}" == 'true' ]]; then
  verify_chart_archive_identity "${existing_chart_archive_path}" "${selected_chart_version}" "${DOCKER_IMAGE_TAG}"

  actual_archive_sha256="$(sha256sum "${existing_chart_archive_path}" | awk '{print $1}')"
  if [[ -n "${expected_archive_sha256}" ]]; then
    if [[ "${actual_archive_sha256}" != "${expected_archive_sha256}" ]]; then
      echo "Historical Helm archive ${selected_chart_version} does not match its published SHA-256." >&2
      exit 1
    fi
  else
    verify_chart_archive_contents "${chart_archive_path}" "${existing_chart_archive_path}"
  fi

  expected_published_archive_sha256="${actual_archive_sha256}"
  chart_archive_path="${existing_chart_archive_path}"
else
  put_error=''
  if ! put_error="$(aws s3api put-object \
    --region "${AWS_REGION}" \
    --bucket "${repository_bucket}" \
    --key "${chart_object_key}" \
    --body "${chart_archive_path}" \
    --if-none-match '*' 2>&1)"; then
    echo "Unable to create immutable Helm chart archive: ${put_error}" >&2
    echo 'Retry the distribution to verify any chart archive created by a concurrent publisher.' >&2
    exit 1
  fi
fi

if [[ "${chart_was_indexed}" != 'true' ]]; then
  chart_index_directory="${work_directory}/indexed-chart"
  mkdir -p "${chart_index_directory}"
  cp "${chart_archive_path}" "${chart_index_directory}/webapp-${selected_chart_version}.tgz"
  helm repo index "${chart_index_directory}" --merge "${index_path}"

  index_put_error=''
  if ! index_put_error="$(aws s3api put-object \
    --region "${AWS_REGION}" \
    --bucket "${repository_bucket}" \
    --key "${index_object_key}" \
    --body "${chart_index_directory}/index.yaml" \
    --content-type 'application/x-yaml' \
    --if-match "${index_etag}" 2>&1)"; then
    echo "Unable to update the Helm repository index against ETag ${index_etag}: ${index_put_error}" >&2
    echo 'Retry the distribution to merge the immutable chart archive with the latest index.' >&2
    exit 1
  fi
fi

verified_index_path="${work_directory}/verified-index.yaml"
fetch_repository_object "${index_object_key}" "${verified_index_path}" >/dev/null
verified_index_entries_path="${work_directory}/verified-webapp-charts.json"
yq --output-format=json '.entries.webapp // []' "${verified_index_path}" > "${verified_index_entries_path}"

if ! jq -e --arg chart_version "${selected_chart_version}" --arg image_tag "${DOCKER_IMAGE_TAG}" \
  '[.[] | select(.version == $chart_version)] as $matches | ($matches | length == 1) and ($matches[0].appVersion == $image_tag) and ($matches[0].urls == ["webapp-" + $chart_version + ".tgz"]) and ($matches[0].digest | test("^[0-9a-f]{64}$"))' \
  "${verified_index_entries_path}" >/dev/null; then
  echo 'Published WebApp Helm index entry does not match the selected chart, image, digest or relative URL.' >&2
  exit 1
fi

verified_archive_path="${work_directory}/verified-webapp-chart.tgz"
fetch_repository_object "${chart_object_key}" "${verified_archive_path}" >/dev/null
verify_chart_archive_identity "${verified_archive_path}" "${selected_chart_version}" "${DOCKER_IMAGE_TAG}"
verified_archive_sha256="$(sha256sum "${verified_archive_path}" | awk '{print $1}')"
index_archive_sha256="$(jq --raw-output --arg chart_version "${selected_chart_version}" \
  '.[] | select(.version == $chart_version) | .digest' "${verified_index_entries_path}")"

if [[ "${verified_archive_sha256}" != "${index_archive_sha256}" ]]; then
  echo 'Published Helm index digest does not match the chart archive.' >&2
  exit 1
fi

if [[ "${verified_archive_sha256}" != "${expected_published_archive_sha256}" ]]; then
  echo 'Published Helm archive does not match the package or verified existing chart archive.' >&2
  exit 1
fi

if [[ -n "${expected_archive_sha256}" && "${verified_archive_sha256}" != "${expected_archive_sha256}" ]]; then
  echo "Published historical Helm archive ${selected_chart_version} changed unexpectedly." >&2
  exit 1
fi

echo "helm_chart_version=${selected_chart_version}" >> "${GITHUB_OUTPUT}"
