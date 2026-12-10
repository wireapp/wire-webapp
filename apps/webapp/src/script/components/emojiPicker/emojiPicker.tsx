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

import {useState, useEffect, useRef} from 'react';
import type {FunctionComponent, RefObject} from 'react';

import {SkinTones} from 'emoji-picker-react';
import {createPortal} from 'react-dom';

import {EmojiPickerAdapter} from './emojiPickerAdapter';
import type {EmojiPickerSelection} from './emojiPickerAdapter';

import {useClickOutside} from '../../hooks/useClickOutside';
import {isEnterKey, isEscapeKey} from '../../util/keyboardUtil';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {IgnoreOutsideClickWrapper} from '../inputBar/util/clickHandlers';

interface EmojiPickerProperties {
  readonly translate: Translate;
  readonly posX: number;
  readonly posY: number;
  readonly onKeyPress: () => void;
  readonly resetActionMenuStates: () => void;
  readonly wrapperRef: RefObject<HTMLDivElement | null>;
  readonly handleReactionClick: (emoji: string) => void;
}

export const EmojiPicker: FunctionComponent<EmojiPickerProperties> = properties => {
  const {translate, posX, posY, onKeyPress, resetActionMenuStates, wrapperRef, handleReactionClick} = properties;
  const emojiRef = useRef<HTMLDivElement>(null);
  useClickOutside(emojiRef, resetActionMenuStates, wrapperRef);
  const [style, setStyle] = useState<object>({
    left: 0,
    top: 0,
    opacity: 0,
    width: '0px',
    position: 'absolute',
  });
  let isKeyboardEvent = false;

  useEffect(() => {
    const mainElement = emojiRef.current;
    function updateSize(): void {
      const emojiPickerWidth = 350;
      const reactionMenuOpenerButtonHeight = 40;
      const left = mainElement !== null ? posX - emojiPickerWidth : null;
      const top = Math.max(
        mainElement !== null && window.innerHeight - posY < mainElement.clientHeight
          ? posY - mainElement.offsetHeight + reactionMenuOpenerButtonHeight
          : posY,
        0,
      );
      const style = {
        left,
        top,
        width: 'auto',
        opacity: 1,
        position: 'absolute',
      };
      setStyle(style);
    }
    window.addEventListener('resize', updateSize);
    updateSize();
    return () => {
      return window.removeEventListener('resize', updateSize);
    };
  }, [posX, posY]);

  function onEmojiClick(emojiPickerSelection: EmojiPickerSelection): void {
    localStorage.setItem('activeSkinTone', emojiPickerSelection.activeSkinTone);

    handleReactionClick(emojiPickerSelection.emoji);

    if (isKeyboardEvent) {
      // keyboard event still retains emoji button focus
      onKeyPress();
    } else {
      // click event will close the picker and reset active states
      resetActionMenuStates();
    }
  }

  function getSkinTone(): SkinTones {
    const currentSkinTone = localStorage.getItem('activeSkinTone');
    const skinTone =
      currentSkinTone !== null && currentSkinTone.length > 0 ? (currentSkinTone as SkinTones) : SkinTones.NEUTRAL;
    return skinTone;
  }
  return (
    <>
      {createPortal(
        // eslint-disable-next-line jsx-a11y/no-static-element-interactions
        <div
          className="overlay"
          onKeyDown={event => {
            // prevent emoji picker up/down arrow key to naviage between messages in background
            event.stopPropagation();
            if (isEscapeKey(event)) {
              onKeyPress();
            }
            if (isEnterKey(event)) {
              isKeyboardEvent = true;
            }
          }}
        >
          <IgnoreOutsideClickWrapper
            ref={emojiRef}
            style={{maxHeight: window.innerHeight, ...style}}
            role="dialog"
            data-uie-name="emoji-picker-dialog"
            // stop propagation to prevent emoji picker search input from losing focus
            // due to message element's handleFocus
            onClick={event => {
              event.stopPropagation();
            }}
          >
            <EmojiPickerAdapter
              onEmojiClick={onEmojiClick}
              searchPlaceholder={translate('accessibility.emojiPickerSearchPlaceholder')}
              defaultSkinTone={getSkinTone()}
            />
          </IgnoreOutsideClickWrapper>
        </div>,
        document.body,
      )}
    </>
  );
};
