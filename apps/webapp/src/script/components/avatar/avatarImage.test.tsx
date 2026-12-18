/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import '../../util/test/mock/wireEnvMock';
import '@testing-library/jest-dom/vitest';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactActTestSetup';
import '../../../../test/vitest/reactCleanupTestSetup';

import {render, waitFor} from '@testing-library/react';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {AVATAR_SIZE} from './avatar';
import {AssetRemoteData} from '../../repositories/assets/assetRemoteData';
import {AssetRepository} from '../../repositories/assets/assetRepository';
import {viewportObserver} from '../../util/dom/viewportObserver';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';

import {AvatarImage} from './avatarImage';

const avatarAlt = 'Participant avatar';

describe('AvatarImage', () => {
  let originalTrackElement: typeof viewportObserver.trackElement;

  beforeEach(() => {
    originalTrackElement = viewportObserver.trackElement;

    viewportObserver.trackElement = (element, onVisibilityChange) => {
      onVisibilityChange(true, true);
    };
  });

  afterEach(() => {
    viewportObserver.trackElement = originalTrackElement;
  });

  it('fetches full avatar image for large avatars', async () => {
    const assetRepoSpy = {
      getObjectUrl: vi.fn().mockReturnValue(Promise.resolve()),
    };
    const assetRepo = assetRepoSpy as unknown as AssetRepository;
    const resource = {
      downloadProgress: 0,
    } as AssetRemoteData;
    const props = {
      assetRepository: assetRepo,
      avatarAlt,
      avatarSize: AVATAR_SIZE.LARGE,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      devicePixelRatio: 2,
      mediumPicture: resource,
      previewPicture: undefined,
    };

    render(<AvatarImage {...props} />);

    await waitFor(() => {
      return expect(assetRepoSpy.getObjectUrl).toHaveBeenCalledWith(resource);
    });
  });

  it('fetches preview avatar image for low pixel ratio devices', async () => {
    const assetRepoSpy = {
      getObjectUrl: vi.fn().mockReturnValue(Promise.resolve()),
    };
    const assetRepo = assetRepoSpy as unknown as AssetRepository;
    const resource = {
      downloadProgress: 0,
    } as AssetRemoteData;
    const props = {
      assetRepository: assetRepo,
      avatarAlt,
      avatarSize: AVATAR_SIZE.LARGE,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      devicePixelRatio: 1,
      mediumPicture: undefined,
      previewPicture: resource,
    };

    render(<AvatarImage {...props} />);

    await waitFor(() => {
      return expect(assetRepoSpy.getObjectUrl).toHaveBeenCalledWith(resource);
    });
  });

  it('fetches preview avatar image for small avatars', async () => {
    const assetRepoSpy = {
      getObjectUrl: vi.fn().mockReturnValue(Promise.resolve()),
    };
    const assetRepo = assetRepoSpy as unknown as AssetRepository;
    const resource = {
      downloadProgress: 0,
    } as AssetRemoteData;

    const props = {
      assetRepository: assetRepo,
      avatarAlt,
      avatarSize: AVATAR_SIZE.SMALL,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      devicePixelRatio: 2,
      mediumPicture: undefined,
      previewPicture: resource,
    };

    render(<AvatarImage {...props} />);

    await waitFor(() => {
      return expect(assetRepoSpy.getObjectUrl).toHaveBeenCalledWith(resource);
    });
  });

  it('does not try to fetch non-existent avatar', async () => {
    const assetRepoSpy = {
      getObjectUrl: vi.fn().mockReturnValue(Promise.resolve()),
    };
    const assetRepo = assetRepoSpy as unknown as AssetRepository;
    const props = {
      assetRepository: assetRepo,
      avatarAlt,
      avatarSize: AVATAR_SIZE.LARGE,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      mediumPicture: undefined,
      previewPicture: undefined,
    };

    render(<AvatarImage {...props} />);

    await waitFor(() => {
      return expect(assetRepoSpy.getObjectUrl).not.toHaveBeenCalled();
    });
  });

  it('does not resolve the asset repository when no avatar picture exists', () => {
    const {getByAltText} = render(
      <AvatarImage
        avatarAlt={avatarAlt}
        avatarSize={AVATAR_SIZE.LARGE}
        fireAndForgetInvoker={createExecutingFireAndForgetInvokerForTest()}
        mediumPicture={undefined}
        previewPicture={undefined}
      />,
    );

    expect(getByAltText(avatarAlt)).toBeInTheDocument();
  });

  it('clears a previously loaded avatar when the picture resource is removed', async () => {
    const avatarUrl = 'blob:avatar-image';
    const assetRepoSpy = {
      getObjectUrl: vi.fn().mockReturnValue(Promise.resolve(avatarUrl)),
    };
    const assetRepo = assetRepoSpy as unknown as AssetRepository;
    const resource = {
      downloadProgress: 0,
    } as AssetRemoteData;
    const {rerender} = render(
      <AvatarImage
        assetRepository={assetRepo}
        avatarAlt={avatarAlt}
        avatarSize={AVATAR_SIZE.SMALL}
        fireAndForgetInvoker={createExecutingFireAndForgetInvokerForTest()}
        mediumPicture={undefined}
        previewPicture={resource}
      />,
    );

    await waitFor(() => {
      expect(document.querySelector('img')).toHaveAttribute('src', avatarUrl);
    });

    rerender(
      <AvatarImage
        assetRepository={assetRepo}
        avatarAlt={avatarAlt}
        avatarSize={AVATAR_SIZE.SMALL}
        fireAndForgetInvoker={createExecutingFireAndForgetInvokerForTest()}
        mediumPicture={undefined}
        previewPicture={undefined}
      />,
    );

    await waitFor(() => {
      expect(document.querySelector('img')).not.toHaveAttribute('src');
    });
  });
});
