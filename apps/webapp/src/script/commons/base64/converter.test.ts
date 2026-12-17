/** @vitest-environment node */
// The plain Buffer case is registered only when Window is undefined.

/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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
  helloDecodedArray,
  helloDecodedString,
  helloEncodedArray,
  helloEncodedString,
  numberDecoded,
  numberString,
} from './test/testValues';

import {Converter} from './converter';
import {describe, expect, it} from 'vitest';

describe('arrayBufferViewToStringUTF8', () => {
  it('handles UTF-8 conversions', () => {
    const cyrillicCapitalLetterDje = '\u0402';
    const encoded = Converter.stringToArrayBufferViewUTF8(cyrillicCapitalLetterDje);
    const decoded = Converter.arrayBufferViewToStringUTF8(encoded);

    expect(encoded.constructor.name).toBe('Uint8Array');
    expect(encoded.length).toBe(2);

    expect(decoded.constructor.name).toBe('String');
    expect(decoded).toBe(cyrillicCapitalLetterDje);
  });

  it('converts an array buffer view into an unicode string', () => {
    const view = new Uint8Array(helloDecodedArray);
    const utf8 = Converter.arrayBufferViewToStringUTF8(view);
    expect(utf8.constructor.name).toBe('String');
    expect(utf8).toBe('Hello');
  });
});

describe('jsonToArrayBufferView', () => {
  it('maps a JSON object to an array buffer', () => {
    const json = {
      '0': 163,
      '1': 0,
      '2': 1,
      '3': 1,
      '4': 25,
      '5': 255,
      '6': 255,
      '7': 2,
      '8': 162,
      '9': 0,
      '10': 161,
      '11': 0,
      '12': 88,
      '13': 64,
      '14': 196,
      '15': 95,
      '16': 69,
      '17': 14,
      '18': 12,
      '19': 131,
      '20': 100,
      '21': 96,
      '22': 49,
      '23': 219,
      '24': 187,
      '25': 190,
      '26': 173,
      '27': 191,
      '28': 94,
      '29': 227,
      '30': 97,
      '31': 5,
      '32': 253,
      '33': 72,
      '34': 27,
      '35': 111,
      '36': 114,
      '37': 86,
      '38': 4,
      '39': 67,
      '40': 190,
      '41': 250,
      '42': 229,
      '43': 205,
      '44': 186,
      '45': 93,
      '46': 223,
      '47': 96,
      '48': 247,
      '49': 64,
      '50': 65,
      '51': 101,
      '52': 58,
      '53': 43,
      '54': 111,
      '55': 234,
      '56': 7,
      '57': 182,
      '58': 10,
      '59': 143,
      '60': 80,
      '61': 157,
      '62': 143,
      '63': 12,
      '64': 165,
      '65': 155,
      '66': 253,
      '67': 117,
      '68': 220,
      '69': 65,
      '70': 176,
      '71': 226,
      '72': 80,
      '73': 71,
      '74': 167,
      '75': 69,
      '76': 101,
      '77': 37,
      '78': 1,
      '79': 161,
      '80': 0,
      '81': 88,
      '82': 32,
      '83': 223,
      '84': 96,
      '85': 247,
      '86': 64,
      '87': 65,
      '88': 101,
      '89': 58,
      '90': 43,
      '91': 111,
      '92': 234,
      '93': 7,
      '94': 182,
      '95': 10,
      '96': 143,
      '97': 80,
      '98': 157,
      '99': 143,
      '100': 12,
      '101': 165,
      '102': 155,
      '103': 253,
      '104': 117,
      '105': 220,
      '106': 65,
      '107': 176,
      '108': 226,
      '109': 80,
      '110': 71,
      '111': 167,
      '112': 69,
      '113': 101,
      '114': 37,
    };
    const arrayBufferView = Converter.jsonToArrayBufferView(json);
    const expectedLength = Object.keys(json).length;
    expect(arrayBufferView.length).toBe(expectedLength);
    expect(arrayBufferView[0]).toBe(163);
    expect(arrayBufferView[expectedLength - 1]).toBe(37);
  });

  it('maps numeric keys from an object without a prototype to an array buffer', () => {
    const json: Record<string, number> = {0: 163, 1: 37};
    Object.setPrototypeOf(json, null);

    const actualArrayBufferView = Converter.jsonToArrayBufferView(json);
    const expectedArrayBufferView = new Uint8Array([163, 37]);

    expect(actualArrayBufferView).toEqual(expectedArrayBufferView);
  });
});

describe('numberArrayToArrayBufferView', () => {
  it('converts an array of numbers into an array buffer view', () => {
    const arrayBufferView = Converter.numberArrayToArrayBufferView(helloDecodedArray);
    expect(arrayBufferView).toEqual(new Uint8Array(helloDecodedArray));
  });

  if (typeof Window === 'undefined') {
    it('works with plain Buffers', () => {
      const decoded = Buffer.from(helloEncodedString, 'base64');
      const arrayBufferView = Converter.numberArrayToArrayBufferView(decoded);
      expect(arrayBufferView).toEqual(new Uint8Array(helloDecodedArray));
    });
  }
});

describe('stringToArrayBufferViewUTF16', () => {
  it('handles UTF-16 conversions', () => {
    const cyrillicCapitalLetterDje = '\u0402';
    const encoded = Converter.stringToArrayBufferViewUTF16(cyrillicCapitalLetterDje);
    expect(encoded.constructor.name).toBe('Uint16Array');
    expect(encoded.length).toBe(1);
  });

  it('converts a string into an array buffer view', () => {
    const data = helloEncodedString;
    const view = Converter.stringToArrayBufferViewUTF16(data);
    const expectedView = new Uint16Array(helloEncodedArray);
    expect(view.constructor.name).toBe('Uint16Array');
    expect(view).toEqual(expectedView);
  });
});

describe('toArrayBufferView', () => {
  it('handles arrays', () => {
    const data = new Uint8Array(helloDecodedArray);
    const view = Converter.toArrayBufferView(helloDecodedArray);
    expect(view.constructor.name).toBe('Uint8Array');
    expect(view).toEqual(data);
  });

  it('handles array buffer views', () => {
    const data = new Uint8Array(helloDecodedArray);
    const view = Converter.toArrayBufferView(data);
    expect(view.constructor.name).toBe('Uint8Array');
    expect(view).toBe(data);
  });

  it('handles strings', () => {
    const data = 'Thomas M\u00FCller';
    const view = Converter.toArrayBufferView(data);
    expect(view.constructor.name).toBe('Uint8Array');
  });

  it('handles numbers', () => {
    const data = numberDecoded;
    const view = Converter.toArrayBufferView(data);
    expect(view.constructor.name).toBe('Uint8Array');
  });

  it('throws an error on unexpected inputs', () => {
    const test = (): void => {
      Converter.toArrayBufferView(new Error() as any);
    };

    expect(test).toThrow();
  });
});

describe('toString', () => {
  it('handles arrays', () => {
    const data = helloDecodedArray;
    const text = Converter.toString(data);
    expect(text.constructor.name).toBe('String');
    expect(text).toBe(helloDecodedString);
  });

  it('handles array buffer views', () => {
    const data = new Uint8Array(helloDecodedArray);
    const text = Converter.toString(data);
    expect(text.constructor.name).toBe('String');
    expect(text).toBe(helloDecodedString);
  });

  it('handles numbers', () => {
    const text = Converter.toString(numberDecoded);
    expect(text.constructor.name).toBe('String');
    expect(text).toBe(numberString);
  });

  it('handles strings', () => {
    const text = Converter.toString(helloDecodedString);
    expect(text.constructor.name).toBe('String');
    expect(text).toBe(helloDecodedString);
  });

  it('throws an error on unexpected inputs', () => {
    const test = (): void => {
      Converter.toArrayBufferView(new Error() as any);
    };

    expect(test).toThrow();
  });
});

describe('stringToArrayBufferViewUTF8', () => {
  it('handles UTF-8 conversions', () => {
    const cyrillicCapitalLetterDje = '\u0402';
    const encoded = Converter.stringToArrayBufferViewUTF8(cyrillicCapitalLetterDje);
    expect(encoded.length).toBe(2);
  });

  it('converts between a string and an array buffer view', () => {
    const encoded = Converter.stringToArrayBufferViewUTF8(helloDecodedString);
    const decoded = Converter.arrayBufferViewToStringUTF8(encoded);

    expect(encoded.constructor.name).toBe('Uint8Array');
    expect(encoded).toEqual(new Uint8Array(helloDecodedArray));
    expect(decoded).toBe(helloDecodedString);
  });
});

describe('hexStringToArrayBufferView', () => {
  it('should correctly convert a valid hex string', () => {
    const hexString = '41d2b365f4a94ba1bddf5afb8aca6786';
    const byteArray = Converter.hexStringToArrayBufferView(hexString);
    expect(byteArray).toEqual(
      new Uint8Array([65, 210, 179, 101, 244, 169, 75, 161, 189, 223, 90, 251, 138, 202, 103, 134]),
    );
  });

  it('should throw an error for invalid hex strings (odd length)', () => {
    const invalidHexString = '41d2b36'; // odd length
    expect(() => {
      return Converter.hexStringToArrayBufferView(invalidHexString);
    }).toThrow('Invalid hexadecimal string');
  });

  it('should throw an error for non-hex characters', () => {
    const invalidHexString = '41d2b36zzz'; // contains non-hex characters (z)
    expect(() => {
      return Converter.hexStringToArrayBufferView(invalidHexString);
    }).toThrow();
  });

  it('should handle an empty string', () => {
    const emptyString = '';
    const byteArray = Converter.hexStringToArrayBufferView(emptyString);
    expect(byteArray).toEqual(new Uint8Array([]));
  });
});
