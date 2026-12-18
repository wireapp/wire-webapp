/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import type {ReactNode} from 'react';

import '../../../util/test/mock/wireEnvMock';
import 'core-js/full/reflect';
import '@testing-library/jest-dom/vitest';
import '../../../../../test/vitest/testIdAttributeTestSetup';

import {translate as translateForRootContext} from '../../../util/localizerUtil/translate';

import {createRootContextValueForTest} from '../../../page/testSupport/rootContextTestSupport';
import {RootProvider} from '../../../page/rootProvider';

import '../../../../../test/vitest/reactTestSetup';

import {render, screen} from '@testing-library/react';

import '../../../../../test/runnerFixtures/filePreviews.mocks';

import {FileWithPreview} from '../../conversation/useFilesUploadState/useFilesUploadState';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {FilePreviews} from './filePreviews';
import {describe, expect, it} from 'vitest';

const rootContextValue = createRootContextValueForTest({translate: translateForRootContext});

type FilePreviewsTestProviderProperties = {
  readonly children: ReactNode;
};

function FilePreviewsTestProvider(properties: FilePreviewsTestProviderProperties): ReactNode {
  return (
    <ThemeProvider>
      <RootProvider value={rootContextValue}>{properties.children}</RootProvider>
    </ThemeProvider>
  );
}

describe('FilePreviews', () => {
  const conversationId = 'local-conversation-id';
  const conversationQualifiedId = {id: 'qualified-conversation-id', domain: 'example.com'};

  const createFileWithPreview = (file: File): FileWithPreview => {
    return Object.assign(file, {
      id: 'file-id',
      preview: 'blob:preview',
      remoteUuid: '',
      remoteVersionId: '',
      uploadStatus: 'uploading' as const,
      uploadProgress: 0,
    });
  };

  it('renders a file preview card for HEIC images', () => {
    const heicFile = createFileWithPreview(new File(['heic'], 'photo.heic', {type: 'image/heic'}));

    render(
      <FilePreviews
        files={[heicFile]}
        conversationId={conversationId}
        conversationQualifiedId={conversationQualifiedId}
      />,
      {wrapper: FilePreviewsTestProvider},
    );

    expect(screen.getByTestId('file-preview-card')).toBeInTheDocument();
    expect(screen.queryByTestId('image-preview-card')).not.toBeInTheDocument();
  });

  it('renders an image preview card for PNG images', () => {
    const pngFile = createFileWithPreview(new File(['png'], 'photo.png', {type: 'image/png'}));

    render(
      <FilePreviews
        files={[pngFile]}
        conversationId={conversationId}
        conversationQualifiedId={conversationQualifiedId}
      />,
      {wrapper: FilePreviewsTestProvider},
    );

    expect(screen.getByTestId('image-preview-card')).toBeInTheDocument();
    expect(screen.queryByTestId('file-preview-card')).not.toBeInTheDocument();
  });
});
