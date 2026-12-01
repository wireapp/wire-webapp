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

import {useEffect, useMemo, useRef} from 'react';

import {CSSObject} from '@emotion/react';
import type {JSX} from '@emotion/react/jsx-runtime';
import {isNonEmptyArray, isNonEmptyString, isNull, isNumber} from '@sindresorhus/is';

import {FullSearchItem} from './fullSearch/fullSearchItem';
import type {FullSearchProvider} from './fullSearch/useFullSearch';
import {useFullSearch} from './fullSearch/useFullSearch';

import type {Message} from '../../../../repositories/entity/message/message';
import {getSearchRegex} from '../../../../repositories/search/fullTextSearch';
import {CloseIcon} from '../../../../uiKit/dataDisplay/icon/closeIcon';
import {SearchIcon} from '../../../../uiKit/dataDisplay/icon/searchIcon';
import {Input} from '../../../../uiKit/inputs/input/input';
import {InputSubmitCombo} from '../../../../uiKit/inputs/inputSubmitCombo/inputSubmitCombo';
import {isScrolledBottom} from '../../../../util/scrollHelpers';
import {useEffectRef} from '../../../../util/useEffectRef';
import {noop} from '../../../../util/util';
import {useApplicationContext} from '../../../rootProvider';

const MAX_VISIBLE_MESSAGES = 30;
const PRE_MARKED_OFFSET = 20;
const MAX_TEXT_LENGTH = 60;
const MAX_OFFSET_INDEX = 30;
const DEBOUNCE_TIME = 500;
const MINIMUM_SEARCH_LENGTH = 2;

export const fullSearchInputSubmitComboStyles: CSSObject = {
  padding: '0 16px',
  marginBottom: '20px',
};

export const fullSearchInputWrapperStyles: CSSObject = {
  marginBottom: 0,
  width: '100%',
  '> div': {
    width: '100%',
  },
  '.wireinput': {
    boxShadow: 'none',
    marginRight: 0,
    '&:focus, &:focus-visible, &:hover, &:active, &:invalid:not(:focus)': {
      boxShadow: 'none',
    },
  },
};

type FullSearchProps = {
  change?: (query: string) => void;
  click?: (messageEntity: Message) => void;
  searchProvider: FullSearchProvider;
};

function FullSearch(props: FullSearchProps): JSX.Element {
  const {searchProvider, click = noop, change = noop} = props;
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const inputRef = useRef<HTMLInputElement>(null);
  const [element, setElement] = useEffectRef<HTMLDivElement>();
  const {hasNoResults, messageCount, messages, searchValue, setMessageCount, updateSearchValue} = useFullSearch({
    change,
    debounceMilliseconds: DEBOUNCE_TIME,
    fireAndForgetInvoker,
    initialMessageCount: MAX_VISIBLE_MESSAGES,
    minimumSearchLength: MINIMUM_SEARCH_LENGTH,
    searchProvider,
  });

  useEffect(() => {
    const parent = element?.closest('.collection-list') as HTMLDivElement;
    const onScroll = (): void => {
      const showAdditionalMessages = isScrolledBottom(parent) && isNonEmptyArray(messages);
      if (showAdditionalMessages) {
        setMessageCount(currentCount => {
          return currentCount + MAX_VISIBLE_MESSAGES;
        });
      }
    };
    parent?.addEventListener('scroll', onScroll);
    return () => {
      parent?.removeEventListener('scroll', onScroll);
    };
  }, [element, messages, setMessageCount]);

  useEffect(() => {
    if (!isNull(inputRef.current)) {
      inputRef.current.focus();
    }
  }, []);

  const formatSearchResult = useMemo(() => {
    const regex = getSearchRegex(searchValue);

    return (text: string) => {
      regex.lastIndex = 0;
      const matches = [...text.matchAll(regex)];
      const firstIndex = matches[0]?.index;
      let firstPart = text.substring(0, firstIndex ?? text.length);
      if (isNumber(firstIndex) && firstIndex > MAX_OFFSET_INDEX && text.length > MAX_TEXT_LENGTH) {
        let splitOffset = firstIndex - 1;
        const firstSpace = firstPart.indexOf(' ', splitOffset - PRE_MARKED_OFFSET);
        splitOffset = firstSpace > -1 ? firstSpace : splitOffset;
        firstPart = `…${firstPart.substring(splitOffset)}`;
      }
      const parts = matches.reduce(
        (accumulator, match, matchIndex) => {
          return [
            ...accumulator,
            match[0],
            text.substring((match.index ?? 0) + match[0].length, matches[matchIndex + 1]?.index ?? text.length),
          ];
        },
        [firstPart],
      );

      return {matches: matches.length, parts};
    };
  }, [searchValue]);

  return (
    <div className="full-search" ref={setElement}>
      <header>
        <InputSubmitCombo css={fullSearchInputSubmitComboStyles}>
          <SearchIcon />

          <Input
            wrapperCSS={fullSearchInputWrapperStyles}
            type="text"
            value={searchValue}
            ref={inputRef}
            aria-label={translate('fullsearchPlaceholder')}
            placeholder={translate('fullsearchPlaceholder')}
            onChange={event => {
              updateSearchValue(event.currentTarget.value);
            }}
            data-uie-name="full-search-header-input"
          />

          {isNonEmptyString(searchValue) && (
            <CloseIcon
              css={{cursor: 'pointer'}}
              data-uie-name="full-search-dismiss"
              aria-label={translate('fullsearchCancelCloseBtn')}
              onClick={() => {
                updateSearchValue('');
              }}
            />
          )}
        </InputSubmitCombo>
      </header>

      {hasNoResults && (
        <p className="full-search__no-result" data-uie-name="full-search-no-results">
          {translate('fullsearchNoResults')}
        </p>
      )}

      <div className="full-search__list" data-uie-name="full-search-list">
        {messages.slice(0, messageCount).map(message => {
          return (
            <FullSearchItem
              fireAndForgetInvoker={fireAndForgetInvoker}
              key={message.id}
              message={message}
              onClick={() => {
                return click(message);
              }}
              formatText={formatSearchResult}
            />
          );
        })}
      </div>
    </div>
  );
}

export {FullSearch};
