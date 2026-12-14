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

import {
  type FocusEvent,
  type FunctionComponent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';
import {Popover} from 'react-aria-components';
import {Maybe, maybe} from 'true-myth';

import {
  getMeetingsSidebarPeekRowKey,
  getMeetingsSidebarPeekText,
} from './meetingsSidebarPeek/getMeetingsSidebarPeekText';
import {MeetingsSidebarPeek} from './meetingsSidebarPeek/meetingsSidebarPeek';
import {peekFallbackWidth, peekPopoverOverlayStyles} from './meetingsSidebarPeek/meetingsSidebarPeek.styles';
import type {MeetingsSidebarPeekText} from './meetingsSidebarPeek/meetingsSidebarPeek.types';
import {useMeetingsSidebarPeekHover} from './meetingsSidebarPeek/useMeetingsSidebarPeekHover';
import {getMeetingsSidebarTabText} from './meetingsSidebarTab/getMeetingsSidebarTabText';
import {MeetingsSidebarTab} from './meetingsSidebarTab/meetingsSidebarTab';

import {useMeetingPrepModal} from '../../../../../components/meeting/meetingPrep/useMeetingPrepModal';
import {useMeetingsSidebarStatus} from '../../../../../components/meeting/meetingsSidebarStatus/useMeetingsSidebarStatus';
import {useMeetingStore} from '../../../../../components/meeting/meetingStore/meetingStoreProvider';
import type {MeetingInstance} from '../../../../../components/meeting/types/meetingInstance';
import {getOverlayPortalContainer} from '../../../../../uiKit/utils/overlayPortal';
import {useApplicationContext} from '../../../../rootProvider';
import {SidebarTabs} from '../useSidebarStore';

/** Id of the conversation list column the peek lines up with. */
const conversationListId = 'conversations';
const peekFallbackOffset = 8;
/** Narrower than this, the conversation list is collapsed and the peek keeps its own width. */
const peekMinimumWidth = 240;

interface PeekPlacement {
  readonly offset: number;
  readonly width: string;
}

const fallbackPeekPlacement: PeekPlacement = {offset: peekFallbackOffset, width: peekFallbackWidth};

/** Lines the peek up with the conversation list column: same left edge, same width. */
const getPeekPlacement = (tab: HTMLElement): PeekPlacement => {
  const list = tab.ownerDocument.getElementById(conversationListId);

  if (isNullOrUndefined(list)) {
    return fallbackPeekPlacement;
  }

  const listBounds = list.getBoundingClientRect();

  if (listBounds.width < peekMinimumWidth) {
    return fallbackPeekPlacement;
  }

  return {offset: listBounds.left - tab.getBoundingClientRect().right, width: `${listBounds.width}px`};
};

type MeetingsConversationTabProps = {
  conversationTabIndex: number;
  isActive: boolean;
  onChangeTab: (tab: SidebarTabs) => void;
};

const hasModifier = (event: KeyboardEvent<HTMLElement>): boolean => {
  return event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
};

export const MeetingsConversationTab: FunctionComponent<MeetingsConversationTabProps> = ({
  conversationTabIndex,
  isActive,
  onChangeTab,
}: MeetingsConversationTabProps) => {
  const {clock, fireAndForgetInvoker, mainViewModel, translate} = useApplicationContext();
  const loadMeetings = useMeetingStore(state => {
    return state.loadMeetings;
  });
  const isLoading = useMeetingStore(state => {
    return state.isLoading;
  });
  const meetingSeries = useMeetingStore(state => {
    return state.meetingSeries;
  });
  const hasMeetingsLoadError = useMeetingStore(state => {
    return state.hasLoadError;
  });
  const peekHover = useMeetingsSidebarPeekHover(clock);
  const isPeekOpen = peekHover.opening !== 'closed' && !isActive;
  const {status, peek, hasLoadError} = useMeetingsSidebarStatus(
    {
      clock,
      meetingSeries,
      hasLoadError: hasMeetingsLoadError,
      calls: mainViewModel.calling.callState.calls,
    },
    isPeekOpen,
  );
  const tabRef = useRef<HTMLButtonElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  const firstPeekControlRef = useRef<HTMLButtonElement>(null);
  const isFocusInPeekRef = useRef(false);
  const [peekPlacement, setPeekPlacement] = useState<PeekPlacement>(fallbackPeekPlacement);
  const peekId = useId();
  const peekText = useMemo((): MeetingsSidebarPeekText => {
    return getMeetingsSidebarPeekText({selection: peek, hasLoadError, isLoading}, translate);
  }, [hasLoadError, isLoading, peek, translate]);
  const instancesByRowKey = useMemo((): ReadonlyMap<string, MeetingInstance> => {
    return new Map(
      peek.rows.map(model => {
        return [getMeetingsSidebarPeekRowKey(model), model.meetingInstance];
      }),
    );
  }, [peek.rows]);
  const portalContainer = useMemo((): HTMLElement | undefined => {
    return isPeekOpen ? getOverlayPortalContainer() : undefined;
  }, [isPeekOpen]);
  const {close: closePeek} = peekHover;

  useEffect((): void => {
    if (isActive) {
      closePeek();
    }
  }, [closePeek, isActive]);

  useEffect((): void => {
    if (isPeekOpen && peekHover.opening === 'keyboard') {
      firstPeekControlRef.current?.focus();
    }
  }, [isPeekOpen, peekHover.opening]);

  useLayoutEffect((): void => {
    const tab = tabRef.current;

    if (isPeekOpen && !isNullOrUndefined(tab)) {
      setPeekPlacement(getPeekPlacement(tab));
    }
  }, [isPeekOpen]);

  useLayoutEffect((): void => {
    if (!isPeekOpen) {
      isFocusInPeekRef.current = false;
      return;
    }

    const region = regionRef.current;

    if (isNullOrUndefined(region) || !isFocusInPeekRef.current) {
      return;
    }

    if (region.ownerDocument.activeElement === region.ownerDocument.body) {
      firstPeekControlRef.current?.focus();
    }
  }, [isPeekOpen, peekText]);

  useEffect((): void | (() => void) => {
    const tab = tabRef.current;

    if (!isPeekOpen || isNullOrUndefined(tab)) {
      return undefined;
    }

    const ownerDocument = tab.ownerDocument;
    const ownerWindow = ownerDocument.defaultView;
    const closeOnOutsidePointerDown = (event: globalThis.PointerEvent): void => {
      const target = event.target;
      const isInside =
        target instanceof Node && (tab.contains(target) || (regionRef.current?.contains(target) ?? false));

      if (!isInside) {
        closePeek();
      }
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closePeek();
      }
    };
    const leaveFromFirstControl = (event: globalThis.KeyboardEvent): void => {
      const isOnFirstStop = event.target === firstPeekControlRef.current || event.target === regionRef.current;

      if (event.key === 'Tab' && event.shiftKey && isOnFirstStop) {
        event.preventDefault();
        event.stopPropagation();
        closePeek();
        tab.focus();
      }
    };

    ownerDocument.addEventListener('pointerdown', closeOnOutsidePointerDown, true);
    ownerDocument.addEventListener('keydown', closeOnEscape);
    ownerWindow?.addEventListener('keydown', leaveFromFirstControl, true);

    return (): void => {
      ownerDocument.removeEventListener('pointerdown', closeOnOutsidePointerDown, true);
      ownerDocument.removeEventListener('keydown', closeOnEscape);
      ownerWindow?.removeEventListener('keydown', leaveFromFirstControl, true);
    };
  }, [closePeek, isPeekOpen]);

  const closePeekAndFocusTab = (): void => {
    closePeek();
    tabRef.current?.focus();
  };

  const openMeetings = (): void => {
    closePeek();
    onChangeTab(SidebarTabs.MEETINGS);

    if (!isActive) {
      fireAndForgetInvoker.fireAndForget(loadMeetings);
    }
  };

  const joinMeeting = (rowKey: string): void => {
    const meetingInstance = Maybe.of(instancesByRowKey.get(rowKey));

    closePeek();

    if (maybe.isNothing(meetingInstance)) {
      return;
    }

    const {meetingSeries, start, end} = meetingInstance.value;

    useMeetingPrepModal.getState().open({
      meetingTitle: meetingSeries.title,
      meetingStartTime: start.toISOString(),
      meetingEndTime: end.toISOString(),
      qualifiedOrganizerId: meetingSeries.qualified_creator,
      qualifiedMeetingId: meetingSeries.qualified_id,
      qualifiedConversationId: meetingSeries.qualified_conversation,
    });
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (isActive || hasModifier(event)) {
      return;
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      peekHover.openWithKeyboard();
    }
  };

  const onTabPointerEnter = (event: PointerEvent<HTMLElement>): void => {
    if (!isActive) {
      peekHover.onPointerEnter(event);
    }
  };

  const onPeekKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePeekAndFocusTab();
    }
  };

  return (
    <>
      <MeetingsSidebarTab
        ref={tabRef}
        text={getMeetingsSidebarTabText(status, translate)}
        isActive={isActive}
        conversationTabIndex={conversationTabIndex}
        peek={isActive ? Maybe.nothing() : Maybe.just({id: peekId, isOpen: isPeekOpen})}
        onOpen={openMeetings}
        onKeyDown={onTabKeyDown}
        onPointerEnter={onTabPointerEnter}
        onPointerLeave={peekHover.onPointerLeave}
      />
      <Popover
        key={peekHover.opening}
        triggerRef={tabRef}
        isOpen={isPeekOpen}
        onOpenChange={isOpen => {
          if (!isOpen) {
            closePeek();
          }
        }}
        isNonModal
        placement="right top"
        offset={peekPlacement.offset}
        style={{...peekPopoverOverlayStyles, width: peekPlacement.width}}
        UNSTABLE_portalContainer={portalContainer}
      >
        <div
          role="presentation"
          onPointerEnter={peekHover.onPointerEnter}
          onPointerLeave={peekHover.onPointerLeave}
          onKeyDown={onPeekKeyDown}
          onFocus={() => {
            isFocusInPeekRef.current = true;
          }}
          onBlur={(event: FocusEvent<HTMLDivElement>) => {
            const nextFocus = event.relatedTarget;

            isFocusInPeekRef.current = !isNullOrUndefined(nextFocus) && event.currentTarget.contains(nextFocus);
          }}
        >
          <MeetingsSidebarPeek
            id={peekId}
            text={peekText}
            regionRef={regionRef}
            firstControlRef={firstPeekControlRef}
            onOpenMeetings={openMeetings}
            onRefresh={() => {
              fireAndForgetInvoker.fireAndForget(loadMeetings);
            }}
            onJoin={joinMeeting}
          />
        </div>
      </Popover>
    </>
  );
};
