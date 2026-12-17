/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {matchQualifiedIds} from './qualifiedId';
import {describe, expect, it} from 'vitest';

describe('QualifiedId util', () => {
  describe('matchQualifiedIds', () => {
    it.each([
      {
        caseName: 'matches equal IDs with extra fields',
        entity1: {domain: '', id: '1', stuff: 'extra'},
        entity2: {domain: '', id: '1', property: 1},
      },
      {
        caseName: 'matches an unqualified entity',
        entity1: {id: '1', stuff: 'extra'},
        entity2: {domain: 'wire.com', id: '1', property: 1},
      },
      {
        caseName: 'matches an undefined domain',
        entity1: {domain: undefined, id: '1', stuff: 'extra'},
        entity2: {domain: 'wire.com', id: '1', property: 1},
      },
      {
        caseName: 'matches equal IDs in the same domain',
        entity1: {domain: 'wire.com', id: '1', other: 12},
        entity2: {domain: 'wire.com', id: '1'},
      },
      {
        caseName: 'matches equal IDs with default property',
        entity1: {domain: 'bella.wire.link', id: '1', prop: ''},
        entity2: {default: '', domain: 'bella.wire.link', id: '1'},
      },
    ])('$caseName', qualifiedIdCase => {
      expect(matchQualifiedIds(qualifiedIdCase.entity1, qualifiedIdCase.entity2)).toBe(true);
    });

    it.each([
      {
        caseName: 'matches when the first domain is empty',
        entity1: {domain: '', id: '1', stuff: 'extra'},
        entity2: {domain: 'wire.com', id: '1', property: 1},
      },
      {
        caseName: 'matches when the second domain is empty',
        entity1: {domain: 'wire.com', id: '1', other: 12},
        entity2: {domain: '', id: '1'},
      },
      {
        caseName: 'matches when one domain is null',
        entity1: {domain: null, id: '1', other: 12},
        entity2: {domain: 'wire.com', id: '1'},
      },
    ])('$caseName', qualifiedIdCase => {
      expect(matchQualifiedIds(qualifiedIdCase.entity1, qualifiedIdCase.entity2)).toBe(true);
    });

    it.each([
      {
        caseName: 'rejects different IDs in the same domain',
        entity1: {domain: 'wire.com', id: '1'},
        entity2: {domain: 'wire.com', id: '2'},
      },
      {
        caseName: 'rejects equal IDs in different domains',
        entity1: {domain: 'bella.wire.link', id: '1'},
        entity2: {domain: 'wire.com', id: '1'},
      },
      {
        caseName: 'rejects different IDs when unqualified',
        entity1: {id: '1'},
        entity2: {domain: 'wire.com', id: '2'},
      },
      {
        caseName: 'rejects mismatched IDs with no domain',
        entity1: {domain: undefined, id: '1'},
        entity2: {domain: 'wire.com', id: '2'},
      },
    ])('$caseName', qualifiedIdCase => {
      expect(matchQualifiedIds(qualifiedIdCase.entity1, qualifiedIdCase.entity2)).toBe(false);
    });

    it.each([
      {
        caseName: 'rejects an undefined second entity',
        entity1: {domain: 'wire.com', id: '1'},
        entity2: undefined,
      },
      {
        caseName: 'rejects an undefined first entity',
        entity1: undefined,
        entity2: {domain: 'wire.com', id: '1'},
      },
    ])('$caseName', qualifiedIdCase => {
      expect(matchQualifiedIds(qualifiedIdCase.entity1, qualifiedIdCase.entity2)).toBe(false);
    });
  });
});
