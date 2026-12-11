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

import {beforeEach, describe, expect, it, vi} from 'vitest';

import ko from 'knockout';

import '../../../src/script/viewModel/bindings/commonBindings';

describe('ko.bindingHandlers', () => {
  describe('ko.subscribable.fn.subscribe_once', () => {
    let observable = null;
    let handler = null;

    beforeEach(() => {
      observable = ko.observable(false);
      handler = {
        callback: () => 'yay',
      };

      vi.spyOn(handler, 'callback').mockImplementation(() => {
        return undefined;
      });
    });

    it('handler is only called once', () => {
      observable.subscribe_once(handler.callback);
      observable(true);
      observable(false);

      expect(handler.callback).toHaveBeenCalled();
      expect(handler.callback.mock.calls.length).toEqual(1);
      expect(handler.callback).toHaveBeenCalledWith(true);
    });
  });
});
