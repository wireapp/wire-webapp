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

import {describe, expect, it} from 'vitest';
import {fireEvent, render, screen} from '@testing-library/react';

import {ThemeProvider} from '../../../../../uiKit/identity/theme/theme';

import {ContactSearchSection} from './contactSearchSection';

describe('ContactSearchSection', () => {
  it('keeps public results collapsed until requested and associates the control with its content', () => {
    render(
      <ThemeProvider>
        <ContactSearchSection title="Public Wire" description="People outside your team" count={1}>
          <button type="button">Marie</button>
        </ContactSearchSection>
      </ThemeProvider>,
    );
    const toggle = screen.getByRole('button', {name: /Public Wire/});
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', {name: 'Marie'})).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    const contentId = toggle.getAttribute('aria-controls');
    expect(contentId).not.toBeNull();
    if (!contentId) {
      throw new Error('The toggle should reference its content');
    }

    expect(document.getElementById(contentId)).toContainElement(screen.getByRole('button', {name: 'Marie'}));
    fireEvent.click(toggle);
    expect(screen.queryByRole('button', {name: 'Marie'})).not.toBeInTheDocument();
  });
});
