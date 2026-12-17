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

import '../../../../../test/vitest/reactTestSetup';

import {fireEvent, render, waitFor, type RenderResult} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {requireValueForTest} from '../../../page/testSupport/rootContextTestSupport';
import {THEME_ID} from '../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../uiKit/layout/styledApp/styledApp';

import {ModalComponent} from './modalComponent';

const renderModal = ({
  isShown = true,
  container,
  onBgClick,
  onOpened,
  onClosed,
}: {
  isShown?: boolean;
  container?: Element | DocumentFragment;
  onBgClick?: () => void;
  onOpened?: () => void;
  onClosed?: () => void;
} = {}): RenderResult => {
  return render(
    <StyledApp themeId={THEME_ID.DEFAULT}>
      <ModalComponent
        isShown={isShown}
        container={container}
        onBgClick={onBgClick}
        onOpened={onOpened}
        onClosed={onClosed}
      >
        <div>Modal content</div>
      </ModalComponent>
    </StyledApp>,
  );
};

describe('ModalComponent', () => {
  it('does not render when isShown is false', () => {
    const {queryByRole} = renderModal({isShown: false});

    expect(queryByRole('dialog')).toBeNull();
  });

  it('renders modal content when isShown is true', () => {
    const {getByRole, getByText} = renderModal();

    expect(getByRole('dialog')).toBeTruthy();
    expect(getByText('Modal content')).toBeTruthy();
  });

  it('renders into document.body by default', () => {
    renderModal();

    expect(document.body.querySelector('[role="dialog"]')).toBeTruthy();
  });

  it('renders into custom container', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const renderResult = renderModal({container});

    try {
      expect(container.querySelector('[role="dialog"]')).toBeTruthy();
    } finally {
      renderResult.unmount();
      container.remove();
    }
  });

  it('calls onBgClick when overlay is clicked', () => {
    const onBgClick = vi.fn();
    const {getByRole} = renderModal({onBgClick});

    fireEvent.click(getByRole('dialog'));

    expect(onBgClick).toHaveBeenCalledTimes(1);
  });

  it('does not call onBgClick when modal content is clicked', () => {
    const onBgClick = vi.fn();
    const {getByText} = renderModal({onBgClick});

    fireEvent.click(getByText('Modal content'));

    expect(onBgClick).not.toHaveBeenCalled();
  });

  it('calls onOpened when modal is shown', () => {
    const onOpened = vi.fn();

    renderModal({onOpened});

    expect(onOpened).toHaveBeenCalledTimes(1);
  });

  it('calls onClosed after close delay', async () => {
    const onClosed = vi.fn();
    const {rerender} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <ModalComponent isShown onClosed={onClosed}>
          <div>Modal content</div>
        </ModalComponent>
      </StyledApp>,
    );

    rerender(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <ModalComponent isShown={false} onClosed={onClosed}>
          <div>Modal content</div>
        </ModalComponent>
      </StyledApp>,
    );

    await waitFor(() => {
      expect(onClosed).toHaveBeenCalledTimes(1);
    });
  });

  it('renders into a foreign document container', () => {
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);

    const iframeDocument = requireValueForTest(iframe.contentDocument);
    const iframeContainer = iframeDocument.createElement('div');
    iframeDocument.body.appendChild(iframeContainer);

    const renderResult = renderModal({container: iframeContainer});

    try {
      expect(iframeContainer.querySelector('[role="dialog"]')).toBeTruthy();
      expect(iframeDocument.body.textContent).toContain('Modal content');
    } finally {
      renderResult.unmount();
      iframe.remove();
    }
  });

  it('adds Emotion modal styles to foreign document head', () => {
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);

    const iframeDocument = requireValueForTest(iframe.contentDocument);
    const iframeContainer = iframeDocument.createElement('div');
    iframeDocument.body.appendChild(iframeContainer);

    const renderResult = renderModal({container: iframeContainer});

    try {
      expect(iframeDocument.head.querySelector('style[data-emotion^="modal"]')).toBeTruthy();
    } finally {
      renderResult.unmount();
      iframe.remove();
    }
  });

  it('does not add modal emotion cache styles to the main document when rendered in a foreign document', () => {
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);

    const iframeDocument = requireValueForTest(iframe.contentDocument);
    const iframeContainer = iframeDocument.createElement('div');
    iframeDocument.body.appendChild(iframeContainer);

    const renderResult = renderModal({container: iframeContainer});

    try {
      expect(iframeDocument.head.querySelector('style[data-emotion^="modal"]')).toBeTruthy();
      expect(document.head.querySelector('style[data-emotion^="modal"]')).toBeFalsy();
    } finally {
      renderResult.unmount();
      iframe.remove();
    }
  });
});
