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

import {AssetContentSchema, EventTableEntrySchema} from './data.schema';
import {describe, expect, it} from 'vitest';

type AssetContentOptions = {
  readonly otrKey: unknown;
  readonly sha256: unknown;
};

function createAssetContent(options: AssetContentOptions): unknown {
  const {otrKey, sha256} = options;

  return {
    content_length: '4',
    content_type: 'application/octet-stream',
    key: 'asset-key',
    otr_key: otrKey,
    sha256,
  };
}

const malformedNumericByteRecords = [
  {description: 'fractional byte values', numericByteRecord: {'0': 128.5}},
  {description: 'values below the signed-byte range', numericByteRecord: {'0': -129}},
  {description: 'values above the unsigned-byte range', numericByteRecord: {'0': 256}},
  {description: 'missing byte indexes', numericByteRecord: {'1': 1}},
  {description: 'non-canonical byte indexes', numericByteRecord: {'00': 1}},
] as const;

describe('cross-platform backup schemas', () => {
  it('continues accepting event records without arbitrary data', () => {
    const eventRecord = EventTableEntrySchema.parse({
      conversation: 'conversation-id',
      primary_key: 1,
      qualified_conversation: {id: 'conversation-id'},
      time: '2026-10-28T10:00:00.000Z',
      type: 'conversation.member-join',
    });

    expect(eventRecord.data).toBeUndefined();
  });

  it('continues accepting asset content without arbitrary info and meta', () => {
    const assetContent = AssetContentSchema.parse({
      content_length: '0',
      content_type: 'application/octet-stream',
      key: 'asset-key',
      otr_key: {},
      sha256: {},
    });

    expect(assetContent.otr_key).toEqual(new Int8Array());
    expect(assetContent.sha256).toEqual(new Int8Array());
    expect(assetContent).not.toHaveProperty('info');
    expect(assetContent).not.toHaveProperty('meta');
    expect(assetContent).not.toHaveProperty('domain');
    expect(assetContent).not.toHaveProperty('token');
  });

  it('accepts Uint8Array values for both asset encryption fields and preserves their bytes', () => {
    const assetBytes = new Uint8Array([0, 127, 128, 255]);

    const assetContent = AssetContentSchema.parse(createAssetContent({otrKey: assetBytes, sha256: assetBytes}));

    const {otr_key: actualOtrKey, sha256: actualSha256} = assetContent;
    const expectedBytes = Int8Array.from([0, 127, -128, -1]);

    expect(actualOtrKey).toEqual(expectedBytes);
    expect(actualSha256).toEqual(expectedBytes);
  });

  it('preserves unsigned bytes from a numeric-keyed record', () => {
    const assetContent = AssetContentSchema.parse(
      createAssetContent({
        otrKey: {'0': 0, '1': 127, '2': 128, '3': 255},
        sha256: {'0': 0, '1': 127, '2': 128, '3': 255},
      }),
    );

    const {otr_key: actualOtrKey, sha256: actualSha256} = assetContent;
    const expectedBytes = Int8Array.from([0, 127, -128, -1]);

    expect(actualOtrKey).toEqual(expectedBytes);
    expect(actualSha256).toEqual(expectedBytes);
  });

  it('preserves signed values produced by the Int8Array import mapper', () => {
    const assetContent = AssetContentSchema.parse(
      createAssetContent({
        otrKey: {'0': 0, '1': 127, '2': -128, '3': -1},
        sha256: {'0': -1, '1': -128, '2': 127, '3': 0},
      }),
    );

    const {otr_key: actualOtrKey, sha256: actualSha256} = assetContent;
    const expectedOtrKey = Int8Array.from([0, 127, -128, -1]);
    const expectedSha256 = Int8Array.from([-1, -128, 127, 0]);

    expect(actualOtrKey).toEqual(expectedOtrKey);
    expect(actualSha256).toEqual(expectedSha256);
  });

  it('accepts mixed typed-array and numeric-keyed record representations', () => {
    const assetContent = AssetContentSchema.parse(
      createAssetContent({
        otrKey: new Uint8Array([0, 127, 128, 255]),
        sha256: {'0': -1, '1': -128, '2': 127, '3': 0},
      }),
    );

    const {otr_key: actualOtrKey, sha256: actualSha256} = assetContent;
    const expectedOtrKey = Int8Array.from([0, 127, -128, -1]);
    const expectedSha256 = Int8Array.from([-1, -128, 127, 0]);

    expect(actualOtrKey).toEqual(expectedOtrKey);
    expect(actualSha256).toEqual(expectedSha256);
  });

  it('copies only the visible bytes from typed-array views with a non-zero byte offset', () => {
    const backingBytes = new Uint8Array([99, 0, 127, 128, 255, 99]);
    const visibleBytes = backingBytes.subarray(1, 5);

    const assetContent = AssetContentSchema.parse(createAssetContent({otrKey: visibleBytes, sha256: visibleBytes}));

    const {otr_key: actualOtrKey, sha256: actualSha256} = assetContent;
    const expectedBytes = Int8Array.from([0, 127, -128, -1]);

    expect(actualOtrKey).toEqual(expectedBytes);
    expect(actualSha256).toEqual(expectedBytes);
  });

  it.each(malformedNumericByteRecords)('rejects $description', invalidFixture => {
    const {numericByteRecord} = invalidFixture;
    const validationResult = AssetContentSchema.safeParse(
      createAssetContent({otrKey: numericByteRecord, sha256: {'0': 1}}),
    );

    expect(validationResult.success).toBe(false);
  });

  it('rejects arrays and unsupported typed-array views as binary fields', () => {
    const dataView = new DataView(new ArrayBuffer(4));
    const int16Array = new Int16Array([0, 127]);

    const arrayResult = AssetContentSchema.safeParse(createAssetContent({otrKey: [0, 127], sha256: new Uint8Array()}));
    const dataViewResult = AssetContentSchema.safeParse(
      createAssetContent({otrKey: dataView, sha256: new Uint8Array()}),
    );
    const int16Result = AssetContentSchema.safeParse(
      createAssetContent({otrKey: int16Array, sha256: new Uint8Array()}),
    );

    expect(arrayResult.success).toBe(false);
    expect(dataViewResult.success).toBe(false);
    expect(int16Result.success).toBe(false);
  });
});
