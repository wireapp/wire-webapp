# WebApp historical release lines

## Rename rollout

Before merging, pause dispatches and reruns. Check all three workflows, including the release and repair runs that call the reusable publisher. Each command must return no incomplete runs. Wait for any active runs to finish.

```sh
rtk gh api --paginate 'repos/wireapp/wire-webapp/actions/workflows/release-maintenance-webapp.yml/runs?per_page=100' --jq '.workflow_runs[] | select(.status != "completed") | [.id,.status]'
rtk gh api --paginate 'repos/wireapp/wire-webapp/actions/workflows/publish-maintenance-distribution.yml/runs?per_page=100' --jq '.workflow_runs[] | select(.status != "completed") | [.id,.status]'
rtk gh api --paginate 'repos/wireapp/wire-webapp/actions/workflows/repair-maintenance-distribution.yml/runs?per_page=100' --jq '.workflow_runs[] | select(.status != "completed") | [.id,.status]'
```

After merging, verify the registered filenames, IDs and states. In Actions, confirm that **Run workflow** offers `main` for the new release and repair workflows and is unavailable for the old names. Do not start a run to check this.

```sh
rtk gh workflow list --all --repo wireapp/wire-webapp
rtk gh api 'repos/wireapp/wire-webapp/actions/workflows?per_page=100' --jq '.workflows[] | select(.path | test("release-webapp-from-release-line|publish-release-line-distribution|repair-release-line-distribution|release-maintenance-webapp|publish-maintenance-distribution|repair-maintenance-distribution")) | [.id,.path,.state]'
rtk gh workflow view release-webapp-from-release-line.yml --repo wireapp/wire-webapp
rtk gh workflow view publish-release-line-distribution.yml --repo wireapp/wire-webapp
rtk gh workflow view repair-release-line-distribution.yml --repo wireapp/wire-webapp
```

GitHub may assign new workflow IDs after the renames. Resolve IDs from paths above instead of assuming they are preserved. If an old ID remains dispatchable or a new ID needs an activation-state change, get separate approval before changing its state. Check that historical runs and artifacts remain visible under their existing run IDs. Repair resolves the run ID recorded in the immutable release tag and downloads the validated artifact from that run, so a workflow filename change does not change the artifact lookup identity. The publisher remains reusable and has no manual trigger.

For automation, switch the release confirmation to `confirm_release`. Repair now takes `tag` and `confirm_repair`. The reusable publisher keeps its existing inputs.

### Required release-line checks

We trust authorized maintainers and reviewed workflows. These checks prevent accidental promotion of a distribution-only release through supported operations.

- Verify branch ruleset `19042743` protects the release line and tag ruleset `30199342` blocks updates and deletions of `v*` without bypass actors. Beta, Production and release-line jobs use the built-in GitHub token to create tags.
- Confirm `wire-webapp-prod` allows only `main`, requires review and prevents self-review. Keep regular Production approval outside the deployment queue so waiting for approval cannot delay emergency rollback.
- Verify rollback, redeployment, Production distribution repair and version synchronization reject release-line RC and GA tags. Check pending jobs and eligible historical reruns, including those from `main`. Reruns retain the original workflow revision. Stop if an older run can deploy a release-line version.
- Confirm blocking release-line E2E validation runs before tagging. Publication must use the validated artifact and repair must reuse it. Check that publishing the versioned image and chart does not trigger hosted deployment or update `wire-builds/main` or `wire-builds/dev`. Leave `wire_builds_branch` empty to skip all customer updates.

### Optional infrastructure hardening

Dedicated tag writers and creation restrictions, disabling administrator bypass, additional environments, OIDC migration and changes to shared AWS, registry or wire-builds permissions are separate initiatives. Revisit them before activation only if a specific supported path can bypass release isolation.

## Supported releases

Release operations start at `v1.0.0`. Keep earlier tags in Git. Ignore them during planning and never use them for rollback, redeployment or distribution repair. The bootstrap annotation on `v1.0.0` references the previous date-based release and remains valid. Only verified hosted SemVer releases qualify for hosted recovery. Existing SemVer-based maintenance tags retain their repair path.

Check the selected source's build commands before hosted recovery. The current jobs require npm and the `configure-webapp` and `package-server-public` just recipes. The original `v1.0.0` and `v1.1.0` trees lack those recipes. Both tags pass identity checks, but rebuilding them requires a separate source-compatible procedure.

## Create a release line only when needed

For a supported historical series starting at 1.0, create `release/X.Y` at the commit of its latest hosted Production patch. For an existing backport branch, use the reviewed descendant containing the backports. Verify ancestry and review the complete delta. Stop on any existing destination, competing reservation or omitted release. Existing three-part branches matching their published Production tags are closed reservations and can stay. Keep the original refs.

The following commands are the historical creation check for [AVS update #23597](https://github.com/wireapp/wire-webapp/pull/23597). They verify the original `release/1.2` head at `dbf1cafab9b83475f513b0ba237e5d2cad338f6c` and are not the expected head for current releases. Before a current dispatch, verify that the release line points at the reviewed current head and check the source tags.

```sh
rtk git fetch --no-tags origin refs/heads/maintenance/v1.2.1-avs refs/tags/v1.2.1:refs/tags/v1.2.1
rtk git ls-remote origin refs/heads/maintenance/v1.2.1-avs refs/heads/release/1.2 'refs/heads/release/1.2.*' 'refs/tags/v1.2.*'
rtk git rev-parse 'v1.2.1^{commit}'
rtk git merge-base --is-ancestor v1.2.1 dbf1cafab9b83475f513b0ba237e5d2cad338f6c
rtk git merge-base --is-ancestor 79bac21c820103b47f4fdbe0c3b3053c2e5b208d dbf1cafab9b83475f513b0ba237e5d2cad338f6c
rtk git diff v1.2.1 dbf1cafab9b83475f513b0ba237e5d2cad338f6c
```

Expect the source branch at the exact SHA above, `release/1.2` at that SHA, `v1.2.1` at `b87e1580a8a35019e55026bedbea78bd592f1816`, both ancestry checks to succeed and only the AVS change from 10.5.19 to 10.5.54 in the WebApp manifest and lockfile plus the follow-up Jest initialization fix in `CallingRepository.test.ts`. Review that additional commit as well. Stop on any discrepancy.

```sh
rtk git ls-remote --heads origin refs/heads/release/1.2
```

For subsequent fixes, cherry-pick only the reviewed fix onto a branch based on the release line and merge a reviewed pull request targeting that line. Preserve its historical build script and E2E contract.

## Publish and repair

1. In Actions select **Release WebApp from release line** from **main**. Set `source_branch` to `release/1.2`, check `prerelease`, set `confirm_release`, and give a public, non-sensitive `reason`. Leave `wire_builds_branch` empty. Check the resolved commit and version in the run.
2. Verify the blocking precommit tests, annotated `v1.2.3-rc.1`, checksums, Quay image and matching Helm chart. Confirm that hosted targets and the default wire-builds branches were untouched.
3. Verify the release line still points at the approved candidate. Repeat from **main** with **prerelease** clear for `v1.2.3`. This separately builds and validates `1.2.3`. A changed head includes new changes and requires review. Direct stable publication also works without step 1.
4. If publication fails after tagging, use **Repair WebApp release line distribution** from **main**. Set `tag` to the immutable release tag, set `confirm_repair`, and provide a non-sensitive `reason`. Leave `wire_builds_branch` empty unless repeating the same explicitly selected customer update. Repair verifies the original run and retained checksums and reuses the validated archive. Stop if evidence is missing or expired (90 days). Never recreate the tag or rebuild to repair it.

## Helm chart versions and repair compatibility

The validated application release version is the canonical version for a new release chart. New release-line RC and GA tags such as `v1.2.3-rc.1` and `v1.2.3` publish charts `1.2.3-rc.1` and `1.2.3`. The previously published release-line `v1.2.2` retains its pinned chart identity described below. The leading Git tag `v` is omitted from new chart versions. `appVersion` remains the exact immutable Docker image tag produced by the Docker publisher, including its configuration version and commit. The chart is packaged with explicit Helm version overrides and the checked-out `Chart.yaml` is left unchanged.

Development charts keep a separate `X.Y.Z-pre.N` sequence. Its allocator considers only charts in that namespace. Stable and RC chart versions do not change the development chart version.

Historical chart compatibility is an explicit set of release identities supported by publication evidence. Each entry pins the canonical application version, the original chart version, the exact immutable image tag in `appVersion`, and the verified archive digest. Distribution repair reuses the historical chart only when that complete identity matches. New or unlisted releases publish with the canonical application version. Both the regular Production distribution repair workflow and the dedicated release-line distribution repair workflow retain this behavior.

| Application release | Original chart version |
| --- | --- |
| `v1.0.0` | `0.8.0-pre.3789` |
| `v1.1.0` | `0.8.0-pre.3907` |
| `v1.2.0` | `0.8.0-pre.4021` |
| `v1.2.1` | `0.8.0-pre.4045` |
| `v1.2.2` | `0.8.0-pre.4442` |
| `v1.3.0` | `0.8.0-pre.4226` |
| `v1.4.0` | `0.8.0-pre.4264` |
| `v1.5.0` | `0.8.0-pre.4311` |
| `v1.6.0` | `0.8.0-pre.4384` |

Release-line `v1.2.2` at commit `a2f5b781d800996caaba26090597f3e06301d7d7` is pinned to chart `0.8.0-pre.4442`, `appVersion` `v1.2.2-v0.34.9-0-a2f5b78`, and archive SHA-256 `7718ed7e04120d2a024bdb685a910a6ea09f23c55a4956688bb0677c74d674ba`. This identity was verified in the [release publication run](https://github.com/wireapp/wire-webapp/actions/runs/51059368934/job/157652144885). A new `v1.2.3` release uses chart `1.2.3`. The historical `v1.2.2` chart remains at `0.8.0-pre.4442`.

The SemVer compatibility boundary starts at `v1.0.0`. Its original chart version `0.8.0-pre.3789`, `appVersion` `2026-10-06.1-production-v0.34.9-0-2dc009e`, and archive digest `22137b346446b1751585d98e921c0c65d3dd6e46048891959ec104c0c94058e5` remain pinned. Repair reuses this chart only when the verified immutable Docker image tag matches the archived `appVersion`; otherwise publication fails. Existing SemVer artifact validation remains mandatory, with no exception for the original artifact.

Previously published legacy maintenance releases may be repaired only when the exact immutable image is already present in one existing chart. They do not receive a newly allocated chart version. Missing chart archives, a conflicting chart identity or content, duplicate chart identities, and changed historical digests fail without replacing the archive.

The publisher creates a new chart archive with an S3 conditional write. Pinned historical repairs verify the existing chart metadata and archive digest without packaging a replacement. It merges the repository index against the observed ETag and verifies the final metadata, relative archive URL, digest and immutable image tag. After a conditional index write failure, a retry reuses the archive and reads the current index ETag before merging. `wire-builds` receives the actual verified S3 chart version. When WebApp metadata changes, wire-builds independently bumps its top-level build version; an exact no-op leaves that top-level version unchanged. The chart version does not replace the build version, and unrelated component metadata is preserved.

## Release Manager boundary

The [pinned Wire actions](https://github.com/wireapp/wire-rm-actions/tree/1879eef853f3b9c5d55872c9fcfe04583db9d9bf) supply release source and version selection. The WebApp distribution manifest binds the build and validation evidence for repair. Registration remains separate.

Before registration, agree the component mapping, compatibility declaration, release notes and GA/RC policy with Release Manager owners. Verify publication environment and OIDC authorization, immutable image and OCI chart digests, release-line commit and run provenance, and the shared component release manifest. An archive checksum cannot stand in for a registry digest. Verify downstream rollout behavior before sending any notification. The S3 Helm chart version aligns with the canonical application version for new SemVer releases while its `appVersion` retains the immutable image tag. This workflow does not notify Release Manager or publish a GitHub Release.
