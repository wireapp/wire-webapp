import {once} from 'node:events';

import express from 'express';
import {StatusCodes} from 'http-status-codes';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

import {createCellsDownloadFallbackRoute} from './cellsDownloadFallbackRoute.ts';

const downloadPath = '/worker/cells-download/download/ceb2dccf-7b00-4634-8a61-ea6ee984ac05';

describe('Cells download fallback', () => {
  const app = express();
  app.use((_request, response, next) => {
    response.set('Expires', new Date().toUTCString());
    next();
  });
  app.use(createCellsDownloadFallbackRoute());

  let server: ReturnType<typeof app.listen>;
  let origin: string;

  beforeAll(async () => {
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected an HTTP test server');
    }
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });

  it('answers a download request without a document, redirect, or cache entry', async () => {
    const response = await fetch(`${origin}${downloadPath}`, {redirect: 'manual'});

    expect(response.status).toBe(StatusCodes.NO_CONTENT);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('expires')).toBeNull();
    expect(response.headers.get('x-wire-cells-download')).toBe('1');
    expect(response.headers.get('location')).toBeNull();
    expect(await response.text()).toBe('');
  });

  it.each([
    [downloadPath, 'POST'],
    ['/worker/cells-download/worker.js', 'GET'],
    [`${downloadPath}/another-segment`, 'GET'],
    ['/worker/cells-download/download/', 'GET'],
  ])('leaves %s (%s) to other routes', async (path, method) => {
    const response = await fetch(`${origin}${path}`, {method});

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});
