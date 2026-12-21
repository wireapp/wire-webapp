/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import nodeAssert from 'node:assert';

import {Maybe, Task} from 'true-myth';

import {ensureProductionGitHubRelease} from './ensureProductionGitHubRelease.ts';
import type {GitHubGeneratedReleaseNotes, GitHubReleaseClient, GitHubReleaseRecord} from './githubReleaseClient.ts';
import {describe, expect, it} from 'vitest';

import {parseStableWebAppTagName} from '../releaseMetadata/webappReleaseIdentity.ts';
import type {StableWebAppRelease} from '../releaseMetadata/webappStableReleaseGit.ts';

type FakeGitHubReleaseClientOptions = {
  readonly existingRelease: Maybe<GitHubReleaseRecord>;
  readonly tagNames: readonly string[];
};

type FakeGitHubReleaseClientFixture = {
  readonly githubReleaseClient: GitHubReleaseClient;
  readonly findReleaseTagNames: string[];
  readonly productionReleases: readonly StableWebAppRelease[];
  readonly generateReleaseNotesOptions: Parameters<GitHubReleaseClient['generateReleaseNotes']>[0][];
  readonly createDraftReleaseOptions: Parameters<GitHubReleaseClient['createDraftRelease']>[0][];
};

const generatedReleaseNotesBody = 'Generated release notes';

function createFakeGitHubReleaseClient(
  fakeGitHubReleaseClientOptions: FakeGitHubReleaseClientOptions,
): FakeGitHubReleaseClientFixture {
  const findReleaseTagNames: string[] = [];
  const productionReleases = fakeGitHubReleaseClientOptions.tagNames.map(tagName => {
    const version = parseStableWebAppTagName(tagName);
    nodeAssert(version.isOk);

    return {tagName, version: version.value, commitSha: 'a'.repeat(40)};
  });
  const generateReleaseNotesOptions: Parameters<GitHubReleaseClient['generateReleaseNotes']>[0][] = [];
  const createDraftReleaseOptions: Parameters<GitHubReleaseClient['createDraftRelease']>[0][] = [];
  return {
    findReleaseTagNames,
    productionReleases,
    generateReleaseNotesOptions,
    createDraftReleaseOptions,
    githubReleaseClient: {
      findReleaseByTag(options): Task<Maybe<GitHubReleaseRecord>, Error> {
        findReleaseTagNames.push(options.tagName);
        return Task.resolve(fakeGitHubReleaseClientOptions.existingRelease);
      },
      generateReleaseNotes(options): Task<GitHubGeneratedReleaseNotes, Error> {
        generateReleaseNotesOptions.push(options);
        return Task.resolve({name: options.productionTagName, body: generatedReleaseNotesBody});
      },
      createDraftRelease(options): Task<GitHubReleaseRecord, Error> {
        createDraftReleaseOptions.push(options);
        return Task.resolve({
          tagName: options.productionTagName,
          htmlUrl: `https://github.com/wireapp/wire-webapp/releases/tag/${options.productionTagName}`,
          isDraft: true,
        });
      },
    },
  };
}

function createExistingRelease(isDraft: boolean): GitHubReleaseRecord {
  return {
    tagName: 'v1.1.0',
    htmlUrl: 'https://github.com/wireapp/wire-webapp/releases/tag/v1.1.0',
    isDraft,
  };
}

describe('ensureProductionGitHubRelease', () => {
  it('creates a new draft with the preceding Production tag when no Release exists', async (): Promise<void> => {
    const fakeGitHubReleaseClient = createFakeGitHubReleaseClient({
      existingRelease: Maybe.nothing(),
      tagNames: ['v1.9.0', 'v1.10.0', 'v1.11.0'],
    });

    const actualResult = await ensureProductionGitHubRelease(
      {productionTagName: 'v1.11.0'},
      fakeGitHubReleaseClient,
    ).toPromise();

    nodeAssert(actualResult.isOk);
    expect(actualResult.value).toEqual({
      action: 'created',
      state: 'draft',
      tagName: 'v1.11.0',
      url: 'https://github.com/wireapp/wire-webapp/releases/tag/v1.11.0',
    });
    expect(fakeGitHubReleaseClient.findReleaseTagNames).toEqual(['v1.11.0']);
    expect(fakeGitHubReleaseClient.generateReleaseNotesOptions).toEqual([
      {
        productionTagName: 'v1.11.0',
        precedingProductionTagName: 'v1.10.0',
      },
    ]);
    expect(fakeGitHubReleaseClient.createDraftReleaseOptions).toEqual([
      {
        productionTagName: 'v1.11.0',
        body: generatedReleaseNotesBody,
      },
    ]);
  });

  it('selects the preceding SemVer Production tag by SemVer order', async (): Promise<void> => {
    const fakeGitHubReleaseClient = createFakeGitHubReleaseClient({
      existingRelease: Maybe.nothing(),
      tagNames: ['v1.11.0', 'v1.9.0', 'v1.10.0'],
    });

    const actualResult = await ensureProductionGitHubRelease(
      {productionTagName: 'v1.11.0'},
      fakeGitHubReleaseClient,
    ).toPromise();

    nodeAssert(actualResult.isOk);
    expect(fakeGitHubReleaseClient.generateReleaseNotesOptions).toEqual([
      {
        productionTagName: 'v1.11.0',
        precedingProductionTagName: 'v1.10.0',
      },
    ]);
  });

  it('preserves an existing draft without creating a Release', async (): Promise<void> => {
    const existingRelease = createExistingRelease(true);
    const fakeGitHubReleaseClient = createFakeGitHubReleaseClient({
      existingRelease: Maybe.just(existingRelease),
      tagNames: [existingRelease.tagName],
    });

    const actualResult = await ensureProductionGitHubRelease(
      {productionTagName: 'v1.1.0'},
      fakeGitHubReleaseClient,
    ).toPromise();

    nodeAssert(actualResult.isOk);
    expect(actualResult.value).toEqual({
      action: 'already_draft',
      state: 'draft',
      tagName: existingRelease.tagName,
      url: existingRelease.htmlUrl,
    });
    expect(fakeGitHubReleaseClient.generateReleaseNotesOptions).toHaveLength(0);
    expect(fakeGitHubReleaseClient.createDraftReleaseOptions).toHaveLength(0);
  });

  it('preserves an existing published Release without creating a Release', async (): Promise<void> => {
    const existingRelease = createExistingRelease(false);
    const fakeGitHubReleaseClient = createFakeGitHubReleaseClient({
      existingRelease: Maybe.just(existingRelease),
      tagNames: [existingRelease.tagName],
    });

    const actualResult = await ensureProductionGitHubRelease(
      {productionTagName: 'v1.1.0'},
      fakeGitHubReleaseClient,
    ).toPromise();

    nodeAssert(actualResult.isOk);
    expect(actualResult.value.action).toBe('already_published');
    expect(actualResult.value.state).toBe('published');
    expect(fakeGitHubReleaseClient.generateReleaseNotesOptions).toHaveLength(0);
    expect(fakeGitHubReleaseClient.createDraftReleaseOptions).toHaveLength(0);
  });

  it('creates a bootstrap draft without using the entire tag history as release notes', async (): Promise<void> => {
    const fakeGitHubReleaseClient = createFakeGitHubReleaseClient({
      existingRelease: Maybe.nothing(),
      tagNames: ['v1.0.0'],
    });

    const actualResult = await ensureProductionGitHubRelease(
      {productionTagName: 'v1.0.0'},
      fakeGitHubReleaseClient,
    ).toPromise();

    nodeAssert(actualResult.isOk);
    expect(fakeGitHubReleaseClient.generateReleaseNotesOptions).toHaveLength(0);
    expect(fakeGitHubReleaseClient.createDraftReleaseOptions).toEqual([
      {
        productionTagName: 'v1.0.0',
        body: 'No preceding stable WebApp Production release was found. Add the customer-facing changelog manually before publication.',
      },
    ]);
  });

  it('rejects a stable maintenance tag before touching GitHub', async () => {
    const client = createFakeGitHubReleaseClient({existingRelease: Maybe.nothing(), tagNames: ['v1.2.1', 'v1.3.0']});
    const result = await ensureProductionGitHubRelease({productionTagName: 'v1.2.2'}, client).toPromise();

    expect(result.isErr).toBe(true);
    expect(client.findReleaseTagNames).toEqual([]);
    expect(client.createDraftReleaseOptions).toEqual([]);
  });

  it('rejects a Beta tag without making any GitHub Release requests', async (): Promise<void> => {
    const fakeGitHubReleaseClient = createFakeGitHubReleaseClient({
      existingRelease: Maybe.nothing(),
      tagNames: [],
    });

    const actualResult = await ensureProductionGitHubRelease(
      {productionTagName: 'v1.1.0-beta.1'},
      fakeGitHubReleaseClient,
    ).toPromise();

    nodeAssert(actualResult.isErr);
    expect(actualResult.error.message).toBe('Invalid stable WebApp Production tag: v1.1.0-beta.1');
    expect(fakeGitHubReleaseClient.findReleaseTagNames).toHaveLength(0);
    expect(fakeGitHubReleaseClient.generateReleaseNotesOptions).toHaveLength(0);
    expect(fakeGitHubReleaseClient.createDraftReleaseOptions).toHaveLength(0);
  });

  it('rejects a historical date-based Production tag on the active handoff path', async (): Promise<void> => {
    const fakeGitHubReleaseClient = createFakeGitHubReleaseClient({
      existingRelease: Maybe.nothing(),
      tagNames: [],
    });

    const actualResult = await ensureProductionGitHubRelease(
      {productionTagName: '2026-08-28.1-production'},
      fakeGitHubReleaseClient,
    ).toPromise();

    nodeAssert(actualResult.isErr);
    expect(fakeGitHubReleaseClient.findReleaseTagNames).toHaveLength(0);
  });
});
