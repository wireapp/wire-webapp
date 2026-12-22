#!/usr/bin/env bash
# Wire
# Copyright (C) 2020 Wire Swiss GmbH
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program. If not, see http://www.gnu.org/licenses/.
#

set -euo pipefail

if [[ "${1:-}" != 'prerelease' || "$#" -ne 2 ]]; then
  echo 'Usage: chartNextVersion.sh prerelease <published-charts-json-path>' >&2
  exit 1
fi

script_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
published_charts_path="${2}"
source_chart_version="$(yq -Mr '.version' ./charts/webapp/Chart.yaml)"

"${script_directory}/../productionDistribution/runProductionDistributionCli.sh" \
  next-development-helm-chart-version \
  --charts-path "${published_charts_path}" \
  --source-chart-version "${source_chart_version}"
