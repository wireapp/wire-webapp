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

/** @vitest-environment jsdom */

import '../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import type {pdfjs} from 'react-pdf';
import {noop} from 'noop-esm';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {registerCallCanvasContextForTest} from '../../util/test/mock/callCanvas.mock';

import {createPdfPreview} from './pdfPreview';

type GetDocument = typeof pdfjs.getDocument;
type LoadPdf = () => Promise<Pick<typeof pdfjs, 'getDocument'>>;

describe('createPdfPreview', () => {
  const getDocument: Mock<GetDocument> = vi.fn<GetDocument>();
  const loadPdf: Mock<LoadPdf> = vi.fn<LoadPdf>(() => {
    return Promise.resolve({getDocument});
  });
  const render = vi.fn();
  const destroy = vi.fn().mockResolvedValue(undefined);
  const getPage = vi.fn();

  registerCallCanvasContextForTest({afterEach, beforeEach});

  beforeEach(() => {
    getDocument.mockReset();
    loadPdf.mockClear();
    render.mockReset();
    destroy.mockClear();
    getPage.mockReset();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => {
      callback(new Blob(['png'], {type: 'image/png'}));
    });
    getPage.mockResolvedValue({
      getViewport: ({scale}: {scale: number}) => {
        return {width: 1200 * scale, height: 1800 * scale};
      },
      render,
    });
    render.mockReturnValue({promise: Promise.resolve(), cancel: vi.fn()});
    getDocument.mockReturnValue({
      promise: Promise.resolve({getPage}),
      destroy,
    } as unknown as ReturnType<typeof pdfjs.getDocument>);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders only the first page into a bounded PNG and releases the PDF', async () => {
    const file = new Blob(['%PDF-1.7'], {type: 'application/pdf'});

    const preview = await createPdfPreview(file, new AbortController().signal, loadPdf);

    expect(getPage).toHaveBeenCalledWith(1);
    expect(preview?.blob.type).toBe('image/png');
    expect(preview?.width).toBeLessThanOrEqual(640);
    expect(preview?.height).toBeLessThanOrEqual(640);
    expect(preview?.blob.size).toBeGreaterThan(0);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it.each(['application/octet-stream', ''])('renders a PDF with MIME type %p using its signature', async type => {
    const file = new Blob(['prefix\n%PDF-1.7\ncontents'], {type});

    const preview = await createPdfPreview(file, new AbortController().signal, loadPdf);

    expect(preview?.blob.type).toBe('image/png');
    expect(getDocument).toHaveBeenCalledWith({
      data: new Uint8Array(Buffer.from('prefix\n%PDF-1.7\ncontents')),
      isEvalSupported: false,
    });
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it.each([
    new Blob(['not a PDF'], {type: 'application/octet-stream'}),
    new Blob(['not a PDF']),
    new File(['not a PDF'], 'misleading.pdf'),
    new Blob(['x'.repeat(1024), '%PDF-1.7'], {type: 'application/octet-stream'}),
    new Blob(['%PDF-1.7'], {type: 'text/plain'}),
  ])('skips unsupported content without loading PDF.js', async file => {
    await expect(createPdfPreview(file, new AbortController().signal, loadPdf)).resolves.toBeUndefined();

    expect(loadPdf).not.toHaveBeenCalled();
  });

  it('sends no preview when reading the candidate signature fails', async () => {
    const read = vi.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function (this: FileReader) {
      this.dispatchEvent(new ProgressEvent('error'));
    });

    try {
      await expect(
        createPdfPreview(new Blob(['%PDF-1.7']), new AbortController().signal, loadPdf),
      ).resolves.toBeUndefined();

      expect(loadPdf).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

  it('cancels while reading the signature without loading PDF.js', async () => {
    const controller = new AbortController();
    let activeReader: FileReader | undefined;
    const read = vi.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function (this: FileReader) {
      activeReader = this;
      controller.abort();
    });

    try {
      await expect(createPdfPreview(new Blob(['%PDF-1.7']), controller.signal, loadPdf)).resolves.toBeUndefined();

      expect(loadPdf).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
      if (activeReader !== undefined) {
        Object.defineProperty(activeReader, 'result', {
          configurable: true,
          value: new TextEncoder().encode('%PDF-1.7').buffer,
        });
        activeReader.dispatchEvent(new ProgressEvent('load'));
      }
    }
  });

  it.each([
    new Blob(['text'], {type: 'text/plain'}),
    new Blob([new Uint8Array(20 * 1024 * 1024 + 1)], {type: 'application/pdf'}),
    new Blob([new Uint8Array(20 * 1024 * 1024 + 1)], {type: 'application/octet-stream'}),
  ])('skips unsupported or oversized files without starting PDF.js', async file => {
    await expect(createPdfPreview(file, new AbortController().signal, loadPdf)).resolves.toBeUndefined();
    expect(getDocument).not.toHaveBeenCalled();
  });

  it.each(['application/pdf', 'application/octet-stream', ''])(
    'releases password-protected or malformed documents with MIME type %p without a preview',
    async type => {
      getDocument.mockImplementation(() => {
        return {
          promise: Promise.reject(new Error('Password required')),
          destroy,
        } as unknown as ReturnType<typeof pdfjs.getDocument>;
      });

      await expect(
        createPdfPreview(new Blob(['%PDF-invalid'], {type}), new AbortController().signal, loadPdf),
      ).resolves.toBeUndefined();
      expect(destroy).toHaveBeenCalledTimes(1);
    },
  );

  it('stops slow rendering after the preview time budget', async () => {
    const timer = vi.spyOn(window, 'setTimeout');
    let rejectRendering: (error: Error) => void = noop;
    const rendering = new Promise<never>((_resolve, reject) => {
      rejectRendering = reject;
    });
    const cancel = vi.fn(() => {
      rejectRendering(new Error('PDF.js rendering canceled'));
    });
    let markStarted: () => void = noop;
    const started = new Promise<void>(resolve => {
      markStarted = resolve;
    });
    render.mockImplementation(() => {
      markStarted();
      return {promise: rendering, cancel};
    });
    const result = createPdfPreview(
      new Blob(['%PDF'], {type: 'application/pdf'}),
      new AbortController().signal,
      loadPdf,
    );
    await started;
    const [expire] = requireValueForTest(
      timer.mock.calls.find(([, delay]) => {
        return delay === 5000;
      }),
    );

    (expire as () => void)();

    await expect(result).resolves.toBeUndefined();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('does not start rendering when canceled', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      createPdfPreview(new Blob(['%PDF'], {type: 'application/pdf'}), controller.signal, loadPdf),
    ).resolves.toBeUndefined();
    expect(getDocument).not.toHaveBeenCalled();
  });

  it('cancels pending rendering and releases the document when aborted', async () => {
    const controller = new AbortController();
    const cancel = vi.fn();
    render.mockImplementation(() => {
      controller.abort();
      return {promise: Promise.resolve(), cancel};
    });

    await expect(
      createPdfPreview(new Blob(['%PDF'], {type: 'application/pdf'}), controller.signal, loadPdf),
    ).resolves.toBeUndefined();
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
