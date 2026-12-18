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

import React, {useEffect, useRef, useState} from 'react';

import {CSSObject} from '@emotion/serialize';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString} from '@sindresorhus/is';
import {Transition} from 'react-transition-group';
import {container} from 'tsyringe';

import {AVATAR_SIZE} from './avatar';

import {AssetRemoteData} from '../../repositories/assets/assetRemoteData';
import {AssetRepository} from '../../repositories/assets/assetRepository';
import {CSS_FILL_PARENT} from '../../util/cssMixin';
import {InViewport} from '../inViewport/inViewport';

const completedDownloadPercentage = 100;
const avatarTransitionDurationInMilliseconds = 700;

interface AvatarImageProps {
  assetRepository?: AssetRepository;
  avatarAlt: string;
  avatarSize: AVATAR_SIZE;
  fireAndForgetInvoker: FireAndForgetInvoker;
  backgroundColor?: string;
  borderRadius?: string;
  devicePixelRatio?: number;
  isGrey?: boolean;
  mediumPicture: AssetRemoteData | undefined;
  previewPicture: AssetRemoteData | undefined;
}

const AvatarImage: React.FunctionComponent<AvatarImageProps> = ({
  assetRepository,
  avatarAlt,
  avatarSize,
  backgroundColor = 'currentColor',
  borderRadius = '50%',
  devicePixelRatio = window.devicePixelRatio,
  fireAndForgetInvoker,
  isGrey = false,
  mediumPicture,
  previewPicture,
}) => {
  const [avatarImage, setAvatarImage] = useState('');
  const [showTransition, setShowTransition] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (!isVisible) {
      return undefined;
    }

    const isSmall = ![AVATAR_SIZE.LARGE, AVATAR_SIZE.X_LARGE].includes(avatarSize);
    const loadHiRes = !isSmall && devicePixelRatio > 1;
    const pictureResource: AssetRemoteData | undefined = loadHiRes ? (mediumPicture ?? previewPicture) : previewPicture;

    if (pictureResource === undefined) {
      setAvatarImage('');
      return undefined;
    }

    const resolvedAssetRepository = assetRepository ?? container.resolve(AssetRepository);

    let cancelled = false;
    const isCached = pictureResource.downloadProgress === completedDownloadPercentage;
    setShowTransition(!isCached && !isSmall);

    fireAndForgetInvoker.fireAndForget(async () => {
      await (async () => {
        try {
          const url = await resolvedAssetRepository.getObjectUrl(pictureResource);
          if (!cancelled && isNonEmptyString(url)) {
            setAvatarImage(url);
          }
        } catch (error: unknown) {
          console.warn('Failed to load avatar picture.', error);
        }
      })();
    });

    return () => {
      cancelled = true;
    };
  }, [previewPicture, mediumPicture, avatarSize, isVisible, assetRepository, devicePixelRatio, fireAndForgetInvoker]);

  const transitionImageStyles: Record<string, CSSObject> = {
    entered: {opacity: 1, transform: 'scale(1)'},
    entering: {opacity: 1, transform: 'scale(1)'},
  };

  return (
    <InViewport
      onVisible={() => {
        return setIsVisible(true);
      }}
    >
      <Transition
        in={isNonEmptyString(avatarImage)}
        nodeRef={imageRef}
        timeout={showTransition ? avatarTransitionDurationInMilliseconds : 0}
      >
        {(state: string) => {
          return (
            <img
              ref={imageRef}
              css={{
                ...CSS_FILL_PARENT,
                backgroundColor,
                borderRadius,
                filter: isGrey ? 'grayscale(100%)' : 'none',
                height: '100%',
                objectFit: 'cover',
                opacity: 0,
                overflow: 'hidden',
                transform: 'scale(0.88)',
                transition: showTransition ? 'all 0.55s cubic-bezier(0.165, 0.84, 0.44, 1) 0.15s' : 'none',
                width: '100%',
                ...transitionImageStyles[state],
              }}
              src={avatarImage === '' ? undefined : avatarImage}
              alt={avatarAlt}
            />
          );
        }}
      </Transition>
    </InViewport>
  );
};

export {AvatarImage};
