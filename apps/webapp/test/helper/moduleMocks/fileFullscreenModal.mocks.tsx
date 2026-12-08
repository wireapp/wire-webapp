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
import type {ReactElement, ReactNode} from 'react';

type VitestMockingApi = typeof import('vitest').vi;

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

type FullscreenModalProps = {
  readonly children: ReactNode;
  readonly isOpen: boolean;
  readonly id: string;
  readonly ariaLabel?: string;
};

type FileHeaderProps = {
  readonly showViewOnlyLabel?: boolean;
  readonly context?: string;
  readonly onDownload?: () => void;
};

type FileEditorProps = {
  readonly id: string;
  readonly key?: number;
};

type ImageFileViewProps = {
  readonly src?: string;
};

function renderFullscreenModal(options: FullscreenModalProps): ReactElement | null {
  const {children, isOpen, id, ariaLabel} = options;

  return isOpen ? (
    <div id={id} role="dialog" aria-label={ariaLabel}>
      {children}
    </div>
  ) : null;
}

function renderFileHeader(options: FileHeaderProps): ReactElement {
  const {showViewOnlyLabel, context, onDownload} = options;

  return (
    <div
      data-uie-name="file-header"
      data-show-view-only-label={String(showViewOnlyLabel === true)}
      data-context={context}
      data-has-download={String(onDownload !== undefined)}
    >
      Header
    </div>
  );
}

function createFileEditorMock(): (options: FileEditorProps) => ReactElement {
  let renderCount = 0;

  function renderFileEditor(options: FileEditorProps): ReactElement {
    const {id} = options;
    renderCount += 1;

    return (
      <div data-uie-name="file-editor" data-render-count={renderCount}>
        Editor for {id}
      </div>
    );
  }

  return renderFileEditor;
}

function renderFileLoader(): ReactElement {
  return <div data-uie-name="file-loader">Loading...</div>;
}

function renderImageFileView(options: ImageFileViewProps): ReactElement {
  const {src} = options;

  return (
    <div data-uie-name="image-view" data-src={src}>
      Image View
    </div>
  );
}

function renderNoPreviewAvailable(): ReactElement {
  return <div data-uie-name="no-preview">No preview available</div>;
}

function renderPdfViewer(): ReactElement {
  return <div data-uie-name="pdf-viewer">PDF Viewer</div>;
}

function createFileFullscreenModalMocks(): {
  readonly fullscreenModal: {readonly FullscreenModal: typeof renderFullscreenModal};
  readonly fileHeader: {readonly FileHeader: typeof renderFileHeader};
  readonly fileEditor: {readonly FileEditor: (options: FileEditorProps) => ReactElement};
  readonly fileLoader: {readonly FileLoader: typeof renderFileLoader};
  readonly imageFileView: {readonly ImageFileView: typeof renderImageFileView};
  readonly noPreviewAvailable: {readonly NoPreviewAvailable: typeof renderNoPreviewAvailable};
  readonly pdfViewer: {readonly PDFViewer: typeof renderPdfViewer};
} {
  return {
    fullscreenModal: {FullscreenModal: renderFullscreenModal},
    fileHeader: {FileHeader: renderFileHeader},
    fileEditor: {FileEditor: createFileEditorMock()},
    fileLoader: {FileLoader: renderFileLoader},
    imageFileView: {ImageFileView: renderImageFileView},
    noPreviewAvailable: {NoPreviewAvailable: renderNoPreviewAvailable},
    pdfViewer: {PDFViewer: renderPdfViewer},
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/fullscreenModal/fullscreenModal', () => {
    return createFileFullscreenModalMocks().fullscreenModal;
  });
  jest.doMock('../../../src/script/components/fileFullscreenModal/fileHeader/fileHeader', () => {
    return createFileFullscreenModalMocks().fileHeader;
  });
  jest.doMock('../../../src/script/components/fileFullscreenModal/fileEditor/fileEditor', () => {
    return createFileFullscreenModalMocks().fileEditor;
  });
  jest.doMock('../../../src/script/components/fileFullscreenModal/fileLoader/fileLoader', () => {
    return createFileFullscreenModalMocks().fileLoader;
  });
  jest.doMock('../../../src/script/components/fileFullscreenModal/imageFileView/imageFileView', () => {
    return createFileFullscreenModalMocks().imageFileView;
  });
  jest.doMock('../../../src/script/components/fileFullscreenModal/noPreviewAvailable/noPreviewAvailable', () => {
    return createFileFullscreenModalMocks().noPreviewAvailable;
  });
  jest.doMock('../../../src/script/components/fileFullscreenModal/pdfViewer/pdfViewer', () => {
    return createFileFullscreenModalMocks().pdfViewer;
  });
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('../../../src/script/components/fullscreenModal/fullscreenModal', () => {
    return createFileFullscreenModalMocks().fullscreenModal;
  });
  vitestMockingApi.doMock('../../../src/script/components/fileFullscreenModal/fileHeader/fileHeader', () => {
    return createFileFullscreenModalMocks().fileHeader;
  });
  vitestMockingApi.doMock('../../../src/script/components/fileFullscreenModal/fileEditor/fileEditor', () => {
    return createFileFullscreenModalMocks().fileEditor;
  });
  vitestMockingApi.doMock('../../../src/script/components/fileFullscreenModal/fileLoader/fileLoader', () => {
    return createFileFullscreenModalMocks().fileLoader;
  });
  vitestMockingApi.doMock('../../../src/script/components/fileFullscreenModal/imageFileView/imageFileView', () => {
    return createFileFullscreenModalMocks().imageFileView;
  });
  vitestMockingApi.doMock(
    '../../../src/script/components/fileFullscreenModal/noPreviewAvailable/noPreviewAvailable',
    () => {
      return createFileFullscreenModalMocks().noPreviewAvailable;
    },
  );
  vitestMockingApi.doMock('../../../src/script/components/fileFullscreenModal/pdfViewer/pdfViewer', () => {
    return createFileFullscreenModalMocks().pdfViewer;
  });
} else {
  throw new Error('Expected Jest or Vitest to register file-fullscreen modal mocks');
}
