/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

import '../../../../../../../test/vitest/reactTestSetup';

import '@testing-library/jest-dom/vitest';

import {render, screen, type RenderResult} from '@testing-library/react';

import {StyledApp} from '../../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../../util/test/translateForTest';

import {FileDropzoneOverlay} from './fileDropzoneOverlay';

import {CellsDriveOffboardingProvider} from '../../../conversationCells/common/cellsSelfUserDriveRole/cellsDriveOffboardingContext';
import {describe, expect, it} from 'vitest';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

const renderOverlay = (mode: 'upload' | 'restricted'): RenderResult => {
  return render(
    <StyledApp themeId={THEME_ID.DEFAULT}>
      <FileDropzoneOverlay isActive mode={mode} />
    </StyledApp>,
    {wrapper: rootProviderWrapper},
  );
};

describe('FileDropzoneOverlay', () => {
  it('announces how to upload files while hiding the decorative icon', () => {
    const {container} = renderOverlay('upload');

    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('conversationFileUploadOverlayTitle')).toBeInTheDocument();
    expect(screen.getByText('conversationFileUploadOverlayDescription')).toBeInTheDocument();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('announces why files cannot be shared while hiding the decorative icon', () => {
    const {container} = renderOverlay('restricted');

    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('conversationFileUploadRestrictedOverlayTitle')).toBeInTheDocument();
    expect(screen.getByText('conversationFileUploadRestrictedOverlayDescription')).toBeInTheDocument();
    expect(screen.queryByText('conversationFileUploadOverlayTitle')).not.toBeInTheDocument();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
  it('shows the offboarding message instead of viewer access wording', () => {
    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <CellsDriveOffboardingProvider value={true}>
          <FileDropzoneOverlay isActive mode="restricted" />
        </CellsDriveOffboardingProvider>
      </StyledApp>,
      {wrapper: rootProviderWrapper},
    );
    expect(screen.getByText('conversationDriveOffboardingHint')).toBeVisible();
    expect(screen.queryByText('conversationFileUploadRestrictedOverlayDescription')).not.toBeInTheDocument();
  });
});
