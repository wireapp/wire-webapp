/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {Maybe} from 'true-myth';
import {noop} from 'noop-esm';

import {getBestPreviewSource, imageHasExifData, isPreviewableImage, stripImageExifData} from './imageUtil';

const jpegWithExif = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, 0x45, 0x78, 0x69, 0x66])], {
  type: 'image/jpeg',
});

const jpegWithoutExif = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46])], {
  type: 'image/jpeg',
});

const nonJpeg = new Blob([new Uint8Array([0x00, 0x00, 0x00, 0x00])], {type: 'application/octet-stream'});

const originalCreateObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
const originalRevokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
const originalImageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'Image');
const originalCreateElementDescriptor = Object.getOwnPropertyDescriptor(document, 'createElement');

describe('imageUtil', () => {
  let mockCanvas: HTMLCanvasElement;
  let mockContext: CanvasRenderingContext2D;
  let shouldFailImageLoad: boolean;

  function imageForTest(): HTMLImageElement {
    let image: HTMLImageElement;
    image = {
      width: 100,
      height: 100,
      onload: null,
      onerror: null,
      set src(value: string) {
        if (value !== 'mocked-url') {
          return;
        }

        queueMicrotask(() => {
          dispatchImageLoad(image);
        });
      },
    } as unknown as HTMLImageElement;

    return image;
  }

  function dispatchImageLoad(image: HTMLImageElement): void {
    if (shouldFailImageLoad) {
      image.onerror?.call(image, new ErrorEvent('error'));

      return;
    }

    image.onload?.call(image, new Event('load'));
  }

  beforeEach(() => {
    shouldFailImageLoad = false;
    Object.defineProperty(URL, 'createObjectURL', {
      ...(originalCreateObjectURLDescriptor ?? {configurable: true, writable: true}),
      value: vi.fn(() => {
        return 'mocked-url';
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      ...(originalRevokeObjectURLDescriptor ?? {configurable: true, writable: true}),
      value: vi.fn(noop),
    });
    Object.defineProperty(globalThis, 'Image', {
      configurable: true,
      writable: true,
      value: imageForTest,
    });

    mockContext = {
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => {
        return mockContext;
      }),
      toBlob: vi.fn((callback: (blob: Blob | null) => void) => {
        callback(new Blob(['mocked-data'], {type: 'image/png'}));
      }),
    } as unknown as HTMLCanvasElement;

    Object.defineProperty(document, 'createElement', {
      ...(originalCreateElementDescriptor ?? {configurable: true, writable: true}),
      value: vi.fn((tagName: string) => {
        if (tagName === 'canvas') {
          return mockCanvas;
        }

        return null as unknown as HTMLElement;
      }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();

    if (originalCreateObjectURLDescriptor === undefined) {
      Reflect.deleteProperty(URL, 'createObjectURL');
    } else {
      Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURLDescriptor);
    }

    if (originalRevokeObjectURLDescriptor === undefined) {
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    } else {
      Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURLDescriptor);
    }

    if (originalCreateElementDescriptor === undefined) {
      Reflect.deleteProperty(document, 'createElement');
    } else {
      Object.defineProperty(document, 'createElement', originalCreateElementDescriptor);
    }

    if (originalImageDescriptor === undefined) {
      Reflect.deleteProperty(globalThis, 'Image');
    } else {
      Object.defineProperty(globalThis, 'Image', originalImageDescriptor);
    }
  });

  describe('imageHasExifData', () => {
    it('returns true for JPEG with EXIF data', async () => {
      const result = await imageHasExifData(jpegWithExif);
      expect(result).toBe(true);
    });

    it('returns false for JPEG without EXIF data', async () => {
      const result = await imageHasExifData(jpegWithoutExif);
      expect(result).toBe(false);
    });

    it('returns false for non-JPEG files', async () => {
      const result = await imageHasExifData(nonJpeg);
      expect(result).toBe(false);
    });
  });

  describe('stripImageExifData', () => {
    it('successfully strips EXIF data and returns a new Blob', async () => {
      const hasExifBefore = await imageHasExifData(jpegWithExif);
      expect(hasExifBefore).toBe(true);

      const result = await stripImageExifData(jpegWithExif);

      const hasExifAfter = await imageHasExifData(result);
      expect(hasExifAfter).toBe(false);
    });

    it('throws an error if the image fails to load', async () => {
      shouldFailImageLoad = true;

      const inputBlob = new Blob(['dummy-image'], {type: 'image/png'});

      await expect(stripImageExifData(inputBlob)).rejects.toThrow('Failed to load image');
    });
  });

  describe('isPreviewableImage', () => {
    it('returns true for supported image mime types', () => {
      expect(isPreviewableImage({mimeType: 'image/jpeg'})).toBe(true);
      expect(isPreviewableImage({mimeType: 'image/png'})).toBe(true);
      expect(isPreviewableImage({mimeType: 'image/webp'})).toBe(true);
    });

    it('returns true for supported file extensions', () => {
      expect(isPreviewableImage({extension: 'jpg'})).toBe(true);
      expect(isPreviewableImage({extension: 'PNG'})).toBe(true);
      expect(isPreviewableImage({fileName: 'photo.gif'})).toBe(true);
    });

    it('returns false for unsupported image formats', () => {
      expect(isPreviewableImage({mimeType: 'image/heic'})).toBe(false);
      expect(isPreviewableImage({extension: 'heic'})).toBe(false);
      expect(isPreviewableImage({fileName: 'photo.heic'})).toBe(false);
    });

    it('returns false when no mime type or extension is provided', () => {
      expect(isPreviewableImage({})).toBe(false);
    });
  });

  describe('getBestPreviewSource', () => {
    it('returns the original fileUrl for browser-previewable formats (JPEG, PNG, WebP, GIF)', () => {
      expect(
        getBestPreviewSource({
          fileExtension: 'jpg',
          fileUrl: Maybe.of('original.jpg'),
          filePreviewUrl: Maybe.of('preview.jpg'),
        }),
      ).toStrictEqual(Maybe.just('original.jpg'));
      expect(
        getBestPreviewSource({
          fileExtension: 'png',
          fileUrl: Maybe.of('original.png'),
          filePreviewUrl: Maybe.of('preview.jpg'),
        }),
      ).toStrictEqual(Maybe.just('original.png'));
      expect(
        getBestPreviewSource({
          fileExtension: 'webp',
          fileUrl: Maybe.of('original.webp'),
          filePreviewUrl: Maybe.of('preview.jpg'),
        }),
      ).toStrictEqual(Maybe.just('original.webp'));
      expect(
        getBestPreviewSource({
          fileExtension: 'gif',
          fileUrl: Maybe.of('original.gif'),
          filePreviewUrl: Maybe.of('preview.jpg'),
        }),
      ).toStrictEqual(Maybe.just('original.gif'));
    });

    it('returns the server-generated preview for HEIC files (not natively decodable by browsers)', () => {
      expect(
        getBestPreviewSource({
          fileExtension: 'heic',
          fileUrl: Maybe.of('original.heic'),
          filePreviewUrl: Maybe.of('preview.jpg'),
        }),
      ).toStrictEqual(Maybe.just('preview.jpg'));
    });

    it('falls back to filePreviewUrl when fileUrl is absent for a previewable format', () => {
      expect(
        getBestPreviewSource({fileExtension: 'jpg', fileUrl: Maybe.nothing(), filePreviewUrl: Maybe.of('preview.jpg')}),
      ).toStrictEqual(Maybe.just('preview.jpg'));
    });

    it('returns Nothing when both fileUrl and filePreviewUrl are absent', () => {
      expect(
        getBestPreviewSource({fileExtension: 'jpg', fileUrl: Maybe.nothing(), filePreviewUrl: Maybe.nothing()}),
      ).toStrictEqual(Maybe.nothing());
    });

    it('can be safely unwrapped to undefined for UI src props when no source exists', () => {
      const source = getBestPreviewSource({
        fileExtension: 'jpg',
        fileUrl: Maybe.nothing(),
        filePreviewUrl: Maybe.nothing(),
      }).unwrapOr(undefined);

      expect(source).toBeUndefined();
    });

    it('can be safely unwrapped to a string for UI src props when a source exists', () => {
      const source = getBestPreviewSource({
        fileExtension: 'jpg',
        fileUrl: Maybe.of('original.jpg'),
        filePreviewUrl: Maybe.nothing(),
      }).unwrapOr(undefined);

      expect(source).toBe('original.jpg');
    });
  });
});
