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

import {useId, useState, type ReactElement, type ReactNode} from 'react';

import {ChevronDownIcon} from '../../../../../uiKit/dataDisplay/icon/chevronDownIcon';

type ContactSearchSectionProps = {
  title: string;
  description: string;
  count: number;
  defaultExpanded?: boolean;
  children: ReactNode;
};

export function ContactSearchSection({
  title,
  description,
  count,
  defaultExpanded = false,
  children,
}: ContactSearchSectionProps): ReactElement {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const id = useId();

  return (
    <section className="connect-search-section">
      <h3 className="connect-search-heading">
        <button
          type="button"
          className="connect-search-toggle"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => {
            return setExpanded(value => {
              return !value;
            });
          }}
        >
          <ChevronDownIcon aria-hidden="true" width={12} height={12} className="connect-search-chevron" />
          <span className="connect-search-label">
            <span>{title}</span>
            <span className="connect-search-description">{description}</span>
          </span>
          <span className="connect-search-count">{count}</span>
        </button>
      </h3>
      <div id={id} hidden={!expanded} className="search-list-theme-black">
        {expanded && children}
      </div>
    </section>
  );
}
