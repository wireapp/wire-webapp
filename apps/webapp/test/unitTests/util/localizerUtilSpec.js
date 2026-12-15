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

import {getSelfName, joinNames} from '../../../src/script/util/localizerUtil/userName';
import {translate, setStrings} from '../../../src/script/util/localizerUtil/translate';
import {describe, expect, it} from 'vitest';

describe('LocalizerUtil', () => {
  describe('translate', () => {
    it('can get localized strings', () => {
      setStrings({en: {wire: 'Wire'}});
      const result = translate('wire');

      expect(result).toBe('Wire');
    });

    it('can replace placeholders in localized strings using shorthand string version', () => {
      setStrings({en: {hey: 'Hey {name}'}});

      const result = translate('hey', 'Tod');

      expect(result).toBe('Hey Tod');
    });

    it('can replace placeholders in localized strings using shorthand number version', () => {
      setStrings({en: {text: 'Number {name} is alive'}});
      const result = translate('text', 5);

      expect(result).toBe('Number 5 is alive');
    });

    it('can replace placeholders in localized strings using an object', () => {
      setStrings({en: {hey: 'Hey {name}'}});
      const result = translate('hey', {name: 'Tod'});

      expect(result).toBe('Hey Tod');
    });

    it('can replace placeholders in localized strings using a more complex object', () => {
      setStrings({en: {greeting: '{greeting} {name}'}});

      const result = translate('greeting', {greeting: 'Hey', name: 'Tod'});

      expect(result).toBe('Hey Tod');
    });

    it('can replace duplicate placeholders in localized strings using a more complex object', () => {
      setStrings({en: {greeting: '{greeting} {greeting} {name}'}});
      const result = translate('greeting', {greeting: 'Hey', name: 'Tod'});

      expect(result).toBe('Hey Hey Tod');
    });

    it('returns the identifier if translation or locale cannot be found', () => {
      setStrings({});
      const identifier = 'unfound';
      const noLocaleResult = translate(identifier, {greeting: 'Hey', name: 'Tod'});

      expect(noLocaleResult).toBe(identifier);

      setStrings({en: {found: 'found'}});
      const noStringResult = translate(identifier, {greeting: 'Hey', name: 'Tod'});

      expect(noStringResult).toBe(identifier);
    });

    it(`doesn't escape the source string`, () => {
      setStrings({
        en: {
          test1: '<script>alert("fail")</script>',
          test2: '',
          test3: 'félix',
        },
      });

      expect(translate('test1')).toBe('<script>alert("fail")</script>');
      expect(translate('test2')).toBe('');
      expect(translate('test3')).toBe('félix');
    });

    it('escapes raw substitutions string or number', () => {
      setStrings({
        en: {
          test: '<scri>alert("{userName}")</scri>',
        },
      });

      const result1 = translate('test', '<script>alert("felix")</script>');
      const result2 = translate('test', 12);

      expect(result1).toBe('<scri>alert("&lt;script&gt;alert(&quot;felix&quot;)&lt;/script&gt;")</scri>');

      expect(result2).toBe('<scri>alert("12")</scri>');
    });

    it('escapes substitutions object', () => {
      setStrings({
        en: {
          test1: '<scri>alert("{user}")</scri>',
          test2: '{user} {user} {user} Batman!',
          test3: 'Hello {user}, you are {status}',
        },
      });

      const result1 = translate('test1', {user: '<script>alert("felix")</script>'});
      const result2 = translate('test2', {user: 'nan'});
      const result3 = translate('test3', {status: '<script>a pickle</script>', user: 'Rick'});

      expect(result1).toBe('<scri>alert("&lt;script&gt;alert(&quot;felix&quot;)&lt;/script&gt;")</scri>');

      expect(result2).toBe('nan nan nan Batman!');

      expect(result3).toBe('Hello Rick, you are &lt;script&gt;a pickle&lt;/script&gt;');
    });

    it(`doesn't escape substitutions when it should skip the escaping`, () => {
      setStrings({
        en: {
          test: 'Hello {user}',
        },
      });

      const result1 = translate('test', 'Huey, Dewey, & Louie', {}, true);
      const result2 = translate('test', {user: 'Huey, Dewey, & Louie'}, {}, true);

      expect(result1).toBe('Hello Huey, Dewey, & Louie');
      expect(result2).toBe(result1);
    });

    it(`doesn't escape substitutions acknowledged as dangerous`, () => {
      setStrings({
        en: {
          test1: '[user]Felix[/user]',
          test2: '[user]{user}[user]',
        },
      });

      const result1 = translate('test1', {}, {'/user': '</user>', user: '<user>'});
      const result2 = translate('test2', {user: '<script>alert("felix")</script>'}, {user: '<user>'});

      expect(result1).toBe('<user>Felix</user>');
      expect(result2).toBe('<user>&lt;script&gt;alert(&quot;felix&quot;)&lt;/script&gt;<user>');
    });

    it('replaces default known tags', () => {
      setStrings({en: {test: '[bold]Felix[/bold] is [bold]a[/bold] [italic]pickle[/italic]'}});

      expect(translate('test')).toBe('<strong>Felix</strong> is <strong>a</strong> <i>pickle</i>');
    });
  });

  describe('joinNames', () => {
    it('can join first names of a list of users', () => {
      setStrings({en: {enumerationAnd: ', and '}});
      const beatles = [{name: () => 'John'}, {name: () => 'Paul'}, {name: () => 'George'}, {name: () => 'Ringo'}];

      expect(joinNames(beatles)).toBe('George, John, Paul, and Ringo');
    });

    it('can join first names of a list of users with me last', () => {
      setStrings({en: {conversationYouAccusative: 'you', enumerationAnd: ', and '}});
      const beatles = [
        {name: () => 'John'},
        {name: () => 'Paul'},
        {isMe: true, name: () => 'George'},
        {name: () => 'Ringo'},
      ];

      expect(joinNames(beatles)).toBe('John, Paul, Ringo, and you');
    });

    it('uses an injected translate function', () => {
      const translate = translationKey => `translated:${translationKey}`;
      const beatles = [{name: () => 'John'}, {name: () => 'Paul'}];

      expect(joinNames(beatles, undefined, false, false, translate)).toBe('John translated:and Paul');
    });
  });

  describe('getSelfName', () => {
    it('uses an injected translate function', () => {
      const translate = translationKey => `translated:${translationKey}`;

      expect(getSelfName(undefined, true, translate)).toBe('translated:conversationYouNominative');
    });
  });
});
