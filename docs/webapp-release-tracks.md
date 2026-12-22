# WebApp historical release tracks

## Before activation

Keep **Release WebApp from release track** disabled in GitHub Actions until all rollout checks pass. Preserve the workflow file at `.github/workflows/release-maintenance-webapp.yml`. With approval, disable it before merging.

```sh
rtk gh workflow disable 328421269 --repo wireapp/wire-webapp
```

Run these checks immediately before and after the merge. Require ID `328421269`, the same path, state `disabled_manually` and no incomplete runs. Disabling does not cancel runs. If the ID or state changes, stop and secure the workflow before proceeding. Leave the track uncreated until the post-merge check passes.

```sh
rtk gh api repos/wireapp/wire-webapp/actions/workflows/release-maintenance-webapp.yml --jq '[.id,.path,.state]'
rtk gh api --paginate 'repos/wireapp/wire-webapp/actions/workflows/328421269/runs?per_page=100' --jq '.workflow_runs[] | select(.status != "completed") | [.id,.status]'
```

Repair is a separate manual workflow. It requires an existing validated tag and retained artifact. The reusable publisher has no manual trigger. Disabling the release workflow does not disable either path.

### Hand off the active regular release

1. Pause regular dispatches and reruns. Check release, repair, deployment and synchronization runs, including jobs awaiting approval. Resolve any partial Production deployment before proceeding.
2. Immediately before merging, check `rtk git ls-remote origin 'refs/heads/release/1.7.0' 'refs/tags/v1.7.0*'`. With only Beta tags, leave the reservation and Betas intact. Merge the readers and writer together. Dispatch a **new** Release WebApp run from updated `main` with `operation=continue` and confirmation. Let Beta, E2E and Production approval run normally. Verify the annotated GA tag names the release and says `Release kind: production`.
3. If the old writer already published `v1.7.0`, stop before merging. Its `Release v1.7.0` message would block stable discovery because the historical inventory ends at `v1.6.0`. Verify the tag object, peeled commit and successful hosted deployment against that run. Add only the verified tag and exact annotation to the historical inventory with a regression test, rerun discovery and merge. Never retag or continue an already completed release.

### Administrator checks before enabling tracks

- In **Settings → Rules → Rulesets**, verify active ruleset 19042743 still covers `release/*` and `maintenance/*`. Reuse it. For tags matching `v*`, restrict creation to the approved release writer. Separately restrict updates and deletion without granting the creator bypass. Verify creation for all three jobs, including regular Beta (`create_beta_tag`), regular Production (`create_production_tag`) and release tracks (`create_maintenance_tag`). All three currently use the built-in GitHub token with write access to contents. Verify that old workflows cannot create tags. A blanket Actions bypass cannot distinguish workflow revisions. Use a dedicated writer restricted to approved tag jobs before enforcing creation restrictions.
- In **Settings → Environments → wire-webapp-prod**, allow only the `main` branch after checking dependent jobs. Remove `release/*`, retain required review and prevent self-review and administrator bypass. Deny pending approvals for old runs. Reruns use the original SHA even on `main`. Reject unreviewed workflow revisions. Check the actual deployment job because the regular Production approval is a separate job.
- Audit **Settings → Secrets and variables → Actions** and inherited organization secrets. Remove historical jobs' access to privileged AWS, Quay, chart, wire-builds and synchronization credentials. Scope credentials to approved jobs through protected environments. Include publication and synchronization jobs that currently run outside the Production environment. Ensure other jobs sharing those credentials retain only the permissions they need. Keep tracks disabled until the jobs can use scoped credentials and old revisions and reruns are demonstrably denied.
- Verify Quay tag immutability and writer permissions, S3 chart publication access, shared action access and the dedicated maintenance validation environment. Confirm that repair preserves existing images and charts.

After a separate activation approval, run `rtk gh workflow enable 328421269 --repo wireapp/wire-webapp`. Repeat the ID and path check and require `active`. Enabling also permits eligible older runs to be rerun. If relying on expiry, check that the [30-day rerun window](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs) has closed for each unsafe run. This does not block new dispatches from old branches. Start only fresh runs from reviewed `main`.

## Supported releases

Release operations start at `v1.0.0`. Keep earlier tags in Git. Ignore them during planning and never use them for rollback, redeployment or distribution repair. The bootstrap annotation on `v1.0.0` references the previous date-based release and remains valid. Only verified hosted SemVer releases qualify for hosted recovery. SemVer maintenance tags retain their own repair path.

Check the selected source's build commands before hosted recovery. The current jobs require npm and the `configure-webapp` and `package-server-public` just recipes. The original `v1.0.0` and `v1.1.0` trees lack those recipes. Both tags pass identity checks, but rebuilding them requires a separate source-compatible procedure.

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

1. In Actions select **Release WebApp from release track** from **main**, enter `release/1.2`, check **prerelease**, confirm and give a public, non-sensitive reason. Leave the optional customer branch empty unless explicitly authorized. Check the resolved commit and version in the run.
2. Verify the blocking precommit tests, annotated `v1.2.2-rc.1`, checksums, Quay image and matching Helm chart. Confirm that hosted targets and the default wire-builds branches were untouched.
3. Verify the track still points at the approved candidate. Repeat from **main** with **prerelease** clear for `v1.2.2`. This separately builds and validates `1.2.2`. A changed head includes new changes and requires review. Direct stable publication also works without step 1.
4. If publication fails after tagging, use **Repair WebApp release track distribution** from **main** with the exact tag and same optional branch. It verifies the original run and retained checksums and reuses the validated archive. Stop if evidence is missing or expired (90 days). Never recreate the tag or rebuild to repair it.

## Release Manager boundary

The [pinned Wire actions](https://github.com/wireapp/wire-rm-actions/tree/1879eef853f3b9c5d55872c9fcfe04583db9d9bf) supply release source and version selection. The WebApp distribution manifest binds the build and validation evidence for repair. Registration remains separate. Current S3 charts retain their independent chart version and image reference.

Before registration, agree the component mapping, compatibility declaration, release notes and GA/RC policy with Release Manager owners. Verify publication environment and OIDC authorization, immutable image and OCI chart digests, track commit and run provenance, and the shared component release manifest. An archive checksum cannot stand in for a registry digest. Verify downstream rollout behavior before sending any notification. This workflow does not notify Release Manager or publish a GitHub Release.
