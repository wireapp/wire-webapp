import nodeAssert from 'node:assert';
import {execFileSync, spawnSync} from 'node:child_process';
import type {SpawnSyncReturns} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';

import {describe, expect, it} from 'vitest';

type FakePublicationFixture = {
  readonly directoryPath: string;
  readonly s3DirectoryPath: string;
  readonly githubOutputPath: string;
  readonly fakeBinDirectoryPath: string;
  readonly helmOperationLogPath: string;
};

type RunPublicationOptions = {
  readonly fixture: FakePublicationFixture;
  readonly applicationVersion: string;
  readonly immutableImageTag: string;
  readonly failIndexUpdateOnce?: boolean;
  readonly archiveSha256Override?: string;
};

function writeExecutableFile(filePath: string, fileContents: string): void {
  writeFileSync(filePath, fileContents);
  chmodSync(filePath, 0o755);
}

function createFakePublicationFixture(): FakePublicationFixture {
  const directoryPath = mkdtempSync(path.join(tmpdir(), 'wire-webapp-fake-helm-publication-'));
  const fakeBinDirectoryPath = path.join(directoryPath, 'bin');
  const s3DirectoryPath = path.join(directoryPath, 's3');
  const githubOutputPath = path.join(directoryPath, 'github-output.txt');
  const helmOperationLogPath = path.join(directoryPath, 'helm-operations.log');

  mkdirSync(fakeBinDirectoryPath, {recursive: true});
  mkdirSync(s3DirectoryPath, {recursive: true});
  writeFileSync(path.join(s3DirectoryPath, 'index.yaml'), JSON.stringify({apiVersion: 'v1', entries: {webapp: []}}));

  writeExecutableFile(
    path.join(fakeBinDirectoryPath, 'aws'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const argumentsList = process.argv.slice(2);
const operation = argumentsList[1];
const stateDirectoryPath = process.env.FAKE_S3_DIRECTORY;
const operationLogPath = path.join(stateDirectoryPath, 'operations.log');
const objectKeyIndex = argumentsList.indexOf('--key');
const objectKey = argumentsList[objectKeyIndex + 1];
const objectPath = path.join(stateDirectoryPath, path.basename(objectKey));
function readOptionValue(optionName) {
  const optionIndex = argumentsList.indexOf(optionName);
  return optionIndex < 0 ? undefined : argumentsList[optionIndex + 1];
}
function calculateEtag(filePath) {
  const digest = createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  return '"' + digest + '"';
}
if (operation === 'get-object') {
  if (!fs.existsSync(objectPath)) {
    process.stderr.write('An error occurred (404) when calling the GetObject operation: NoSuchKey');
    process.exit(1);
  }
  fs.copyFileSync(objectPath, argumentsList[argumentsList.length - 1]);
  process.stdout.write(JSON.stringify({ETag: calculateEtag(objectPath)}));
  process.exit(0);
}
if (operation === 'put-object') {
  const sourcePath = readOptionValue('--body');
  const ifMatch = readOptionValue('--if-match');
  const ifNoneMatch = readOptionValue('--if-none-match');
  fs.appendFileSync(operationLogPath, 'put ' + objectKey + ' if-none-match=' + (ifNoneMatch || '') + ' if-match=' + (ifMatch || '') + '\\n');
  if (objectKey.endsWith('/index.yaml')) {
    const failedIndexUpdateMarkerPath = path.join(stateDirectoryPath, 'index-write-failed-once');
    if (process.env.FAKE_S3_FAIL_INDEX_UPDATE_ONCE === 'true' && !fs.existsSync(failedIndexUpdateMarkerPath)) {
      if (ifMatch !== calculateEtag(objectPath)) {
        process.stderr.write('An error occurred (412) when calling the PutObject operation: PreconditionFailed');
        process.exit(1);
      }
      fs.writeFileSync(failedIndexUpdateMarkerPath, 'failed once');
      const concurrentlyUpdatedIndex = JSON.parse(fs.readFileSync(objectPath, 'utf8'));
      concurrentlyUpdatedIndex.entries['wire-server'] = [
        {
          name: 'wire-server',
          version: '5.34.0',
          appVersion: '5.34.0',
          digest: '5'.repeat(64),
          urls: ['wire-server-5.34.0.tgz'],
        },
      ];
      fs.writeFileSync(objectPath, JSON.stringify(concurrentlyUpdatedIndex));
      process.stderr.write('An error occurred (412) when calling the PutObject operation: PreconditionFailed');
      process.exit(1);
    }
    if (ifMatch !== calculateEtag(objectPath)) {
      process.stderr.write('An error occurred (412) when calling the PutObject operation: PreconditionFailed');
      process.exit(1);
    }
  } else if (ifNoneMatch !== '*' || fs.existsSync(objectPath)) {
    process.stderr.write('An error occurred (412) when calling the PutObject operation: PreconditionFailed');
    process.exit(1);
  }
  fs.copyFileSync(sourcePath, objectPath);
  process.stdout.write(JSON.stringify({ETag: calculateEtag(objectPath)}));
  process.exit(0);
}
process.stderr.write('Unsupported fake AWS operation: ' + operation);
process.exit(1);
`,
  );

  writeExecutableFile(
    path.join(fakeBinDirectoryPath, 'helm'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const operation = process.argv[2];
const operationArguments = process.argv.slice(3);
fs.appendFileSync(process.env.FAKE_HELM_OPERATION_LOG, operation + '\\n');
function optionValue(optionName) {
  const optionIndex = operationArguments.indexOf(optionName);
  return operationArguments[optionIndex + 1];
}
function readChartMetadata(archivePath) {
  return execFileSync('tar', ['-xOzf', archivePath, 'webapp/Chart.yaml'], {encoding: 'utf8'});
}
function readYamlField(yamlContents, fieldName) {
  const fieldMatch = yamlContents.match(new RegExp('^' + fieldName + ':\\\\s*(.*)$', 'm'));
  return fieldMatch ? fieldMatch[1] : '';
}
if (operation === 'package') {
  const sourceChartPath = path.resolve(operationArguments[0]);
  const chartVersion = optionValue('--version');
  const appVersion = optionValue('--app-version');
  const destinationPath = optionValue('--destination');
  const packageContentsPath = path.join(destinationPath, 'package-contents');
  const packageChartPath = path.join(packageContentsPath, 'webapp');
  fs.mkdirSync(packageChartPath, {recursive: true});
  fs.cpSync(sourceChartPath, packageChartPath, {recursive: true});
  if (process.env.FAKE_CHART_EXTRA_FILE_NAME) {
    const extraChartFilePath = path.join(packageChartPath, process.env.FAKE_CHART_EXTRA_FILE_NAME);
    fs.mkdirSync(path.dirname(extraChartFilePath), {recursive: true});
    fs.writeFileSync(extraChartFilePath, 'extra archive member');
  }
  let chartYaml = fs.readFileSync(path.join(packageChartPath, 'Chart.yaml'), 'utf8');
  chartYaml = chartYaml.replace(/^version:.*$/m, 'version: ' + chartVersion);
  if (/^appVersion:/m.test(chartYaml)) {
    chartYaml = chartYaml.replace(/^appVersion:.*$/m, 'appVersion: ' + appVersion);
  } else {
    chartYaml = chartYaml.replace(/^(version:.*)$/m, '$1\\nappVersion: ' + appVersion);
  }
  if (process.env.FAKE_CHART_DESCRIPTION) {
    chartYaml = chartYaml.replace(/^description:.*$/m, 'description: ' + process.env.FAKE_CHART_DESCRIPTION);
  }
  fs.writeFileSync(path.join(packageChartPath, 'Chart.yaml'), chartYaml);
  const archivePath = path.join(destinationPath, 'webapp-' + chartVersion + '.tgz');
  const archiveArguments = ['-czf', archivePath, '-C', packageContentsPath, 'webapp'];
  if (process.env.FAKE_CHART_DUPLICATE_CHART_YAML === 'true') {
    archiveArguments.push('webapp/Chart.yaml');
  }
  execFileSync('tar', archiveArguments);
  fs.rmSync(packageContentsPath, {recursive: true, force: true});
  process.stdout.write('Successfully packaged chart to ' + archivePath + '\\n');
  process.exit(0);
}
if (operation === 'show' && operationArguments[0] === 'chart') {
  process.stdout.write(readChartMetadata(operationArguments[1]));
  process.exit(0);
}
if (operation === 'repo' && operationArguments[0] === 'index') {
  const chartDirectoryPath = operationArguments[1];
  const mergeIndexPath = optionValue('--merge');
  const existingIndex = JSON.parse(fs.readFileSync(mergeIndexPath, 'utf8'));
  const chartFileName = fs.readdirSync(chartDirectoryPath).find((fileName) => fileName.endsWith('.tgz'));
  const chartArchivePath = path.join(chartDirectoryPath, chartFileName);
  const chartYaml = readChartMetadata(chartArchivePath);
  const chartVersion = readYamlField(chartYaml, 'version');
  const appVersion = readYamlField(chartYaml, 'appVersion');
  const digest = createHash('sha256').update(fs.readFileSync(chartArchivePath)).digest('hex');
  existingIndex.entries.webapp.push({
    name: 'webapp',
    version: chartVersion,
    appVersion,
    digest,
    urls: [chartFileName],
  });
  fs.writeFileSync(path.join(chartDirectoryPath, 'index.yaml'), JSON.stringify(existingIndex));
  process.exit(0);
}
process.stderr.write('Unsupported fake Helm command: ' + operation);
process.exit(1);
`,
  );

  writeExecutableFile(
    path.join(fakeBinDirectoryPath, 'yq'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const argumentsList = process.argv.slice(2);
if (argumentsList[0] === '-r') {
  const fieldName = argumentsList[1].slice(1);
  const inputContents = fs.readFileSync(0, 'utf8');
  const fieldMatch = inputContents.match(new RegExp('^' + fieldName + ':\\\\s*(.*)$', 'm'));
  process.stdout.write((fieldMatch ? fieldMatch[1] : '') + '\\n');
  process.exit(0);
}
if (argumentsList[0].startsWith('--output-format=')) {
  const indexContents = JSON.parse(fs.readFileSync(argumentsList[2], 'utf8'));
  process.stdout.write(JSON.stringify(indexContents.entries.webapp || []));
  process.exit(0);
}
process.stderr.write('Unsupported fake yq arguments');
process.exit(1);
`,
  );

  writeExecutableFile(
    path.join(fakeBinDirectoryPath, 'sha256sum'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const archivePath = process.argv.at(-1);
const digest = process.env.FAKE_SHA256_OVERRIDE || createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');
process.stdout.write(digest + '  ' + archivePath + '\\n');
`,
  );

  return {directoryPath, s3DirectoryPath, githubOutputPath, fakeBinDirectoryPath, helmOperationLogPath};
}

function createFakeChartArchive(options: {
  readonly fixture: FakePublicationFixture;
  readonly version: string;
  readonly appVersion: string;
  readonly description?: string;
  readonly extraChartFileName?: string;
  readonly duplicateChartYamlEntry?: boolean;
}): string {
  const archiveDirectoryPath = path.join(options.fixture.directoryPath, 'seed-chart');
  mkdirSync(archiveDirectoryPath, {recursive: true});
  const helmExecutablePath = path.join(options.fixture.fakeBinDirectoryPath, 'helm');

  execFileSync(
    helmExecutablePath,
    [
      'package',
      './charts/webapp',
      '--version',
      options.version,
      '--app-version',
      options.appVersion,
      '--destination',
      archiveDirectoryPath,
    ],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: {
        ...process.env,
        COPYFILE_DISABLE: '1',
        FAKE_HELM_OPERATION_LOG: options.fixture.helmOperationLogPath,
        FAKE_CHART_DESCRIPTION: options.description,
        FAKE_CHART_EXTRA_FILE_NAME: options.extraChartFileName,
        FAKE_CHART_DUPLICATE_CHART_YAML: String(options.duplicateChartYamlEntry ?? false),
      },
    },
  );

  return path.join(archiveDirectoryPath, `webapp-${options.version}.tgz`);
}

function runPublicationScript(options: RunPublicationOptions): SpawnSyncReturns<string> {
  const publicationScriptPath = path.join(process.cwd(), 'tools/helmPublication/publishProductionHelm.sh');
  const processEnvironment = {
    ...process.env,
    APPLICATION_VERSION: options.applicationVersion,
    CHART_REPOSITORY_NAME: 'charts-webapp',
    CHART_REPOSITORY_URL: 's3://public.wire.com/charts-webapp',
    COPYFILE_DISABLE: '1',
    DOCKER_IMAGE_TAG: options.immutableImageTag,
    FAKE_S3_DIRECTORY: options.fixture.s3DirectoryPath,
    FAKE_S3_FAIL_INDEX_UPDATE_ONCE: String(options.failIndexUpdateOnce ?? false),
    FAKE_SHA256_OVERRIDE: options.archiveSha256Override ?? '',
    FAKE_HELM_OPERATION_LOG: options.fixture.helmOperationLogPath,
    GITHUB_OUTPUT: options.fixture.githubOutputPath,
    RUNNER_TEMP: options.fixture.directoryPath,
    PATH: `${options.fixture.fakeBinDirectoryPath}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`,
  };

  return spawnSync('bash', [publicationScriptPath], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: processEnvironment,
  });
}

function readS3ArchiveDigest(fixture: FakePublicationFixture, archiveFileName: string): string {
  const archivePath = path.join(fixture.s3DirectoryPath, archiveFileName);
  const archiveContents = readFileSync(archivePath);

  return createHash('sha256').update(archiveContents).digest('hex');
}

function readS3ObjectEtag(fixture: FakePublicationFixture, objectFileName: string): string {
  const objectPath = path.join(fixture.s3DirectoryPath, objectFileName);
  const objectContents = readFileSync(objectPath);
  const objectDigest = createHash('sha256').update(objectContents).digest('hex');

  return `"${objectDigest}"`;
}

function seedPinnedV1Chart(fixture: FakePublicationFixture): string {
  const chartVersion = '0.8.0-pre.3789';
  const immutableImageTag = '2026-10-06.1-production-v0.34.9-0-2dc009e';
  const chartArchivePath = createFakeChartArchive({
    fixture,
    version: chartVersion,
    appVersion: immutableImageTag,
  });
  const publishedArchivePath = path.join(fixture.s3DirectoryPath, `webapp-${chartVersion}.tgz`);

  copyFileSync(chartArchivePath, publishedArchivePath);
  writeFileSync(
    path.join(fixture.s3DirectoryPath, 'index.yaml'),
    JSON.stringify({
      apiVersion: 'v1',
      entries: {
        webapp: [
          {
            name: 'webapp',
            version: chartVersion,
            appVersion: immutableImageTag,
            digest: '22137b346446b1751585d98e921c0c65d3dd6e46048891959ec104c0c94058e5',
            urls: [`webapp-${chartVersion}.tgz`],
          },
        ],
      },
    }),
  );

  return publishedArchivePath;
}

describe('Production Helm publication against fake S3', () => {
  it('publishes the canonical release version and verifies the resulting archive', () => {
    const fixture = createFakePublicationFixture();
    const releaseVersion = '1.2.2-rc.1';
    const immutableImageTag = 'v1.2.2-rc.1-v0.34.9-0-1234567';

    try {
      const actualPublication = runPublicationScript({fixture, applicationVersion: releaseVersion, immutableImageTag});
      const publishedIndex = JSON.parse(readFileSync(path.join(fixture.s3DirectoryPath, 'index.yaml'), 'utf8')) as {
        entries: {webapp: readonly {version: string; appVersion: string; digest: string; urls: readonly string[]}[]};
      };
      const publishedChart = publishedIndex.entries.webapp.at(0);

      nodeAssert.equal(actualPublication.status, 0, actualPublication.stderr);
      expect(readFileSync(fixture.githubOutputPath, 'utf8')).toContain(`helm_chart_version=${releaseVersion}`);
      nodeAssert(publishedChart !== undefined);
      expect(publishedChart.version).toBe(releaseVersion);
      expect(publishedChart.appVersion).toBe(immutableImageTag);
      expect(publishedChart.digest).toBe(readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`));
      expect(publishedChart.urls).toEqual([`webapp-${releaseVersion}.tgz`]);
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });

  it('reuses an unindexed matching archive and completes its index update without replacing the archive', () => {
    const fixture = createFakePublicationFixture();
    const releaseVersion = '1.2.2';
    const immutableImageTag = 'v1.2.2-v0.34.9-0-1234567';

    try {
      const seedArchivePath = createFakeChartArchive({fixture, version: releaseVersion, appVersion: immutableImageTag});
      const publishedArchivePath = path.join(fixture.s3DirectoryPath, `webapp-${releaseVersion}.tgz`);
      copyFileSync(seedArchivePath, publishedArchivePath);
      const expectedArchiveDigest = readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`);
      const expectedIndexEtag = readS3ObjectEtag(fixture, 'index.yaml');

      const actualPublication = runPublicationScript({fixture, applicationVersion: releaseVersion, immutableImageTag});
      const operationLogPath = path.join(fixture.s3DirectoryPath, 'operations.log');
      const operationLog = existsSync(operationLogPath) ? readFileSync(operationLogPath, 'utf8') : '';

      nodeAssert.equal(actualPublication.status, 0, actualPublication.stderr);
      expect(readFileSync(fixture.githubOutputPath, 'utf8')).toContain(`helm_chart_version=${releaseVersion}`);
      expect(readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`)).toBe(expectedArchiveDigest);
      expect(operationLog).toBe(`put charts-webapp/index.yaml if-none-match= if-match=${expectedIndexEtag}\n`);
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });

  it('recovers after a conditional index write failure without replacing the immutable archive', () => {
    const fixture = createFakePublicationFixture();
    const releaseVersion = '1.2.3';
    const immutableImageTag = 'v1.2.3-v0.34.9-0-1234567';
    const originalIndexEtag = readS3ObjectEtag(fixture, 'index.yaml');

    try {
      const failedPublication = runPublicationScript({
        fixture,
        applicationVersion: releaseVersion,
        immutableImageTag,
        failIndexUpdateOnce: true,
      });
      const publishedArchivePath = path.join(fixture.s3DirectoryPath, `webapp-${releaseVersion}.tgz`);
      const archivedChartContents = readFileSync(publishedArchivePath);
      const indexAfterFailure = JSON.parse(readFileSync(path.join(fixture.s3DirectoryPath, 'index.yaml'), 'utf8')) as {
        entries: {
          webapp: readonly unknown[];
          'wire-server': readonly {version: string; appVersion: string; digest: string; urls: readonly string[]}[];
        };
      };
      const updatedIndexEtag = readS3ObjectEtag(fixture, 'index.yaml');

      expect(failedPublication.status).not.toBe(0);
      expect(failedPublication.stderr).toContain(
        `Unable to update the Helm repository index against ETag ${originalIndexEtag}`,
      );
      expect(indexAfterFailure.entries.webapp).toEqual([]);
      expect(indexAfterFailure.entries['wire-server'].at(0)?.version).toBe('5.34.0');
      expect(updatedIndexEtag).not.toBe(originalIndexEtag);

      const recoveredPublication = runPublicationScript({
        fixture,
        applicationVersion: releaseVersion,
        immutableImageTag,
        failIndexUpdateOnce: true,
      });
      const publishedIndex = JSON.parse(readFileSync(path.join(fixture.s3DirectoryPath, 'index.yaml'), 'utf8')) as {
        entries: {
          webapp: readonly {version: string; appVersion: string; digest: string; urls: readonly string[]}[];
          'wire-server': readonly {version: string; appVersion: string; digest: string; urls: readonly string[]}[];
        };
      };
      const publishedChart = publishedIndex.entries.webapp.at(0);
      const operationLog = readFileSync(path.join(fixture.s3DirectoryPath, 'operations.log'), 'utf8');
      const expectedConditionalWrites = [
        `put charts-webapp/webapp-${releaseVersion}.tgz if-none-match=* if-match=`,
        `put charts-webapp/index.yaml if-none-match= if-match=${originalIndexEtag}`,
        `put charts-webapp/index.yaml if-none-match= if-match=${updatedIndexEtag}`,
      ];

      nodeAssert.equal(recoveredPublication.status, 0, recoveredPublication.stderr);
      expect(readFileSync(publishedArchivePath)).toEqual(archivedChartContents);
      expect(operationLog.trimEnd().split('\n')).toEqual(expectedConditionalWrites);
      expect(readFileSync(fixture.githubOutputPath, 'utf8')).toContain(`helm_chart_version=${releaseVersion}`);
      nodeAssert(publishedChart !== undefined);
      expect(publishedChart.version).toBe(releaseVersion);
      expect(publishedChart.appVersion).toBe(immutableImageTag);
      expect(publishedChart.digest).toBe(readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`));
      expect(publishedChart.urls).toEqual([`webapp-${releaseVersion}.tgz`]);
      expect(publishedIndex.entries['wire-server'].at(0)?.version).toBe('5.34.0');
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });

  it('validates a pinned historical archive without repackaging it', () => {
    const fixture = createFakePublicationFixture();
    const immutableImageTag = '2026-10-06.1-production-v0.34.9-0-2dc009e';
    const historicalArchiveSha256 = '22137b346446b1751585d98e921c0c65d3dd6e46048891959ec104c0c94058e5';

    try {
      const originalArchivePath = seedPinnedV1Chart(fixture);
      const originalArchiveContents = readFileSync(originalArchivePath);
      writeFileSync(fixture.helmOperationLogPath, '');

      const actualPublication = runPublicationScript({
        fixture,
        applicationVersion: '1.0.0',
        immutableImageTag,
        archiveSha256Override: historicalArchiveSha256,
      });
      const helmOperations = readFileSync(fixture.helmOperationLogPath, 'utf8');

      nodeAssert.equal(actualPublication.status, 0, actualPublication.stderr);
      expect(helmOperations).not.toContain('package');
      expect(helmOperations).toContain('show');
      expect(readFileSync(originalArchivePath)).toEqual(originalArchiveContents);
      expect(readFileSync(fixture.githubOutputPath, 'utf8')).toContain('helm_chart_version=0.8.0-pre.3789');
      expect(existsSync(path.join(fixture.s3DirectoryPath, 'operations.log'))).toBe(false);
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });

  it('rejects a pinned historical archive with a different digest without repackaging', () => {
    const fixture = createFakePublicationFixture();
    const immutableImageTag = '2026-10-06.1-production-v0.34.9-0-2dc009e';

    try {
      seedPinnedV1Chart(fixture);
      writeFileSync(fixture.helmOperationLogPath, '');

      const actualPublication = runPublicationScript({
        fixture,
        applicationVersion: '1.0.0',
        immutableImageTag,
        archiveSha256Override: '0'.repeat(64),
      });
      const helmOperations = readFileSync(fixture.helmOperationLogPath, 'utf8');

      expect(actualPublication.status).not.toBe(0);
      expect(actualPublication.stderr).toContain('does not match its published SHA-256');
      expect(helmOperations).not.toContain('package');
      expect(helmOperations).toContain('show');
      expect(existsSync(fixture.githubOutputPath)).toBe(false);
      expect(existsSync(path.join(fixture.s3DirectoryPath, 'operations.log'))).toBe(false);
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });

  it('reuses an indexed matching archive without writing to S3', () => {
    const fixture = createFakePublicationFixture();
    const releaseVersion = '1.2.3';
    const immutableImageTag = 'v1.2.3-v0.34.9-0-1234567';

    try {
      const firstPublication = runPublicationScript({fixture, applicationVersion: releaseVersion, immutableImageTag});
      const expectedArchiveDigest = readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`);
      const operationLogPath = path.join(fixture.s3DirectoryPath, 'operations.log');

      nodeAssert.equal(firstPublication.status, 0, firstPublication.stderr);
      rmSync(operationLogPath, {force: true});

      const secondPublication = runPublicationScript({fixture, applicationVersion: releaseVersion, immutableImageTag});

      nodeAssert.equal(secondPublication.status, 0, secondPublication.stderr);
      expect(secondPublication.stdout).toContain(`Reusing existing Helm chart version ${releaseVersion}.`);
      expect(readFileSync(fixture.githubOutputPath, 'utf8')).toContain(`helm_chart_version=${releaseVersion}`);
      expect(readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`)).toBe(expectedArchiveDigest);
      expect(existsSync(operationLogPath)).toBe(false);
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });

  it('rejects a conflicting unindexed archive without changing its bytes or the index', () => {
    const fixture = createFakePublicationFixture();
    const releaseVersion = '1.2.3';
    const immutableImageTag = 'v1.2.3-v0.34.9-0-1234567';

    try {
      const seedArchivePath = createFakeChartArchive({
        fixture,
        version: releaseVersion,
        appVersion: 'different-immutable-image',
      });
      const publishedArchivePath = path.join(fixture.s3DirectoryPath, `webapp-${releaseVersion}.tgz`);
      copyFileSync(seedArchivePath, publishedArchivePath);
      const expectedArchiveDigest = readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`);
      const expectedIndexContents = readFileSync(path.join(fixture.s3DirectoryPath, 'index.yaml'), 'utf8');

      const actualPublication = runPublicationScript({fixture, applicationVersion: releaseVersion, immutableImageTag});

      expect(actualPublication.status).not.toBe(0);
      expect(actualPublication.stderr).toContain('Helm archive has image tag different-immutable-image');
      expect(readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`)).toBe(expectedArchiveDigest);
      expect(readFileSync(path.join(fixture.s3DirectoryPath, 'index.yaml'), 'utf8')).toBe(expectedIndexContents);
      expect(existsSync(path.join(fixture.s3DirectoryPath, 'operations.log'))).toBe(false);
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });

  it('rejects a matching chart identity with different archive content', () => {
    const fixture = createFakePublicationFixture();
    const releaseVersion = '1.2.3';
    const immutableImageTag = 'v1.2.3-v0.34.9-0-1234567';

    try {
      const seedArchivePath = createFakeChartArchive({
        fixture,
        version: releaseVersion,
        appVersion: immutableImageTag,
        description: 'Chart content from a different release source',
      });
      const publishedArchivePath = path.join(fixture.s3DirectoryPath, `webapp-${releaseVersion}.tgz`);
      copyFileSync(seedArchivePath, publishedArchivePath);
      const expectedArchiveDigest = readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`);
      const expectedIndexContents = readFileSync(path.join(fixture.s3DirectoryPath, 'index.yaml'), 'utf8');

      const actualPublication = runPublicationScript({fixture, applicationVersion: releaseVersion, immutableImageTag});

      expect(actualPublication.status).not.toBe(0);
      expect(actualPublication.stderr).toContain('Existing Helm chart archive has content that differs');
      expect(readS3ArchiveDigest(fixture, `webapp-${releaseVersion}.tgz`)).toBe(expectedArchiveDigest);
      expect(readFileSync(path.join(fixture.s3DirectoryPath, 'index.yaml'), 'utf8')).toBe(expectedIndexContents);
      expect(existsSync(path.join(fixture.s3DirectoryPath, 'operations.log'))).toBe(false);
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });

  it('rejects an otherwise matching archive with an extra chart member', () => {
    const fixture = createFakePublicationFixture();
    const releaseVersion = '1.2.3';
    const immutableImageTag = 'v1.2.3-v0.34.9-0-1234567';

    try {
      const seedArchivePath = createFakeChartArchive({
        fixture,
        version: releaseVersion,
        appVersion: immutableImageTag,
        extraChartFileName: 'fixtures/unexpected.yaml',
      });
      copyFileSync(seedArchivePath, path.join(fixture.s3DirectoryPath, `webapp-${releaseVersion}.tgz`));

      const actualPublication = runPublicationScript({fixture, applicationVersion: releaseVersion, immutableImageTag});

      expect(actualPublication.status).not.toBe(0);
      expect(actualPublication.stderr).toContain('Existing Helm chart archive has content that differs');
      expect(existsSync(path.join(fixture.s3DirectoryPath, 'operations.log'))).toBe(false);
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });

  it('rejects duplicate members in an otherwise matching chart archive', () => {
    const fixture = createFakePublicationFixture();
    const releaseVersion = '1.2.3';
    const immutableImageTag = 'v1.2.3-v0.34.9-0-1234567';

    try {
      const seedArchivePath = createFakeChartArchive({
        fixture,
        version: releaseVersion,
        appVersion: immutableImageTag,
        duplicateChartYamlEntry: true,
      });
      copyFileSync(seedArchivePath, path.join(fixture.s3DirectoryPath, `webapp-${releaseVersion}.tgz`));

      const actualPublication = runPublicationScript({fixture, applicationVersion: releaseVersion, immutableImageTag});

      expect(actualPublication.status).not.toBe(0);
      expect(actualPublication.stderr).toContain('Duplicate chart archive member: webapp/Chart.yaml');
      expect(existsSync(path.join(fixture.s3DirectoryPath, 'operations.log'))).toBe(false);
    } finally {
      rmSync(fixture.directoryPath, {recursive: true, force: true});
    }
  });
});
