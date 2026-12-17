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

/** @vitest-environment jsdom */

import '../../../../../../../../../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';
import {render} from '@testing-library/react';
import type {ReactElement, ReactNode} from 'react';

import {useEffectRef} from '../../../../../../../../../../util/useEffectRef';
import {ThemeProvider} from '../../../../../../../../../../uiKit/identity/theme/theme';
import {VideoPlayButton} from './videoPlayButton';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../../../../../../../util/test/translateForTest';

describe('VideoPlayButton', () => {
  const RootWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest}));
  const wrapper = ({children}: {children: ReactNode}): ReactElement => {
    return (
      <ThemeProvider>
        <RootWrapper>{children}</RootWrapper>
      </ThemeProvider>
    );
  };

  it('does not throw when the video element it listens to unmounts', () => {
    const Host = ({showVideo}: {showVideo: boolean}): ReactElement => {
      const [videoElement, setVideoElement] = useEffectRef<HTMLVideoElement>();

      return (
        <>
          {showVideo && <video ref={setVideoElement} />}
          <VideoPlayButton mediaElement={videoElement} isPlaying={false} onPlay={vi.fn()} onPause={vi.fn()} />
        </>
      );
    };
    const {rerender} = render(<Host showVideo />, {wrapper});

    expect(() => {
      rerender(<Host showVideo={false} />);
    }).not.toThrow();
  });

  it('subscribes to playing and pause events of an attached media element', () => {
    const mediaElement = document.createElement('video');
    const addSpy = vi.spyOn(mediaElement, 'addEventListener');

    render(<VideoPlayButton mediaElement={mediaElement} isPlaying={false} onPlay={vi.fn()} onPause={vi.fn()} />, {
      wrapper,
    });

    expect(addSpy).toHaveBeenCalledWith('playing', expect.any(Function));
    expect(addSpy).toHaveBeenCalledWith('pause', expect.any(Function));
  });
});
