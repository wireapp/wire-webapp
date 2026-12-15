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

# Only development charts need to fetch the last published pre-release version to determine the next pre-release version.
# Official releases and maintenance simply set the chart version to the app version.
set -euo pipefail

latest="$(helm search repo charts-webapp/webapp --devel --versions --output json |
  jq -r 'first(.[] | .version | select(test("^[0-9]+\\.[0-9]+\\.[0-9]+-pre\\.[0-9]+$"))) // empty')"

if [[ -z "$latest" ]]; then
  echo 'No published WebApp -pre.N chart found' >&2
  exit 1
fi

source_version="$(yq -Mr '.version' ./charts/webapp/Chart.yaml)"
comparison="$(./bin/semver compare "$source_version" "$latest")"
if [[ "$comparison" == 1 ]]; then
  next_minor="$(./bin/semver bump minor "$source_version")"
  ./bin/semver bump prerelease pre.1 "$next_minor"
else
  ./bin/semver bump prerelease "$latest"
fi
