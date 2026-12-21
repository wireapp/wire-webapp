import {isFunction} from '@sindresorhus/is';
import {Router, type Request, type RequestHandler, type Response} from 'express';
import {arrayFirst, assertDefined} from 'ts-extras';

import {createBuildMetadata, type BuildMetadata} from '../../configuration/buildMetadata.ts';
import {generateConfig as generateClientConfig} from '../../configuration/client.config.ts';
import type {Env} from '../../configuration/env.ts';

import {createClientVersionCheckRoute} from './clientVersionCheckRoute.ts';
import {describe, expect, it} from 'vitest';

const clientAssetVersionHeaderName = 'Wire-Client-Version';

type ClientVersionCheckRouteOverrides = {
  readonly deployedAssetVersion?: string;
  readonly isClientVersionEnforcementEnabled?: boolean;
};

type FakeResponse = {
  readonly response: Response;
  readonly sentStatusCodes: number[];
  readonly statusCodes: number[];
  readonly jsonBodies: unknown[];
};

type InvokedRoute = FakeResponse & {
  readonly requestHeaderNames: string[];
};

type InvokeRouteOptions = ClientVersionCheckRouteOverrides & {
  readonly clientAssetVersion: string | undefined;
};

type RouteRegistration = {
  readonly routePath: string;
  readonly routeHandler: RequestHandler;
};

type ClientVersionCheckRouteTestDependencies = Parameters<typeof createClientVersionCheckRoute>[0] & {
  readonly routeRegistrations: RouteRegistration[];
};

function createClientVersionCheckRouteDependencies(
  overrides: ClientVersionCheckRouteOverrides = {},
): ClientVersionCheckRouteTestDependencies {
  const routeRegistrations: RouteRegistration[] = [];
  const router = {
    get(routePath: string, routeHandler: RequestHandler): Router {
      routeRegistrations.push({routePath, routeHandler});

      return router as unknown as Router;
    },
  } as unknown as Router;

  return {
    router,
    routeRegistrations,
    deployedAssetVersion: overrides.deployedAssetVersion ?? 'main-deployed',
    isClientVersionEnforcementEnabled: overrides.isClientVersionEnforcementEnabled ?? false,
  };
}

function createFakeResponse(): FakeResponse {
  const sentStatusCodes: number[] = [];
  const statusCodes: number[] = [];
  const jsonBodies: unknown[] = [];
  const responseShape = {
    sendStatus(statusCode: number): Response {
      sentStatusCodes.push(statusCode);

      return responseShape as unknown as Response;
    },
    set(): Response {
      return responseShape as unknown as Response;
    },
    status(statusCode: number): Response {
      statusCodes.push(statusCode);

      return responseShape as unknown as Response;
    },
    json(body: unknown): Response {
      jsonBodies.push(body);

      return responseShape as unknown as Response;
    },
  };

  return {
    response: responseShape as unknown as Response,
    sentStatusCodes,
    statusCodes,
    jsonBodies,
  };
}

function invokeClientVersionCheckRoute(options: InvokeRouteOptions): InvokedRoute {
  const fakeResponse = createFakeResponse();
  const requestHeaderNames: string[] = [];
  const fakeRequest = {
    header(headerName: string): string | undefined {
      requestHeaderNames.push(headerName);

      return options.clientAssetVersion;
    },
  } as unknown as Request;
  const dependencies = createClientVersionCheckRouteDependencies(options);

  createClientVersionCheckRoute(dependencies);
  const routeRegistration = arrayFirst(dependencies.routeRegistrations);
  assertDefined(routeRegistration, 'Expected the client version check route to be registered');
  routeRegistration.routeHandler(fakeRequest, fakeResponse.response, () => {
    return undefined;
  });

  return {...fakeResponse, requestHeaderNames};
}

describe('/client-version-check', () => {
  it('listens on /client-version-check path', () => {
    const dependencies = createClientVersionCheckRouteDependencies();

    createClientVersionCheckRoute(dependencies);

    const registeredRoutePaths = dependencies.routeRegistrations.map(routeRegistration => {
      return routeRegistration.routePath;
    });

    expect(registeredRoutePaths).toStrictEqual(['/client-version-check']);
    expect(isFunction(arrayFirst(dependencies.routeRegistrations)?.routeHandler)).toBe(true);
  });

  it.each([undefined, '', '   '])(
    'returns HTTP 400 for a missing or blank client asset identity (%s)',
    clientAssetVersion => {
      const fakeResponse = invokeClientVersionCheckRoute({clientAssetVersion});

      expect(fakeResponse.sentStatusCodes).toStrictEqual([400]);
    },
  );

  it.each(['main-aaaaaaa', 'dev-aaaaaaa', '2026-08-03.1-aaaaaaa', '2026.07.20.06.18.03'])(
    'returns HTTP 200 for non-empty identity %s when enforcement is disabled',
    clientAssetVersion => {
      const fakeResponse = invokeClientVersionCheckRoute({
        clientAssetVersion,
        deployedAssetVersion: 'main-bbbbbbb',
        isClientVersionEnforcementEnabled: false,
      });

      expect(fakeResponse.sentStatusCodes).toStrictEqual([200]);
      expect(fakeResponse.statusCodes).toStrictEqual([]);
    },
  );

  it('returns HTTP 200 when enforcement is enabled and the asset identities match', () => {
    const deployedAssetVersion = 'main-aaaaaaa';
    const fakeResponse = invokeClientVersionCheckRoute({
      clientAssetVersion: deployedAssetVersion,
      deployedAssetVersion,
      isClientVersionEnforcementEnabled: true,
    });

    expect(fakeResponse.sentStatusCodes).toStrictEqual([200]);
  });

  it.each([
    {
      description: 'the main artifact differs',
      clientAssetVersion: 'main-aaaaaaa',
      deployedAssetVersion: 'main-bbbbbbb',
    },
    {
      description: 'the Beta candidate differs within the same logical release',
      clientAssetVersion: '2026-08-03.1-aaaaaaa',
      deployedAssetVersion: '2026-08-03.1-bbbbbbb',
    },
    {
      description: 'the deployment was rolled back to another artifact',
      clientAssetVersion: '2026-08-03.1-bbbbbbb',
      deployedAssetVersion: '2026-08-03.1-aaaaaaa',
    },
    {
      description: 'the client has a legacy timestamp identity',
      clientAssetVersion: '2026.07.20.06.18.03',
      deployedAssetVersion: 'main-bbbbbbb',
    },
  ])('returns HTTP 426 with a reload action when $description', testCase => {
    const fakeResponse = invokeClientVersionCheckRoute({
      ...testCase,
      isClientVersionEnforcementEnabled: true,
    });

    expect(fakeResponse.statusCodes).toStrictEqual([426]);
    expect(fakeResponse.jsonBodies).toStrictEqual([{action: 'reload'}]);
    expect(fakeResponse.sentStatusCodes).toStrictEqual([]);
  });

  it('accepts the asset identity produced by the shared build metadata and client configuration contract', () => {
    const buildMetadata: BuildMetadata = createBuildMetadata({
      version: '2026-08-03.1',
      commit: 'bbbbbbb1234567890',
      builtAt: '2026-08-03T10:00:00.000Z',
    });
    const clientConfiguration = generateClientConfig(
      {
        assetVersion: buildMetadata.assetVersion,
        commit: buildMetadata.commit,
        env: 'production',
        urls: {},
        version: buildMetadata.version,
      },
      {} as Env,
    );

    const fakeResponse = invokeClientVersionCheckRoute({
      clientAssetVersion: clientConfiguration.ASSET_VERSION,
      deployedAssetVersion: buildMetadata.assetVersion,
      isClientVersionEnforcementEnabled: true,
    });

    expect(clientConfiguration.ASSET_VERSION).toBe(buildMetadata.assetVersion);
    expect(fakeResponse.requestHeaderNames).toStrictEqual([clientAssetVersionHeaderName]);
    expect(fakeResponse.sentStatusCodes).toStrictEqual([200]);
  });
});
