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

import {useEffect, useMemo, useState, type FunctionComponent} from 'react';
import * as React from 'react';

import {arrayIncludes, objectValues} from 'ts-extras';

import {QUERY, QueryKeys} from '../../utils/mediaQueries';

type Query = string | QueryKeys;

const resolveMediaQuery = (query: Query): string => {
  if (typeof query !== 'string') {
    return QUERY[query];
  }
  return arrayIncludes(objectValues(QueryKeys), query) ? QUERY[query] : query;
};

export type MatchMediaProps = React.PropsWithChildren<{
  not?: boolean;
  query: Query;
}>;

export const useMatchMedia = (query: Query, customWindowObj?: Window): boolean => {
  const windowObj = customWindowObj !== undefined ? customWindowObj : window;
  const matchMedia = useMemo(() => {
    return windowObj.matchMedia(`(${query})`);
  }, [query, windowObj]);

  const [isMatching, setIsMatching] = useState(matchMedia.matches);

  const updateMatching = (event: MediaQueryListEvent | MediaQueryList): void => {
    setIsMatching(event.matches);
  };

  useEffect(() => {
    // update isMatching when matchMedia (or customWindowObj) change
    updateMatching(matchMedia);
    matchMedia.addEventListener('change', updateMatching);
    return () => {
      return matchMedia.removeEventListener('change', updateMatching);
    };
  }, [matchMedia]);

  return isMatching;
};

export const MatchMedia: React.FC<MatchMediaProps> = ({query, children, not}) => {
  const matchQuery = useMatchMedia(resolveMediaQuery(query));
  const isMatching = not === true ? !matchQuery : matchQuery;
  return isMatching ? <>{children}</> : null;
};

export type NamedMatchMediaProps = Omit<MatchMediaProps, 'query'>;

export const IsDesktop: FunctionComponent<NamedMatchMediaProps> = props => {
  return <MatchMedia query={QueryKeys.DESKTOP} {...props} />;
};
export const IsDesktopXL: FunctionComponent<NamedMatchMediaProps> = props => {
  return <MatchMedia query={QueryKeys.DESKTOP_XL} {...props} />;
};
export const IsMobile: FunctionComponent<NamedMatchMediaProps> = props => {
  return <MatchMedia query={QueryKeys.MOBILE} {...props} />;
};
export const IsMobileDown: FunctionComponent<NamedMatchMediaProps> = props => {
  return <MatchMedia query={QueryKeys.MOBILE_DOWN} {...props} />;
};
export const IsMobileUp: FunctionComponent<NamedMatchMediaProps> = props => {
  return <MatchMedia query={QueryKeys.MOBILE_UP} {...props} />;
};
export const IsTablet: FunctionComponent<NamedMatchMediaProps> = props => {
  return <MatchMedia query={QueryKeys.TABLET} {...props} />;
};
export const IsTabletDown: FunctionComponent<NamedMatchMediaProps> = props => {
  return <MatchMedia query={QueryKeys.TABLET_DOWN} {...props} />;
};
export const IsTabletUp: FunctionComponent<NamedMatchMediaProps> = props => {
  return <MatchMedia query={QueryKeys.TABLET_UP} {...props} />;
};
