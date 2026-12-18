/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */
import '@testing-library/jest-dom/vitest';
import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {translate as translateForRootContext} from '../../util/localizerUtil/translate';

import '../../../../test/vitest/reactCleanupTestSetup';
import './../../../../test/vitest/reactActTestSetup';

import {afterEach, describe, expect, it, vi} from 'vitest';

import {act, render, screen} from '@testing-library/react';

import userEvent from '@testing-library/user-event';
import ko from 'knockout';
import {container} from 'tsyringe';

import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../util/test/translateForTest';
import {ConversationState} from '../../repositories/conversation/conversationState';
import {Conversation} from '../../repositories/entity/conversation';

import {
  connectionQualityFeatureToggleName,
  sendCallLogsFeatureToggleName,
} from '../../featureToggles/startupFeatureToggleNames';
import {
  connectionQualityFeatureToggleStorageKey,
  createStartupFeatureTogglesFromLocationSearch,
} from '../../featureToggles/startupFeatureToggles';

import {ConfigToolbar} from './configToolbar';
import {openDebugToolbar} from './debugToolbarEvents';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

describe('ConfigToolbar', () => {
  afterEach(() => {
    localStorage.removeItem(connectionQualityFeatureToggleStorageKey);
  });

  it.each([false, true])('persists connection quality when toggling from enabled=%s', async enabled => {
    localStorage.setItem('calling-network-stats-show-on-tiles', 'true');
    localStorage.setItem(connectionQualityFeatureToggleStorageKey, String(enabled));
    const navigateTo = vi.fn();
    const rootContextValue = createRootContextValueForTest({
      translate: translateForTest,
      isFeatureToggleEnabled: () => {
        return enabled;
      },
    });
    const wrapper = createRootProviderWrapperForTest({
      ...rootContextValue,
      applicationNavigation: {
        currentPathname: '/app',
        currentSearch: enabled ? '?enabled-features=connection-quality' : '',
        currentHash: '#preferences',
        navigateTo,
      },
    });
    render(<ThemeProvider>{wrapper({children: <ConfigToolbar />})}</ThemeProvider>);
    act(() => {
      openDebugToolbar();
    });
    await userEvent.click(screen.getByRole('checkbox', {name: connectionQualityFeatureToggleName}));
    expect(navigateTo).toHaveBeenCalledWith(
      enabled ? '/app?enabled-features=#preferences' : '/app?enabled-features=connection-quality#preferences',
    );
    expect(localStorage.getItem(connectionQualityFeatureToggleStorageKey)).toBe(String(!enabled));
    expect(localStorage.getItem('calling-network-stats-show-on-tiles')).toBe(String(!enabled));
    // A fresh start without feature URL parameters restores the user's selection.
    expect(
      createStartupFeatureTogglesFromLocationSearch('').isFeatureToggleEnabled(connectionQualityFeatureToggleName),
    ).toBe(!enabled);
    expect(
      createStartupFeatureTogglesFromLocationSearch('?enabled-features=send-call-logs').isFeatureToggleEnabled(
        connectionQualityFeatureToggleName,
      ),
    ).toBe(!enabled);
  });

  it('can resume dropping MLS events after navigating away from the targeted conversation', async () => {
    const originalWire = window.wire;
    const conversationState = container.resolve(ConversationState);
    const previousConversation = conversationState.activeConversation();
    const conversation = new Conversation('mls-id', 'example.com', CONVERSATION_PROTOCOL.MLS, translateForTest);
    conversation.groupId = 'mls-group';
    const ignoredMLSConversation = ko.observable<QualifiedId>();
    const setIgnoreIncomingMLS = vi.fn((enabled: boolean) => {
      ignoredMLSConversation(enabled ? conversation.qualifiedId : undefined);
    });
    window.wire = {
      ...originalWire,
      app: {
        debug: {
          ignoredMLSConversation,
          setIgnoreIncomingMLS,
          canIgnoreIncomingMLS: () => {
            return conversationState.activeConversation() === conversation;
          },
          isGzippingEnabled: () => {
            return false;
          },
          isEnabledAvsDebugger: () => {
            return false;
          },
          isEnabledAvsStagingSFT: () => {
            return false;
          },
          isPerformancePanelEnabled: () => {
            return false;
          },
        },
      },
    } as unknown as typeof window.wire;

    try {
      conversationState.activeConversation(undefined);
      render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <ConfigToolbar />})}</ThemeProvider>, {
        wrapper: rootProviderWrapper,
      });
      act(() => {
        openDebugToolbar();
      });
      expect(screen.getByRole('button', {name: 'Drop Incoming MLS Events'})).toBeDisabled();
      act(() => {
        conversationState.activeConversation(conversation);
      });
      await userEvent.click(screen.getByRole('button', {name: 'Drop Incoming MLS Events'}));
      expect(setIgnoreIncomingMLS).toHaveBeenLastCalledWith(true);
      expect(screen.getByRole('status')).toHaveTextContent('mls-id@example.com');

      act(() => {
        conversationState.activeConversation(undefined);
      });
      await userEvent.click(screen.getByRole('button', {name: 'Resume Incoming MLS Events'}));
      expect(setIgnoreIncomingMLS).toHaveBeenLastCalledWith(false);
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByRole('button', {name: 'Drop Incoming MLS Events'})).toBeDisabled();
    } finally {
      window.wire = originalWire;
      act(() => {
        conversationState.activeConversation(previousConversation);
      });
    }
  });

  it('opens the developer menu when requested', () => {
    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <ConfigToolbar />})}</ThemeProvider>, {
      wrapper: rootProviderWrapper,
    });

    expect(screen.queryByRole('heading', {name: 'Developer Menu'})).not.toBeInTheDocument();

    act(() => {
      return openDebugToolbar();
    });

    expect(screen.getByRole('heading', {name: 'Developer Menu'})).toBeInTheDocument();
  });

  it.each([false, true])('toggles sending call logs from enabled=%s', async enabled => {
    const navigateTo = vi.fn();
    const rootContextValue = createRootContextValueForTest({
      translate: translateForTest,
      isFeatureToggleEnabled: () => {
        return enabled;
      },
    });
    const wrapper = createRootProviderWrapperForTest({
      ...rootContextValue,
      applicationNavigation: {
        currentPathname: '/app',
        currentSearch: enabled ? '?enabled-features=send-call-logs' : '',
        currentHash: '#preferences',
        navigateTo,
      },
    });
    render(<ThemeProvider>{wrapper({children: <ConfigToolbar />})}</ThemeProvider>);
    act(() => {
      openDebugToolbar();
    });
    await userEvent.click(screen.getByRole('checkbox', {name: sendCallLogsFeatureToggleName}));
    expect(navigateTo).toHaveBeenCalledWith(
      enabled ? '/app?enabled-features=#preferences' : '/app?enabled-features=send-call-logs#preferences',
    );
  });
});
