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

import {parseSerializedCallingMessage} from './callingMessage.schema';
import {CALL_MESSAGE_TYPE} from './enum/callMessageType';
import {describe, expect, it} from 'vitest';

const MAX_MESSAGE_BYTES = 1_048_576;

const serializeOtherVersion = (padding: string): string => {
  return JSON.stringify({type: CALL_MESSAGE_TYPE.CONF_START, version: '4.0', padding});
};

const nestedEnvelope = (depth: number): unknown => {
  let value: unknown = 'leaf';
  for (let index = 0; index < depth; index++) {
    value = {child: value};
  }
  return value;
};

describe('parseSerializedCallingMessage', () => {
  it('preserves fields from an unfamiliar version with a different payload shape', () => {
    const content = {type: CALL_MESSAGE_TYPE.SETUP, version: '4.0', negotiation: {formats: ['example']}};
    const parsed = parseSerializedCallingMessage(JSON.stringify(content));

    nodeAssert(parsed.isOk);
    expect(parsed.value).toEqual(content);
  });

  it.each([
    ['string', 'a'.repeat(65_536), 'a'.repeat(65_537)],
    ['UTF-8 string', '€'.repeat(21_845) + 'a', '€'.repeat(21_846)],
    ['array', Array(256).fill(0), Array(257).fill(0)],
    [
      'object',
      Object.fromEntries(
        Array.from({length: 256}, (_, index) => {
          return [index, true];
        }),
      ),
      Object.fromEntries(
        Array.from({length: 257}, (_, index) => {
          return [index, true];
        }),
      ),
    ],
    ['property key', {['a'.repeat(128)]: true}, {['a'.repeat(129)]: true}],
    ['nesting', nestedEnvelope(15), nestedEnvelope(16)],
  ])('bounds unfamiliar-version %s values', (_name, accepted, rejected) => {
    const valid = parseSerializedCallingMessage(
      JSON.stringify({type: CALL_MESSAGE_TYPE.CONF_START, version: '4.0', future: accepted}),
    );
    nodeAssert(valid.isOk);
    const invalid = parseSerializedCallingMessage(
      JSON.stringify({type: CALL_MESSAGE_TYPE.CONF_START, version: '4.0', future: rejected}),
    );
    nodeAssert(invalid.isErr);
    expect(invalid.error.reason).toBe('invalid_message');
  });

  it('rejects extreme nesting without overflowing the validation stack', () => {
    const serialized =
      '{"type":"CONFSTART","version":"4.0","future":' + '['.repeat(10_000) + '0' + ']'.repeat(10_000) + '}';
    const parsed = parseSerializedCallingMessage(serialized);

    nodeAssert(parsed.isErr);
    expect(parsed.error.reason).toBe('invalid_message');
  });

  it('rejects unknown fields for the supported version', () => {
    const parsed = parseSerializedCallingMessage(
      JSON.stringify({type: CALL_MESSAGE_TYPE.CANCEL, version: '3.0', resp: false, sessid: 'session', future: true}),
    );

    nodeAssert(parsed.isErr);
    expect(parsed.error).toMatchObject({reason: 'invalid_message', type: CALL_MESSAGE_TYPE.CANCEL, version: '3.0'});
    expect(parsed.error.issueCodes).toContain('unrecognized_keys');
  });

  it('keeps the message-type allowlist for unfamiliar versions', () => {
    const parsed = parseSerializedCallingMessage(JSON.stringify({type: 'UNKNOWN', version: '4.0'}));

    nodeAssert(parsed.isErr);
    expect(parsed.error.reason).toBe('invalid_message');
  });

  it.each(['3.0', '4.0'])('fully validates moderator payloads at version %s', version => {
    const parsed = parseSerializedCallingMessage(JSON.stringify({type: CALL_MESSAGE_TYPE.REMOTE_MUTE, version}));

    nodeAssert(parsed.isErr);
    expect(parsed.error.reason).toBe('invalid_message');
  });

  it('accepts a remote-mute target with a 200-character domain', () => {
    const domain = ['a'.repeat(50), 'b'.repeat(49), 'c'.repeat(49), 'd'.repeat(49)].join('.');
    const content = {type: CALL_MESSAGE_TYPE.REMOTE_MUTE, data: {targets: {[domain]: {user: ['client']}}}};
    const parsed = parseSerializedCallingMessage(JSON.stringify(content));

    nodeAssert(parsed.isOk);
    expect(parsed.value).toEqual(content);
  });

  it('rejects moderator domain keys beyond the domain limit', () => {
    const parsed = parseSerializedCallingMessage(
      JSON.stringify({type: CALL_MESSAGE_TYPE.REMOTE_MUTE, data: {targets: {['a'.repeat(254)]: {user: ['client']}}}}),
    );

    nodeAssert(parsed.isErr);
    expect(parsed.error.issueCodes).toContain('too_big');
  });

  it('retains native AVS identifier limits', () => {
    const parsed = parseSerializedCallingMessage(
      JSON.stringify({
        type: CALL_MESSAGE_TYPE.CANCEL,
        version: '3.0',
        resp: false,
        sessid: 'session',
        src_userid: 'a'.repeat(128),
      }),
    );

    nodeAssert(parsed.isErr);
    expect(parsed.error.issueCodes).toContain('too_big');
  });

  it('accepts an envelope at the serialized size limit', () => {
    const fields = Object.fromEntries(
      Array.from({length: 16}, (_, index) => {
        return [`field${index}`, 'a'.repeat(65_000)];
      }),
    );
    const envelope = {type: CALL_MESSAGE_TYPE.CONF_START, version: '4.0', ...fields, padding: ''};
    envelope.padding = 'a'.repeat(MAX_MESSAGE_BYTES - JSON.stringify(envelope).length);
    const serialized = JSON.stringify(envelope);
    const parsed = parseSerializedCallingMessage(serialized);

    nodeAssert(parsed.isOk);
    expect(new TextEncoder().encode(serialized).byteLength).toBe(MAX_MESSAGE_BYTES);
  });

  it('rejects an envelope one byte over the serialized size limit', () => {
    const serialized = serializeOtherVersion('a'.repeat(MAX_MESSAGE_BYTES - serializeOtherVersion('').length + 1));
    const parsed = parseSerializedCallingMessage(serialized);

    nodeAssert(parsed.isErr);
    expect(parsed.error.reason).toBe('oversized_message');
  });

  it('counts UTF-8 bytes rather than characters for the size limit', () => {
    const serialized = serializeOtherVersion('€'.repeat(400_000));
    expect(serialized.length).toBeLessThan(MAX_MESSAGE_BYTES);
    const parsed = parseSerializedCallingMessage(serialized);

    nodeAssert(parsed.isErr);
    expect(parsed.error.reason).toBe('oversized_message');
  });

  it('rejects malformed JSON with a diagnostic reason', () => {
    const parsed = parseSerializedCallingMessage('{');

    nodeAssert(parsed.isErr);
    expect(parsed.error.reason).toBe('invalid_json');
  });

  it('omits untrusted values and record keys from diagnostics', () => {
    const parsed = parseSerializedCallingMessage(
      JSON.stringify({
        type: CALL_MESSAGE_TYPE.REMOTE_MUTE,
        version: 'private-version',
        data: {targets: {'private.example': {'private-user': ['private-client'.repeat(20)]}}},
      }),
    );

    nodeAssert(parsed.isErr);
    expect(parsed.error).toMatchObject({type: CALL_MESSAGE_TYPE.REMOTE_MUTE, version: 'unknown'});
    expect(parsed.error.issueCodes).toContain('too_big');
    expect(JSON.stringify(parsed.error)).not.toContain('private');
  });
});
