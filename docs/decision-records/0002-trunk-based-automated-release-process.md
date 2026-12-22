# 0002: Use a Trunk-Based Automated Release Process

## Status

Accepted

## Context

The current release process is mostly driven by branch and tag pushes, with production deployment triggered by pre-existing production tags. That creates two main problems:

- A successful Production deployment operation alone is not sufficient evidence for an immutable Production tag; without live verification, the tag can represent intent rather than a verified runtime.
- The process does not provide a clean and auditable promotion flow from beta validation to production deployment.

We want a release process that is fully executable from GitHub Actions without manual release operations on local developer machines. We also want fewer long-lived branches, fewer synchronization steps, and clearer ownership for quality approval, production rollout, observability, rollback, and releases from historical release lines.

Today, `dev` and `master` both carry release meaning. That creates avoidable complexity: changes can need promotion from `dev` to `master`, hotfixes can need backports from `master` to `dev`, and it is not obvious which branch is the single source of truth. The new process should make the branch model easy to understand:

- `main` is the trunk branch.
- Edge is for immediate internal dogfooding from trunk.
- Beta is for release-candidate validation from release branches.
- Production is for customer traffic and only receives beta-tested artifacts.
- Create release lines only when customer-managed deployments need fixes to an older version.

```mermaid
flowchart LR
  mainBranch[main]
  edgeEnvironment[Edge]
  hostedDevEnvironment[Hosted Dev<br/>Staging backend]
  developmentDistribution[Publish dev Docker image and Helm chart<br/>Update wire-builds/dev]
  runReleaseWebApp[Run Release WebApp]
  prepareReleaseBranch[Prepare release branch<br/>Create from dispatch commit or reuse current head]
  releaseBranch[release/X.Y.Z]
  releaseArtifact[Release artifact]
  betaEnvironment[Beta company validation<br/>Production backend]
  e2eEnvironment[E2E validation slot<br/>Staging backend]
  productionApproval[Quality assurance approval]
  betaTag[vX.Y.Z-beta.N]
  productionEnvironment[Production]
  productionRuntimeVerification[Verify live Production runtime<br/>Artifact version and Production backends]
  productionTag[vX.Y.Z]
  productionDistribution[Publish Docker image and Helm chart<br/>Update wire-builds/main]
  githubReleaseHandoff[GitHub Release handoff]
  webAppVersionSynchronization[Create WebApp version synchronization PR<br/>against current main]
  mergeWebAppVersionSynchronization[Merge through normal protected main flow]
  manualDistributionRepair[Manual distribution repair<br/>Validate confirmation, reason, and tag]
  releaseLine[Historical release line release/X.Y]
  releaseLineTag[Distribution only vX.Y.Z or vX.Y.Z-rc.N]

  mainBranch -->|Every eligible delivery deploys| edgeEnvironment
  mainBranch -->|Every eligible delivery deploys| hostedDevEnvironment
  mainBranch -->|Publish development distribution| developmentDistribution
  runReleaseWebApp --> prepareReleaseBranch --> releaseBranch
  releaseBranch -->|Build once| releaseArtifact
  releaseArtifact -->|Deploy| betaEnvironment
  betaEnvironment -->|Verify Beta runtime| betaTag
  betaTag -->|Deploy same artifact| e2eEnvironment
  e2eEnvironment -->|E2E and Testiny succeed| productionApproval
  productionApproval -->|Approve candidate| productionEnvironment
  productionEnvironment -->|Deploy promoted artifact| productionRuntimeVerification
  productionRuntimeVerification -->|Verified runtime creates| productionTag
  productionTag -->|Explicit reusable workflow| productionDistribution
  productionTag --> githubReleaseHandoff
  productionDistribution --> webAppVersionSynchronization
  githubReleaseHandoff --> webAppVersionSynchronization --> mergeWebAppVersionSynchronization
  mergeWebAppVersionSynchronization --> mainBranch
  manualDistributionRepair -->|Explicit reusable workflow| productionDistribution
  productionTag -->|Create only when needed| releaseLine
  releaseLine -->|Validated release-line artifact creates| releaseLineTag

  hotfixCommit[Hotfix merged to main] -->|Cherry-pick through reviewed pull request| releaseBranch
  hotfixCommit -->|Cherry-pick through reviewed pull request| releaseLine
```

### Alternatives

- Keep `dev` and `master` as separate long-lived branches.
- Keep release triggers primarily tag-driven for production deployments.
- Require a manual GitHub Actions dispatch for beta deployments.
- Gate Edge deployments with GitHub Environment approval.
- Keep using the term "long-term-support release" for releases from historical release lines.
- Handle hotfix propagation directly on local developer machines.

## Decision

We will adopt a trunk-based, GitHub-driven WebApp release process with `Release WebApp` as the single normal-release entrypoint, explicit quality assurance approval before hosted Production, and post-deployment Production tagging.

### Environment audiences and stability expectations

Edge is the Web team's immediate dogfooding environment. Every eligible change merged to `main` may appear on Edge. Because Edge continuously follows trunk, it provides no stability guarantee and may include incomplete, experimental, or recently merged changes protected by feature flags. It is not intended to be stable enough for broader company-wide daily use.

Hosted Dev is the historical hosted development frontend at `https://wire-webapp-dev.zinfra.io/`. Every eligible `main` delivery deploys the same internal artifact to Hosted Dev that it deploys to Edge. Hosted Dev connects to the Staging REST and WebSocket backend services at `https://staging-nginz-https.zinfra.io/` and `wss://staging-nginz-ssl.zinfra.io/`, respectively.

Beta is the logical release stage for company-wide internal release-candidate validation. It follows an active release branch rather than trunk and should be stable enough for broader daily internal use. Beta represents the current candidate for the next Production release. Beta uses the `wire-webapp-beta` GitHub Environment and its canonical company-facing URL is `https://wire-webapp-beta.wire.com/`. Beta continues to deploy physically to the existing `wire-webapp-staging` Elastic Beanstalk environment. The physical AWS environment name is retained temporarily and is separate from the GitHub Environment name.

Beta has one current promotable candidate, even though historical Beta tags remain immutable release history. A candidate becomes current only after its exact artifact has been deployed to Beta, runtime-verified, and given its Beta tag. A newer successfully verified Beta therefore implicitly supersedes older candidates. Older workflows and pending approvals may remain visible in GitHub; a stale candidate cannot modify Production because the Production operation verifies the live Beta identity immediately before mutation. Build failures, Beta deployment failures, and Beta runtime-verification failures leave the previous candidate valid.

Beta preserves the previous company-facing Staging release-candidate behavior: it connects to Production backend services, and employees validate it with their normal Production accounts and data. The legacy physical name `wire-webapp-staging` describes infrastructure only; it does not mean that the company-facing Beta frontend uses Staging backend services.

Automated E2E must never run against Production backend services or create test users in Production. The release workflow deploys the exact Beta artifact to the dedicated `wire-webapp-precommit-3` validation environment, verifies that its runtime configuration uses Staging backend services, then runs E2E there with disposable Staging users and test data. Beta, precommit validation, and Production use the same built artifact; their differences are runtime environment configuration, not rebuilt application artifacts.

After successful Hosted Beta and E2E validation, every normal WebApp release advances to the `wire-webapp-prod` GitHub Environment approval gate. This does not deploy automatically: Hosted Production still requires explicit human approval, and any failed release gate prevents the approval step from being reached. Production receives only the exact artifact validated on Beta.

The branch model is:

- `main` is the only long-lived development branch, the single trunk branch, and the source for Edge and hosted Dev deployments.
- `dev` and `master` are obsolete Git branches and are not normal development targets.
- Normal WebApp releases use SemVer release branches named `release/X.Y.Z`.
- Create a release line when a customer-managed deployment needs fixes after the original Production release.

The WebApp release process uses `release/X.Y.Z`, Beta tags `vX.Y.Z-beta.N`, and stable tags `vX.Y.Z` shared with historical release lines. Version allocation follows merged PR release-impact labels. The annotated stable tag `v1.0.0` is the SemVer baseline. Release-appearance comments are informational and non-gating; stable tags and runtime verification remain authoritative.

Each Beta candidate processes only its delta. Production reconstructs candidate history through the explicitly promoted Beta tag and repairs missing Beta metadata. Beta and Production first appearances may belong to different releases, and recorded first-appearance values are immutable.

- `Release WebApp` is the single user-facing normal-release entrypoint. It must be started with GitHub's `Use workflow from: main` selector. Its operator inputs are `operation: start | continue` and `confirm_release`. `start` plans the next version from the selected main commit; `continue` reuses the active release version and current branch head.
- `start` plans the next SemVer version from merged PR release-impact labels since the latest hosted Production tag. It creates `release/X.Y.Z` at the exact dispatch `GITHUB_SHA` using a create-only ref update, then verifies the remote head.
- The latest hosted Production tag always supplies the version baseline. When its release commit has diverged from the selected main commit after reviewed hotfix backports, planning uses their unique merge-base as the exclusive first-parent history boundary. The merge-base must belong to the target's first-parent history; unrelated histories, ambiguous merge-bases, and targets predating the stable release are rejected. `continue` validates the same history relationship after verifying the remote release head, without re-planning the reserved version. This Git range does not deduplicate cherry-picked changes already shipped in a hotfix; their original main PRs can still contribute release impact and release notes.
- `continue` requires exactly one active SemVer release branch, reuses its current verified remote HEAD, and does not re-plan the version or mutate the branch. Reviewed fixes may advance the branch before another Beta candidate.
- Repeated `continue` operations build the same `X.Y.Z` release version and allocate the next contiguous `vX.Y.Z-beta.N` tag.
- Every confirmed normal release follows the complete release path: Beta deployment and runtime verification, Beta tagging, the blocking E2E deployment/runtime gate and Testiny reporting, Production preflight and explicit Production Environment approval, Production deployment and runtime verification, Production tagging, and Docker, Helm, and `wire-builds/main` distribution.
- Hosted Beta and hosted Production are deployment stages operated by Wire. E2E remains a blocking release gate, and Production approval remains explicit through the `wire-webapp-prod` GitHub Environment.
- Docker, Helm, and `wire-builds/main` form the release distribution consumed by hosted and customer-managed deployments. Release distribution is part of the complete WebApp release lifecycle, not merely a hosted deployment detail.
- The standalone branch-creation workflow no longer exists. `Release WebApp` is intentionally started explicitly; branch preparation and the complete release lifecycle are one auditable workflow operation.

- `publish-main.yml` owns delivery of every eligible `main` commit. It builds the internal application exactly once, then deploys that same internal artifact to Edge and hosted Dev. Edge remains the immediate trunk dogfooding environment.
- The development distribution retains the external channel name `dev`: it publishes the Docker image and a matching prerelease Helm chart, then updates `wire-builds/dev`.
- `wire-builds/dev` remains the development distribution consumed by downstream internal integration environments; it is separate from the hosted Dev frontend deployment.
- The legacy tag-driven `publish-and-deploy-webapp.yml` workflow has been deleted. Its obsolete `dev`, `master`, staging-tag, Production-tag, and implicit publication triggers remain disabled. Operators publish from a release line through the workflows below.
- The arbitrary manual release-artifact workflow and local staging and Production tag commands have been deleted. Hosted recovery remains available for eligible SemVer Production tags, and release-line automation remains separate from the normal cloud release path.
- `wire-builds/main` remains Production-only and is never updated by an ordinary `main` push.
- Development, Production, and release-line distributions share the same Helm repository. Development charts use an independent `X.Y.Z-pre.N` sequence, while new Production and release-line GA or RC charts use the validated application version without the `v` tag prefix.
- Helm `appVersion` remains the exact immutable Docker image tag, including its configuration version and commit. WebApp deployment templates use this value to select the image.
- Edge verifies that its artifact still belongs to the current `main` commit after acquiring the deployment slot; stale Edge builds skip instead of moving Edge backwards.
- Hosted Dev verifies that its artifact still belongs to the current `main` commit after acquiring its deployment slot; stale Hosted Dev builds skip instead of moving Hosted Dev backwards.
- Development and verified Production distributions share one non-cancellable queued publication group with `queue: max`.
- Every merge to `main` deploys continuously to Edge without an approval gate. A newer `main` commit may supersede an in-progress Edge deployment.
- A stale queued main publication checks the current `main` commit after acquiring the shared distribution lock and skips before external publication instead of regressing the shared `dev` channel.
- `Release WebApp` deploys the exact prepared release commit and artifact to hosted Beta, creates a beta tag such as `vX.Y.Z-beta.1`, and deploys that same artifact to the dedicated E2E validation environment connected to Staging backend services.
- Every E2E suite that tests a known application artifact is checked out at the same immutable commit used to build the artifact. Release orchestration remains sourced from `main`, while regular and release-line callers pass the validated artifact commit through the precommit workflow to test discovery, bootstrap, shard execution, and report generation.
- E2E jobs check system dependencies with the Playwright CLI installed from the test commit and install missing packages only when the check fails. They install Chromium's headless shell with that same CLI. A matching shell baked into the pinned container is reused, while a different Playwright version downloads its required shell.
- Beta tag numbers are derived from contiguous existing candidates for that exact SemVer version. If concurrent workflows try to create the same tag for different commits, the later workflow fails and must be retried after fetching tags.
- The workflow runs E2E there and reports the result to Testiny.
- The complete selected release E2E suite is a blocking full-system Production gate. The suite is not split into blocking and advisory tests, and no selected release E2E test uses `continue-on-error` or a flaky-test quarantine.
- This gate intentionally validates the complete Wire system: frontend, backend, infrastructure, and integration failures may all block Production because customers consume the whole system.
- Test implementation defects are fixed as test defects; known instability is not converted into `continue-on-error`.
- Temporary system outages require investigation and a manual decision on whether to rerun. Failed tests may be manually rerun only after investigation; automatic test reruns are not part of the release decision.
- Successful E2E and Testiny reporting are required before Production promotion.
- Production preflight is not allowed after any E2E failure, and QA approval cannot override a technically failed E2E gate in this workflow.
- Deployoholics receives separate informational notifications for four release milestones: each verified new Beta candidate after its new Beta tag is created; a candidate that passes the blocking E2E gate and reaches Production approval readiness; each new Production release after hosted deployment, runtime verification, immutable tagging, and Docker, Helm, and `wire-builds/main` distribution; and any failed release gate.
- The Beta success notification depends on successful hosted Beta deployment/runtime verification and successful creation of the new Beta tag, so it is sent before E2E, Production approval, or later release stages. Repeated runs that create `beta.2`, `beta.3`, and later tags each produce one Beta notification.
- The E2E success notification remains a separate milestone notification and reports that the candidate passed the blocking gate and is ready for Production approval, or that Production is unnecessary because the release is already tagged.
- The Production success notification is sent only after hosted Production verification, stable tagging, distribution, and GitHub Release handoff succeed. Post-release package synchronization is reported separately and does not change the release outcome.
- Failed release gates use the WebApp release failure notification with stage evidence and Playwright report links when available, including failures after hosted Production and Production tag creation when Docker, Helm, or `wire-builds/main` distribution is incomplete.
- All Deployoholics notifications are informational and non-gating; notification delivery failures do not change the release result. The reusable precommit workflow's optional failure notification remains disabled to prevent duplicate failure messages.
- The Production approval job waits for GitHub Environment approval on the production environment. The separate `Deploy to Production` job is the actual Production operation boundary.
- GitHub Environment approval means the workflow pauses before using the production environment until configured reviewers approve or reject the deployment in GitHub. A candidate may become stale while approval is pending, but a Production operation that has started is never automatically cancelled.
- Immediately before modifying Production, the deployment job verifies that the live Beta runtime still matches the exact artifact it intends to promote, including version, asset version, source commit, build timestamp, and expected Production-backend REST and WebSocket configuration. If Beta has been replaced, the candidate stops before Production is touched and no rebuild occurs.
- Quality assurance owns the go/no-go quality gate.
- The engineering release captain owns production rollout, observability, and incident response.
- The production workflow promotes the beta-tested artifact and does not rebuild from source.
- Live deployment verification uses `/version` to identify the deployed artifact with its complete authoritative `BuildMetadata` object (`version`, `assetVersion`, `commit`, and `builtAt`), and `/config.js` to verify the active environment-specific REST and WebSocket backend configuration.
- `version` remains the logical application version, `assetVersion` identifies browser assets for the exact source revision, `commit` is the full Git SHA, and `builtAt` is the artifact assembly time in UTC. `/commit` remains a plain-text compatibility endpoint for existing consumers.
- Deployment context such as the result, Git reference, target environment, service URLs, Docker image, Helm chart, `wire-builds` commit, and workflow run URL belongs in GitHub Actions summaries rather than `/version`.
- Backend configuration is runtime state and is not inferred from build identity. Beta, precommit, and Production must each satisfy their expected combination of build version, source commit, REST backend, and WebSocket backend.
- A successful deployment operation alone does not create a Production tag. The workflow creates the stable tag `vX.Y.Z` only after all Production runtime assertions pass, so the tag represents a successfully deployed and verified runtime.
- The hosted-deployment EBS artifact is built once and promoted unchanged through hosted Beta, E2E, and hosted Production.
- Every normal WebApp release preserves the exact public build outputs needed by the Dockerfile. The public Docker image is built from those outputs, from the same release commit, without rebuilding the application.
- Docker and Helm publication starts only after Production deployment and runtime verification succeed and the immutable Production tag has been created.
- `wire-builds/main` is updated only after the immutable image and Helm chart have been published or reused and verified.
- A Production tag represents verified hosted Production deployment. The release is fully distributed only after the `wire-builds/main` update succeeds.
- A distribution failure does not move or delete the Production tag. The WebApp release run remains failed and identifies the release as incomplete for customer-managed distribution.
- A dedicated reusable distribution workflow is called explicitly by `Release WebApp` after the immutable Production tag exists. A separate manual repair workflow validates confirmation, reason, and the existing annotated Production tag before calling the same reusable workflow for a partial distribution failure. Release-line publication and repair workflows use their own reusable publisher after the validated release-line tag exists. Publication is not triggered by a tag listener.
- Docker, Helm, and `wire-builds/main` publication is retry-safe and idempotent. Existing immutable image and chart identities are reused, and an exact `wire-builds` entry is a no-op. The chart archive is created conditionally, the S3 index update uses its observed ETag, and the published archive, digest, chart version, and image identity are verified before `wire-builds` changes.
- Pinned historical release charts retain their published versions and verified archive digests during repair. The bootstrap `v1.0.0` chart retains its recorded date-based image identity. A missing or conflicting historical chart fails repair and is never replaced with an aligned chart. See the [release-line runbook](../webapp-release-lines.md#helm-chart-versions-and-repair-compatibility) for the pin set and publication evidence.
- New release charts use `helm package --version` and `--app-version`. The checked-out chart file is not rewritten during publication. Development allocation considers only the `X.Y.Z-pre.N` chart namespace, so GA and RC entries do not affect its sequence.
- A `wire-builds/main` update may change only the top-level `version` and `helmCharts.webapp`; every other field and chart entry must remain byte-for-byte equivalent after normalized JSON comparison.
- If Production runtime verification fails, Production remains untagged, the release workflow fails, Deployoholics receives a failure notification, and the release captain performs incident assessment.
- If the current release branch commit already has the matching production tag, the release workflow must not redeploy that commit.
- Production tags are immutable release history and are never moved or deleted.

WebApp release support starts at `v1.0.0`. Its bootstrap annotation remains valid even though it references a date-based release. Earlier tags remain immutable history and are ignored during planning. They are ineligible for rollback, redeployment and distribution repair. Historical Helm compatibility is an explicit set of verified release identities. New stable and `-rc.N` releases, including fixes on older release lines, use their canonical application version. The [release-line runbook](../webapp-release-lines.md#helm-chart-versions-and-repair-compatibility) records the historical pins and publication evidence, including release-line `v1.2.2`.

### WebApp package version synchronization

The `version` field in root `package.json` and the corresponding top-level and root-package versions in `package-lock.json` represent the latest synchronized stable Production WebApp version. They are repository metadata and do not allocate releases.

After Hosted Production is runtime-verified, the immutable `vX.Y.Z` tag exists, distribution succeeds, and the GitHub Release handoff completes, the workflow attempts package synchronization as post-release bookkeeping. It updates the root package version and both root lockfile version fields to exactly `X.Y.Z`, preserving all other lockfile metadata. It opens or reuses an Otto pull request on `webapp-version-X.Y.Z`. The PR follows normal `main` review and CI requirements; the workflow does not wait for it to merge.

The synchronization command runs `npm version` with the exact released version, `--no-git-tag-version` and `--ignore-scripts`. It checks that only the three root version fields changed before pushing a single commit based on `main`. Otto uses the GitHub CLI to open the pull request. If the push succeeded but PR creation failed, a retry verifies the existing commit before reusing it.

The synchronization marker is the durable mapping from the stable Production tag to the package version. Repeating the same synchronization is idempotent. A synchronization PR reconciles the `semver:none` impact label when it is open. Synchronization failure does not change the completed Production release, block later releases, or move the stable tag; the independent synchronization workflow retries it after the underlying issue is resolved. Synchronization may catch up across missed package versions, but it cannot downgrade package metadata.

Merging the synchronization PR is an ordinary `main` merge. It therefore continues through the normal `publish-main.yml` delivery path; no metadata-only exception or special CI bypass is introduced.

Release workflows must be serialized:

- Only one normal `Release WebApp` orchestration runs at a time across the repository. Runs are queued and are not cancelled automatically.
- Production deployment and shared distribution publication retain separate non-cancellable locks so rollback, repair, and publication operations cannot overlap unsafely.
- Only one Production deployment may run at a time for the repository.
- Production deployments must not be cancelled automatically.
- A successfully deployed, runtime-verified, and tagged Beta candidate is the one current promotable candidate. It implicitly supersedes older candidates, while historical Beta tags remain immutable.
- Older workflow runs and pending approvals may remain visible. Immediately before Production mutation, the non-cancellable Production operation verifies that the live Beta still matches the exact artifact being promoted; a stale candidate therefore stops before Production is modified. No automatic cancellation of complete Release WebApp workflows is required.
- Release WebApp's repository-wide orchestration lock serializes the full normal release workflow. The `deploy-webapp-production` lock also serializes hosted Production deployments across release, rollback, and redeploy workflows; the shared `publish-webapp-distribution` lock serializes Docker, Helm, and `wire-builds` publication across normal releases, release-line distributions, and repairs.
- The Production deployment and shared distribution locks are non-cancellable and use `queue: max` so pending operations are preserved rather than replaced. Distribution repair also has its own workflow-level lock while it validates and hands off repair requests.

- Release workflow failures and stalled approvals are monitored by the engineering release captain and announced in Wire.

```mermaid
flowchart TD
  mergeToMain[Merge to main]
  deployToEdge[Deploy to Edge]
  runReleaseWebApp[Run Release WebApp]
  startOrContinueRelease[Choose start or continue]
  prepareReleaseBranch[Prepare release branch<br/>Create or reuse release/X.Y.Z]
  buildArtifact[Build release artifact once]
  deployToBeta[Deploy artifact to Beta<br/>Production backend]
  verifyBetaRuntime[Verify Beta runtime<br/>Build version, source commit, and Production backends]
  createBetaTag[Create vX.Y.Z-beta.N]
  deployToE2E[Deploy same artifact to E2E slot<br/>Staging backend]
  verifyE2ERuntime[Verify E2E runtime<br/>Build version, source commit, and Staging backends]
  runEndToEndTests[Run end-to-end tests against E2E slot]
  reportToTestiny[Report result to Testiny]
  productionApproval[GitHub Environment approval<br/>Production]
  deployToProduction[Deploy promoted beta artifact to Production]
  verifyProductionRuntime[Verify live Production runtime<br/>Build version, source commit, and Production backends]
  createProductionTag[Create vX.Y.Z]
  githubReleaseHandoff[GitHub Release handoff]
  publishDocker[Publish or reuse immutable Docker image]
  publishHelm[Publish or reuse Helm chart<br/>Verify appVersion]
  updateWireBuilds[Update or reuse wire-builds/main<br/>Verify exact WebApp fields]
  repairDistribution[workflow_dispatch repair<br/>Validate reason, confirmation, and annotated tag]
  distributionFailure[Distribution failure<br/>Production tag remains immutable]
  rollbackWorkflow[Rollback Production workflow_dispatch<br/>optional incident action]
  deployKnownGoodArtifact[Deploy previous known-good production artifact]

  mergeToMain --> deployToEdge
  runReleaseWebApp --> startOrContinueRelease --> prepareReleaseBranch --> buildArtifact --> deployToBeta --> verifyBetaRuntime --> createBetaTag
  createBetaTag --> deployToE2E --> verifyE2ERuntime --> runEndToEndTests --> reportToTestiny
  reportToTestiny --> productionApproval --> deployToProduction --> verifyProductionRuntime --> createProductionTag
  createProductionTag --> publishDocker --> publishHelm --> updateWireBuilds
  createProductionTag --> githubReleaseHandoff
  updateWireBuilds -->|after GitHub Release handoff| packageSynchronization[Post-release package synchronization<br/>Bookkeeping; non-gating]
  githubReleaseHandoff --> packageSynchronization
  repairDistribution -->|same reusable distribution workflow| publishDocker
  updateWireBuilds -.-> distributionFailure
  publishDocker -.-> distributionFailure
  publishHelm -.-> distributionFailure
  createProductionTag -.-> rollbackWorkflow -.-> deployKnownGoodArtifact
```

Hotfix handling will be pull-request based:

- Hotfixes are merged to `main` first.
- Fixes needed in an active release branch are cherry-picked into that release branch through a reviewed pull request.
- Cherry-pick fixes into the affected release line through a reviewed pull request.
- Automation may help create cherry-pick pull requests, but cherry-pick conflicts must stop the automation and require manual resolution in the pull request.
- Direct pushes to release lines and legacy maintenance branches are not part of the normal process.

### Historical release lines

Create one cumulative `release/X.Y` only when a historical series needs fixes. Start at its last hosted Production patch after a newer series has reached Production. Use reviewed backport pull requests against that release line. Never merge current `main` into a historical release line. A three-part `release/X.Y.Z` still reserves a regular release and does not identify a release line.

Use **Release WebApp from release line** from `main` and follow the [operator procedure](../webapp-release-lines.md) for workflow rename checks and distribution repair.

Run the release line workflow from `main` with the existing line as `source_branch`. The pinned Wire release-source and version actions resolve the commit and compute a patch from reachable releases. Select `prerelease` for an RC or leave it clear for GA, including a direct GA. For example, after `v1.2.2` the line can publish `v1.2.3-rc.1`, `v1.2.3-rc.2`, `v1.2.3`, then `v1.2.4-rc.1`. The application embeds the tag without the leading `v`, so SemVer orders each candidate below its corresponding patch.

Requests queue per release line. The selected head must include the source and previously released changes, including candidates. A GA may reuse its candidate commit because the embedded version changes. Any further candidate or patch requires a change. Each run builds once and validates that artifact in the dedicated `wire-webapp-precommit` environment. Recheck the version and head before creating the immutable annotated tag. The annotation binds the release line, source, application version, commit, validation evidence, run and artifact checksums.

Publication and hosted deployment are separate. New annotated tags record `Release kind: maintenance` or `Release kind: production`. Only the latter, created after hosted runtime verification, and recognized historical Production annotations qualify for regular planning, release history, hosted recovery and package synchronization. Unknown or contradictory metadata stops processing. Release-line versions never deploy to hosted Beta, Production, Edge or Dev, create a GitHub Release, or update `main` manifests. Docker, Helm and optional customer distribution share the regular distribution lock. Neither `wire-builds/main` nor `wire-builds/dev` is eligible.

Existing SemVer-based line-specific tags such as `v1.2.1-avs-maintenance.1` retain their original identities for repair. Do not rewrite them. See the [operator procedure](../webapp-release-lines.md) for migration and Release Manager prerequisites.

The workflow checks out current orchestration tooling separately from the exact release-line application source and executes only `tools/maintenance/build.sh` from that source. Each Node setup reads `.nvmrc` from the checkout whose tooling it will run. Since `actions/setup-node` changes `PATH` for later steps regardless of working directory, the current orchestration runtime and dependencies are installed only after the historical application build and before current artifact validation. The source script owns the source-era build commands and must set the supplied release-line version and full source commit in the output metadata. Current and future source revisions use the npm/Just process. The SemVer bootstrap source, `v1.0.0` (Yarn/Nx), does not contain this script; a reviewed release-line fix must backport a Yarn/Nx version of the same script before the first patched build. No build-tool detection or Yarn/Nx build fallback is kept on `main`. The existing `v1.1.0` tag also predates this entry point and contains npm/Nx without Just; although its SemVer identity is valid, its release-line source must provide its own reviewed build script or the workflow will stop at the missing-script check. The workflow retains the validated EBS artifact and checksum-bound Docker context, then publishes or reuses the immutable Quay image and matching Helm chart without rebuilding the application.

Release-line E2E uses the same immutable source commit as the application artifact. The reusable workflow checks out and verifies that full commit SHA independently in bootstrap, discovery, shard, and report jobs. Its source-owned `tools/endToEnd/continuous-integration.sh` contract declares a version, required source paths, dependency and workspace setup, local Playwright and test commands, report merging, and Testiny publication. The workflow owns release orchestration, secret injection, test discovery and shard calculation, browser installation, blob completeness checks, and report artifact handling. Keeping dependency installation, workspace preparation, Playwright, test paths, and reporting paths with the source prevents current npm, Just, Playwright, or directory conventions from being applied to an older artifact.

The current checkout action keeps one explicit compatibility adapter from the workflow revision available before it checks out historical test source. When a source does not provide the versioned E2E contract, the adapter selects behavior only from the already validated Production tag for release-line releases or verified release branch for normal releases. The supported legacy identities are `v1.0.0` (Yarn/Nx and snake-case E2E paths), `v1.1.0` and `release/1.1.0` (npm/Nx), `v1.2.0`, `v1.2.1`, and their corresponding release branches (npm/Just with the required library build), `v1.3.0` and `release/1.3.0` (npm/Just and snake-case paths), and `v1.4.0` and `release/1.4.0` (npm/Just and camel-case paths). The adapter validates the paths expected by its selected profile. It does not inspect installed tools, retry a different command, or fall back to `main`. A source without the contract and without an explicitly supported identity fails with a message describing the required contract or compatibility update.

Before a release-line tag can be created, the workflow validates every source path used by the exact historical Dockerfile against the Docker context and validates the runtime files. The shared validator is used again during distribution repair after checksum verification and extraction. The context archive checksum binds those inputs and the already validated EBS artifact together; publication and repair reuse that archive and never rebuild the application.

Release-line distribution publishes the immutable Docker image and matching Helm chart independently of customer release composition. The operator may select a `wire-builds` branch when its existing `build.json` has a valid SemVer top-level version, a WebApp chart entry, the legacy S3 `charts-webapp` repository, and no digest metadata. The update changes only the top-level version and WebApp chart entry, preserves unrelated charts and metadata, and is idempotent. If no branch is selected, Docker and Helm publication still completes successfully. Incompatible chart formats are rejected before publication; the integration team handles those customer release formats through a separate handoff and remains responsible for composing and deploying customer releases.

If Docker, Helm, or an optional `wire-builds` update fails after tagging, the operator runs **Repair WebApp release line distribution** with the immutable tag and, when applicable, the same compatible customer branch. The repair workflow verifies the annotated tag, source commit, validation marker, source run, and artifact checksums, then calls the same publisher. It does not rebuild the app or change the release line or tag. Workflow artifacts are retained for 90 days, so repair must happen within that retention window.

Branch and tag cleanup follows these rules:

- Three-part reservation branches may be deleted after the production tag exists and the agreed retention window has passed.
- Keep each release line while its series is supported.
- Beta, Production and release line tags are immutable and must not be deleted as part of routine cleanup.

Rollback will be first-class:

- Production rollback is performed through a dedicated GitHub Actions workflow as a separate explicit operation; runtime verification failure does not automatically roll back.
- The rollback workflow deploys a previous known-good production tag or artifact.
- Rollback is owned by engineering release owners, not quality assurance.
- A rollback requires a reason, a Wire notification, and, when applicable, an incident reference.
- Rollback does not delete, move, or rewrite release tags. Runtime state must be visible through GitHub deployment metadata, deployment logs, and notifications.

Feature flags are required for trunk-based development:

- Startup feature toggles declare `previewDefaultEnabled` in their registry. Internal builds (Edge, Hosted Dev, and development distribution) and development builds (including local development) select `main/previewEntrypoint.tsx`; public builds (Beta, Production, public distribution, and release-line distribution) select `main/releaseEntrypoint.tsx`. This selection happens at build time and does not depend on runtime environment configuration, preserving artifact promotion from Beta to Production.
- Before authentication redirects or startup toggle resolution, the preview entrypoint's defaults initialize `enabled-features` only when that parameter is absent and defaults are nonempty. The release entrypoint supplies no defaults. Existing selections, including `enabled-features=`, remain authoritative. Developer settings and authentication navigation preserve an explicit empty selection so disabling the last feature does not restore preview defaults. Existing flags remain opted out until explicitly selected in the registry.
- Incomplete or risky work must be hidden behind feature flags before it is merged to `main`.
- Release branches validate the intended feature flag state for that release.
- Feature flags are not automatically removed before merging to `main`.
- A feature may be merged to `main` behind a disabled flag, enabled on Edge for dogfooding, and later enabled for Beta and Production when it is part of the release scope.
- Feature flag removal is a separate cleanup step after the feature is fully rolled out and no rollback-by-flag is needed anymore.
- Edge may expose trunk changes earlier than Beta and Production by design.

## Consequences

This decision improves release traceability and operational safety by making production tags represent successful deployments.

The branch model becomes simpler: `main` is trunk, Edge follows trunk, and Beta and Production are tied to release branches.

The process removes the `dev` to `master` promotion step and the `master` to `dev` backport step, reducing synchronization mistakes and cognitive load.

Quality assurance gains a clear quality gate without owning production operations. Engineering keeps ownership of production rollout, observability, incident response, and rollback.

The process depends more strongly on pull request discipline and feature flag usage because `main` continuously deploys to Edge.

On-premises customers can receive validated artifacts from a release line without making every production release a long-term-support line or constraining the WebApp release cadence.
