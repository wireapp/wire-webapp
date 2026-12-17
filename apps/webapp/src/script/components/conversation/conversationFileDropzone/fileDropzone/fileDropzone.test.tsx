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

import '../../../../../../test/vitest/reactTestSetup';

import '@testing-library/jest-dom/vitest';

import {fireEvent, render, screen} from '@testing-library/react';

import {StyledApp} from '../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';

import {FileDropzone} from './fileDropzone';
import {describe, expect, it} from 'vitest';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

const renderFileDropzone = (isFileDropAllowed: boolean): void => {
  const result = render(
    <StyledApp themeId={THEME_ID.DEFAULT}>
      <FileDropzone isDragAccept isFileDropAllowed={isFileDropAllowed} rootProps={{}} inputProps={{}}>
        <div>Conversation content</div>
      </FileDropzone>
    </StyledApp>,
    {wrapper: rootProviderWrapper},
  );

  const dropzoneWrapper = result.container.firstElementChild?.firstElementChild;

  if (!dropzoneWrapper) {
    throw new Error('Dropzone wrapper was not rendered');
  }

  fireEvent.dragEnter(dropzoneWrapper);
};

describe('FileDropzone', () => {
  it('shows the upload overlay while an editor drags files', () => {
    renderFileDropzone(true);

    expect(screen.getByText('conversationFileUploadOverlayTitle').closest('[aria-hidden]')).toHaveAttribute(
      'aria-hidden',
      'false',
    );
  });

  it('shows the restricted overlay while a viewer drags files', () => {
    renderFileDropzone(false);

    expect(screen.getByText('conversationFileUploadRestrictedOverlayTitle').closest('[aria-hidden]')).toHaveAttribute(
      'aria-hidden',
      'false',
    );
  });
});
