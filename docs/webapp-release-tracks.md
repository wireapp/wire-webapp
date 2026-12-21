# WebApp historical release tracks

## Before activation

Keep `WEBAPP_RELEASE_TRACKS_ENABLED` unset until release owners have verified all the following.

- Deploy the readers and tag writers together on `main`. Finish older release runs first. The historical annotation list ends at `v1.6.0`. If the active `release/1.7.0` ships using the older writer, verify its tag and add its exact annotation and regression test before merging these readers. Alternatively, finish it through the updated workflow from `main`.
- Restrict Production deployments and distribution, tag creation, and package synchronization credentials to reviewed workflows on trusted refs. An older workflow on `release/*` can accept a stable tag by name. Block older revisions and reruns, including previously approved jobs with access to those credentials. Verify the restrictions with a denied request before enabling tracks. An input check in the new workflow cannot protect an old revision.
- Protect `v*` against unauthorized creation, updates and deletion. Require reviewed track changes and forbid history rewrites. Verify registry write restrictions, shared action access and the dedicated maintenance validation environment.

An administrator can then set the repository variable `WEBAPP_RELEASE_TRACKS_ENABLED` to `true`. Clear it to stop new dispatches. This does not cancel runs already in progress.

## Create a track only when needed

For a supported historical series starting at 1.0, create `release/X.Y` at the commit of its latest hosted Production patch. For a migration, use the reviewed descendant containing the existing backports. Verify ancestry and review the complete delta. Stop on any existing destination, competing reservation or omitted release. Existing three-part branches matching their published Production tags are closed reservations and can stay. Keep the original refs.

For [AVS update #23597](https://github.com/wireapp/wire-webapp/pull/23597), confirm review approval and run the following checks after migration approval.

```sh
rtk git fetch --no-tags origin refs/heads/maintenance/v1.2.1-avs refs/tags/v1.2.1:refs/tags/v1.2.1
rtk git ls-remote origin refs/heads/maintenance/v1.2.1-avs refs/heads/release/1.2 'refs/heads/release/1.2.*' 'refs/tags/v1.2.*'
rtk git rev-parse 'v1.2.1^{commit}'
rtk git merge-base --is-ancestor v1.2.1 dbf1cafab9b83475f513b0ba237e5d2cad338f6c
rtk git merge-base --is-ancestor 79bac21c820103b47f4fdbe0c3b3053c2e5b208d dbf1cafab9b83475f513b0ba237e5d2cad338f6c
rtk git diff v1.2.1 dbf1cafab9b83475f513b0ba237e5d2cad338f6c
```

Expect the source branch at the exact SHA above, `v1.2.1` at `b87e1580a8a35019e55026bedbea78bd592f1816`, both ancestry checks to succeed and only the AVS change from 10.5.19 to 10.5.54 in the WebApp manifest and lockfile plus the follow-up Jest initialization fix in `CallingRepository.test.ts`. Review that additional commit as well. Stop on any discrepancy. After approval, create the ref once and verify it points at the same SHA.

```sh
rtk gh api --method POST repos/wireapp/wire-webapp/git/refs -f ref=refs/heads/release/1.2 -f sha=dbf1cafab9b83475f513b0ba237e5d2cad338f6c
rtk git ls-remote --heads origin refs/heads/release/1.2
```

For subsequent fixes, cherry-pick only the reviewed fix onto a branch based on the track and merge a reviewed pull request targeting the track. Preserve its historical build script and E2E contract.

## Publish and repair

1. In Actions select **Release Maintenance WebApp** from **main**, enter `release/1.2`, check **prerelease**, confirm and give a public, non-sensitive reason. Leave the optional customer branch empty unless explicitly authorized. Check the resolved commit and version in the run.
2. Verify the blocking precommit tests, annotated `v1.2.2-rc.1`, checksums, Quay image and matching Helm chart. Confirm that hosted targets and the default wire-builds branches were untouched.
3. Verify the track still points at the approved candidate. Repeat from **main** with **prerelease** clear for `v1.2.2`. This separately builds and validates `1.2.2`. A changed head includes new changes and requires review. Direct stable publication also works without step 1.
4. If publication fails after tagging, use **Repair WebApp maintenance distribution** from **main** with the exact tag and same optional branch. It verifies the original run and retained checksums and reuses the validated archive. Stop if evidence is missing or expired (90 days). Never recreate the tag or rebuild to repair it.

## Release Manager boundary

The [pinned Wire actions](https://github.com/wireapp/wire-rm-actions/tree/1879eef853f3b9c5d55872c9fcfe04583db9d9bf) supply release source and version selection. The WebApp distribution manifest binds the build and validation evidence for repair. Registration remains separate. Current S3 charts retain their independent chart version and image reference.

Before registration, agree the component mapping, compatibility declaration, release notes and GA/RC policy with Release Manager owners. Verify publication environment and OIDC authorization, immutable image and OCI chart digests, track commit and run provenance, and the shared component release manifest. An archive checksum cannot stand in for a registry digest. Verify downstream rollout behavior before sending any notification. This workflow does not notify Release Manager or publish a GitHub Release.
