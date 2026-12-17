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

/** @vitest-environment jsdom */

import './test/mock/wireEnvMock';

import {describe, expect, it, vi} from 'vitest';
import {User} from '../repositories/entity/user/user';
import {assertNotNullOrUndefined} from '@sindresorhus/is';
import {Declension} from './localizerUtil/localizerUtil.types';
import {translate} from './localizerUtil/translate';
import {getSelfName, getUserName} from './localizerUtil/userName';

import {escapeRegex, safeWindowOpen} from './sanitizationUtil';
import {translateForTest} from './test/translateForTest';

describe('sanitizationUtil', () => {
  describe('escapeRegex', () => {
    it('will return escaped regex strings', () => {
      const escapedRegex = escapeRegex(':)');

      expect(escapedRegex).toEqual(':\\)');
    });
  });

  describe('getUserName', () => {
    it('will return the name of the given user', () => {
      const userEntity = new User('', '', translateForTest);
      userEntity.name(`<script>alert('Unsanitzed');</script>`);
      const escapedFirstName = getUserName(userEntity, translate);

      expect(escapedFirstName).toEqual('&lt;script&gt;alert(&#x27;Unsanitzed&#x27;);&lt;/script&gt;');
      const unescapedFirstName = getUserName(userEntity, translate, undefined, true);

      expect(unescapedFirstName).toEqual(`<script>alert('Unsanitzed');</script>`);
      userEntity.isMe = true;
      const escapedSelfName = getUserName(userEntity, translate);

      expect(escapedSelfName).toEqual(translate('conversationYouNominative'));
    });
  });

  describe('getSelfName', () => {
    it('will return the self name in the given declension', () => {
      const escapedNominativeName = getSelfName(translate, Declension.NOMINATIVE);

      expect(escapedNominativeName).toEqual(translate('conversationYouNominative'));

      const unescapedNominativeName = getSelfName(translate, Declension.NOMINATIVE, true);

      expect(unescapedNominativeName).toEqual(translate('conversationYouNominative'));

      const escapedDativeName = getSelfName(translate, Declension.DATIVE);

      expect(escapedDativeName).toEqual(translate('conversationYouDative'));

      const translateUnsafeSelfName = (): string => {
        return '<script>you</script>';
      };
      const escapedAccusativeName = getSelfName(translateUnsafeSelfName, Declension.DATIVE, false);

      expect(escapedAccusativeName).toEqual('&lt;script&gt;you&lt;/script&gt;');

      const unescapedAccusativeName = getSelfName(translateUnsafeSelfName, Declension.DATIVE, true);

      expect(unescapedAccusativeName).toEqual('<script>you</script>');
    });
  });

  describe('safeWindowOpen', () => {
    it('does not contain a reference to the opening tab', () => {
      const mockedWindow = {
        focus: vi.fn(),
        opener: 'remove me',
      };
      vi.spyOn(window, 'open').mockImplementation(() => {
        return mockedWindow as any;
      });
      const newWindow = safeWindowOpen('https://wire.com/');
      assertNotNullOrUndefined(newWindow);

      expect(newWindow.opener).toBeNull();
      expect(newWindow.focus).toHaveBeenCalled();
    });
  });
});
