/** @vitest-environment jsdom */

import 'core-js/full/reflect';
import '../../../util/test/mock/wireEnvMock';

import {translateForTest} from '../../../util/test/translateForTest';

import {getSharedDrivePermissionHint} from './utils';
import {describe, expect, it} from 'vitest';

describe('getSharedDrivePermissionHint', () => {
  it('returns the translated hint', () => {
    expect(getSharedDrivePermissionHint(translateForTest)).toBe('modalCreateConversationAdminHint');
  });
});
