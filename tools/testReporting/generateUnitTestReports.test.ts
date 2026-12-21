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

import {
  createCombinedReport,
  createManifest,
  createProjectReport,
  createReportFileName,
  createVitestProjectListCommand,
  createVitestTestCommand,
  discoverTestableProjects,
  findTestableProjects,
  runProjectTestReports,
  sanitizeProjectNameForFileName,
} from './generateUnitTestReports.ts';
import type {ProjectTestResult, ReportSettings, TestableProject} from './generateUnitTestReports.ts';
import {describe, expect, it} from 'vitest';

const reportSettings: ReportSettings = {
  branchName: 'dev',
  combinedReportFile: 'unit-tests.log',
  commitSha: 'abc123',
  reportsDirectory: 'unit-test-reports',
  runDate: '2026-07-10T12:00:00.000Z',
  workspaceRoot: '/workspace',
};

function createProjectTestResult(project: TestableProject, exitCode: number, output: string): ProjectTestResult {
  return {
    command: createVitestTestCommand(project),
    exitCode,
    output,
    project,
    reportFileName: createReportFileName(project.name, reportSettings.commitSha),
    status: exitCode === 0 ? 'passed' : 'failed',
  };
}

describe('generate-unit-test-reports', (): void => {
  it.each(['browser', 'core-lib', 'node', 'webapp'])(
    'discovers and deduplicates the %s Vitest project without parsing stderr warnings',
    async (projectName): Promise<void> => {
      const vitestListOutput = JSON.stringify([
        {file: `apps/webapp/src/${projectName}/first.test.ts`, projectName},
        {file: `apps/webapp/src/${projectName}/second.test.ts`, projectName},
        {file: 'apps/webapp/src/legacy.test.ts', projectName: 'webapp-legacy'},
      ]);
      const vitestStderrWarning = 'Vitest emitted a warning before completing test discovery';

      const actualProjects = await discoverTestableProjects(async () => {
        return {
          exitCode: 0,
          output: `${vitestListOutput}\n${vitestStderrWarning}`,
          standardOutput: vitestListOutput,
        };
      });

      expect(actualProjects).toEqual([{name: projectName}, {name: 'webapp-legacy'}]);
    },
  );

  it.each([
    ['malformed JSON', '{', 'Vitest did not return valid project list JSON'],
    [
      'an entry without a project name',
      JSON.stringify([{file: 'apps/webapp/example.test.ts'}]),
      'Vitest project list entry is missing its project name',
    ],
  ])('rejects Vitest discovery output with %s', (_description, vitestListOutput, expectedErrorMessage): void => {
    expect(() => {
      return findTestableProjects(vitestListOutput);
    }).toThrow(expectedErrorMessage);
  });

  it('creates Vitest discovery and project test commands', (): void => {
    const actualDiscoveryCommand = createVitestProjectListCommand();
    const actualTestCommand = createVitestTestCommand({name: 'webapp'});

    expect(actualDiscoveryCommand).toEqual({
      command: 'npx',
      commandArguments: ['vitest', 'list', '--config', './vitest.config.mts', '--filesOnly', '--json'],
    });
    expect(actualTestCommand).toEqual({
      command: 'npx',
      commandArguments: ['just', 'test', '--project', 'webapp', '--reporter=verbose'],
    });
  });

  it('creates stable report file names from sanitized project names and commit SHA values', (): void => {
    const actualFileName = createReportFileName('@wireapp/api client', 'abc123');

    expect(actualFileName).toBe('unit-tests--wireapp-api-client-abc123.log');
  });

  it.each([
    ['api-client-lib', 'api-client-lib'],
    ['@wireapp/api client', '-wireapp-api-client'],
    ['@wireapp/react.ui_kit', '-wireapp-react.ui_kit'],
  ])('sanitizeProjectNameForFileName() maps "%s" to "%s"', (projectName, expectedSanitizedProjectName): void => {
    const actualSanitizedProjectName = sanitizeProjectNameForFileName(projectName);

    expect(actualSanitizedProjectName).toBe(expectedSanitizedProjectName);
  });

  it('writes consistent metadata into project reports and the manifest', (): void => {
    const projectTestResults = [
      createProjectTestResult({name: 'node'}, 0, 'node output'),
      createProjectTestResult({name: 'webapp'}, 1, 'webapp output'),
    ];
    const actualProjectReport = createProjectReport(projectTestResults[0], reportSettings);
    const actualManifest = createManifest(projectTestResults, reportSettings);

    expect(actualProjectReport).toContain('BRANCH = dev');
    expect(actualProjectReport).toContain('COMMIT SHA = abc123');
    expect(actualProjectReport).toContain('TEST RUN DATE = 2026-07-10T12:00:00.000Z');
    expect(actualProjectReport).toContain('STATUS = passed');
    expect(actualManifest).toEqual({
      branch: 'dev',
      commitSha: 'abc123',
      overallStatus: 'failed',
      projects: [
        {
          command: 'npx just test --project node --reporter=verbose',
          exitCode: 0,
          name: 'node',
          reportFileName: 'unit-tests-node-abc123.log',
          status: 'passed',
        },
        {
          command: 'npx just test --project webapp --reporter=verbose',
          exitCode: 1,
          name: 'webapp',
          reportFileName: 'unit-tests-webapp-abc123.log',
          status: 'failed',
        },
      ],
      runDate: '2026-07-10T12:00:00.000Z',
    });
  });

  it('creates a combined report with every project once in sorted order and explicit delimiters', (): void => {
    const projectTestResults = [
      createProjectTestResult({name: 'webapp'}, 0, 'webapp output'),
      createProjectTestResult({name: 'node'}, 0, 'node output'),
    ];
    const actualCombinedReport = createCombinedReport(projectTestResults, reportSettings);

    expect(actualCombinedReport).toContain('===== BEGIN PROJECT: node =====');
    expect(actualCombinedReport).toContain('===== END PROJECT: node =====');
    expect(actualCombinedReport).toContain('===== BEGIN PROJECT: webapp =====');
    expect(actualCombinedReport.indexOf('BEGIN PROJECT: node')).toBeLessThan(
      actualCombinedReport.indexOf('BEGIN PROJECT: webapp'),
    );
    expect((actualCombinedReport.match(/===== BEGIN PROJECT:/g) ?? []).length).toBe(2);
  });

  it('continues after failures and returns a failing result for the failed project', async (): Promise<void> => {
    const testableProjects = [{name: 'first-project'}, {name: 'second-project'}] satisfies readonly TestableProject[];
    const executedProjectNames: string[] = [];
    const projectTestResults = await runProjectTestReports(
      testableProjects,
      reportSettings,
      async (command, commandArguments) => {
        expect(command).toBe('npx');

        const projectOptionIndex = commandArguments.indexOf('--project');
        if (projectOptionIndex === -1) {
          throw new Error('The project test command did not contain a project option');
        }

        const projectName = commandArguments.at(projectOptionIndex + 1);
        if (projectName === undefined) {
          throw new Error('The project test command did not contain a project name');
        }
        executedProjectNames.push(projectName);

        return {
          exitCode: projectName === 'first-project' ? 1 : 0,
          output: `${projectName} output`,
          standardOutput: '',
        };
      },
    );

    expect(executedProjectNames).toEqual(['first-project', 'second-project']);
    expect(
      projectTestResults.map((projectTestResult): string => {
        return projectTestResult.status;
      }),
    ).toEqual(['failed', 'passed']);
    expect(createManifest(projectTestResults, reportSettings).overallStatus).toBe('failed');
  });
});
