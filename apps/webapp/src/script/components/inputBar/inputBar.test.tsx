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
import '@testing-library/jest-dom/vitest';
import '../../../../test/vitest/testIdAttributeTestSetup';
import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';
import '../../../../test/vitest/reactActTestSetup';

import {act, cleanup, fireEvent, render, waitFor, type RenderResult} from '@testing-library/react';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {CONVERSATION_CELLS_STATE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {FEATURE_STATUS} from '../../apiClient/team/feature/featureList.types';

import {FileWithPreview} from '../conversation/useFilesUploadState/useFilesUploadState';
import '../../../../test/runnerFixtures/inputBar.mocks';
import {InputBar} from './inputBar';
import {AssetRepository} from '../../repositories/assets/assetRepository';
import {CellsRepository} from '../../repositories/cells/cellsRepository';
import {ConversationRepository} from '../../repositories/conversation/conversationRepository';
import {MessageRepository} from '../../repositories/conversation/messageRepository';
import {Conversation} from '../../repositories/entity/conversation';
import {User} from '../../repositories/entity/user/user';
import {EventRepository} from '../../repositories/event/eventRepository';
import {PropertiesRepository} from '../../repositories/properties/propertiesRepository';
import {PropertiesService} from '../../repositories/properties/propertiesService';
import {SearchRepository} from '../../repositories/search/searchRepository';
import {SelfService} from '../../repositories/self/selfService';
import {StorageRepository} from '../../repositories/storage/storageRepository';
import {TeamState} from '../../repositories/team/teamState';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';

import {Config} from '../../config';
import {
  disableMessagePreprocessingFeatureToggleName,
  pendingOfflineMessagesFeatureToggleName,
} from '../../featureToggles/startupFeatureToggleNames';
import {StatusType} from '../../message/statusType';
import {ContentMessage} from '../../repositories/entity/message/contentMessage';
import {Text} from '../../repositories/entity/message/text';
import {useNoInternetState} from '../../viewModel/warningsContainer/noInternetState';
import {translate} from '../../util/localizerUtil/translate';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {createUuid} from '../../util/uuid';

import {TestFactory} from '../../../../test/helper/testFactory';
import {translateForTest} from '../../util/test/translateForTest';

const testFactory = new TestFactory();
const defaultConfig = {
  ...Config.getConfig(),
  ALLOWED_IMAGE_TYPES: [] as unknown as ReturnType<typeof Config.getConfig>['ALLOWED_IMAGE_TYPES'],
  FEATURE: {
    ...Config.getConfig().FEATURE,
    ALLOWED_FILE_UPLOAD_EXTENSIONS: ['*'],
    ENABLE_CELLS: true,
  },
};

let eventRepository: EventRepository;
let getConfigSpy: Mock<typeof Config.getConfig>;
let searchRepository: SearchRepository;
let storageRepository: StorageRepository;

type RenderInputBarResult = ReturnType<typeof render> & {
  readonly fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
};

describe('InputBar', () => {
  afterAll(() => {
    vi.restoreAllMocks();
    testFactory.dispose();
  });

  beforeAll(async () => {
    eventRepository = await testFactory.exposeEventActors();

    searchRepository = await testFactory.exposeSearchActors();

    storageRepository = await testFactory.exposeStorageActors();

    getConfigSpy = vi.spyOn(Config, 'getConfig').mockReturnValue(defaultConfig);
  });

  let propertiesRepository: PropertiesRepository;
  type GetDefaultPropsResult = {
    assetRepository: AssetRepository;
    conversation: Conversation;
    cellsRepository: CellsRepository;
    files: FileWithPreview[];
    conversationRepository: ConversationRepository;
    eventRepository: EventRepository;
    messageRepository: MessageRepository;
    openGiphy: Mock;
    propertiesRepository: PropertiesRepository;
    searchRepository: SearchRepository;
    storageRepository: StorageRepository;
    isCellsEnabled: boolean;
    teamState: TeamState;
    selfUser: User;
    onShiftTab: Mock;
    uploadDroppedFiles: Mock;
    uploadImages: Mock;
    uploadPastedFiles: Mock;
    uploadFiles: Mock;
    onCellImageUpload: Mock;
    onCellAssetUpload: Mock;
  };
  const getDefaultProps = (): GetDefaultPropsResult => {
    return {
      assetRepository: new AssetRepository(),
      conversation: new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
      cellsRepository: new CellsRepository(),
      files: [] as FileWithPreview[],
      conversationRepository: {
        sendTypingStart: vi.fn(),
        sendTypingStop: vi.fn(),
      } as unknown as ConversationRepository,
      eventRepository,
      messageRepository: {
        startEditing: vi.fn().mockResolvedValue(undefined),
        stopEditing: vi.fn().mockResolvedValue(undefined),
      } as unknown as MessageRepository,
      openGiphy: vi.fn(),
      propertiesRepository,
      searchRepository,
      storageRepository,
      isCellsEnabled: false,
      teamState: new TeamState(),
      selfUser: new User('id', '', translateForTest),
      onShiftTab: vi.fn(),
      uploadDroppedFiles: vi.fn(),
      uploadImages: vi.fn(),
      uploadPastedFiles: vi.fn(),
      uploadFiles: vi.fn(),
      onCellImageUpload: vi.fn(),
      onCellAssetUpload: vi.fn(),
    };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    const propertiesService = new PropertiesService();
    const selfService = new SelfService();
    propertiesRepository = new PropertiesRepository(
      propertiesService,
      selfService,
      translate,
      createExecutingFireAndForgetInvokerForTest(),
    );
  });

  afterEach(async () => {
    cleanup();
    getConfigSpy.mockReturnValue(defaultConfig);
    vi.clearAllMocks();
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });
    vi.useRealTimers();
  });

  const testMessage = 'text';
  const pngFile = new File(['(⌐□_□)'], 'wire-example-image.png', {type: 'image/png'});

  function renderInputBar(properties: ReturnType<typeof getDefaultProps>): RenderInputBarResult {
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({fireAndForgetInvoker, translate: translateForTest}),
    );
    const renderedInputBar = render(
      <ThemeProvider>{rootProviderWrapper({children: <InputBar {...properties} />})}</ThemeProvider>,
    );

    return {...renderedInputBar, fireAndForgetInvoker};
  }

  it('hides cells upload buttons for viewers', () => {
    const props = getDefaultProps();
    props.isCellsEnabled = true;
    props.teamState.teamFeatures({cells: {status: FEATURE_STATUS.ENABLED}});
    props.conversation.teamId = 'conversation-team';
    props.conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    props.selfUser.teamId = 'guest-team';

    const {container} = renderInputBar(props);

    expect(container.querySelector('[data-uie-name="do-share-image"]')).not.toBeInTheDocument();
    expect(container.querySelector('[data-uie-name="do-share-file"]')).not.toBeInTheDocument();
  });

  it('shows cells upload buttons for editors', () => {
    const props = getDefaultProps();
    props.isCellsEnabled = true;
    props.teamState.teamFeatures({cells: {status: FEATURE_STATUS.ENABLED}});
    props.conversation.teamId = 'conversation-team';
    props.conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    props.selfUser.teamId = 'conversation-team';

    const {container} = renderInputBar(props);

    expect(container.querySelector('[data-uie-name="do-share-image"]')).toBeInTheDocument();
    expect(container.querySelector('[data-uie-name="do-share-file"]')).toBeInTheDocument();
  });

  it('hides Cells upload buttons when the team feature is disabled and restores them when enabled', () => {
    const props = getDefaultProps();
    props.isCellsEnabled = true;
    props.teamState.teamFeatures({cells: {status: FEATURE_STATUS.DISABLED}});
    props.conversation.teamId = 'conversation-team';
    props.conversation.cellsState(CONVERSATION_CELLS_STATE.READY);
    props.selfUser.teamId = 'conversation-team';

    const {container} = renderInputBar(props);

    expect(container.querySelector('[data-uie-name="do-share-image"]')).not.toBeInTheDocument();
    expect(container.querySelector('[data-uie-name="do-share-file"]')).not.toBeInTheDocument();

    act(() => {
      props.teamState.teamFeatures({cells: {status: FEATURE_STATUS.ENABLED}});
    });

    expect(container.querySelector('[data-uie-name="do-share-image"]')).toBeInTheDocument();
    expect(container.querySelector('[data-uie-name="do-share-file"]')).toBeInTheDocument();
  });

  it('has passed value', async () => {
    const props = getDefaultProps();
    const {getByTestId} = renderInputBar(props);

    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });
    const inputBar = getByTestId('input-message');

    expect(inputBar).not.toBeNull();

    await act(async () => {
      fireEvent.input(inputBar, {data: testMessage});
      await vi.runOnlyPendingTimersAsync();
    });

    expect(inputBar.textContent).toBe(testMessage);
  });

  it('hides markdown formatting controls when message preprocessing is disabled', () => {
    getConfigSpy.mockReturnValue({
      ...defaultConfig,
      FEATURE: {...defaultConfig.FEATURE, ENABLE_MESSAGE_FORMAT_BUTTONS: true},
    });

    const renderWithMessagePreprocessingDisabled = (isDisabled: boolean): RenderResult => {
      const featureToggleRootContextValue = createRootContextValueForTest({
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        isFeatureToggleEnabled: (featureToggleName: string) => {
          return featureToggleName === disableMessagePreprocessingFeatureToggleName && isDisabled;
        },
        translate: translateForTest,
      });
      const featureToggleRootProviderWrapper = createRootProviderWrapperForTest(featureToggleRootContextValue);

      return render(
        <ThemeProvider>
          {featureToggleRootProviderWrapper({children: <InputBar {...getDefaultProps()} />})}
        </ThemeProvider>,
      );
    };

    const preprocessingEnabled = renderWithMessagePreprocessingDisabled(false);
    expect(preprocessingEnabled.container.querySelector('[data-uie-name="format-text"]')).not.toBeNull();
    preprocessingEnabled.unmount();

    const preprocessingDisabled = renderWithMessagePreprocessingDisabled(true);
    expect(preprocessingDisabled.container.querySelector('[data-uie-name="format-text"]')).toBeNull();
  });

  it.skip('typing request is sent if the typing indicator mode is enabled and user is typing', async () => {
    const props = getDefaultProps();
    const {getByTestId, container} = renderInputBar(props);
    const inputBar = getByTestId('input-message');

    fireEvent.keyDown(container, {key: 'Enter', code: 'Enter'});
    act(() => {
      fireEvent.input(inputBar, {data: testMessage});
      fireEvent.keyPress(inputBar, {key: 'Enter', code: 'Enter'});
    });

    await waitFor(() => {
      expect(inputBar.textContent).toBe(testMessage);
    });

    const property = PropertiesRepository.CONFIG.WIRE_TYPING_INDICATOR_MODE;
    const defaultValue = property.defaultValue;

    expect(propertiesRepository.typingIndicatorMode()).toBe(defaultValue);
    expect(props.conversationRepository.sendTypingStart).toHaveBeenCalledTimes(1);
  });

  it('typing request is not sent when user is typing but the typing indicator mode is disabled', async () => {
    const props = getDefaultProps();
    const {getByTestId} = renderInputBar(props);
    const inputBar = getByTestId('input-message');
    const property = PropertiesRepository.CONFIG.WIRE_TYPING_INDICATOR_MODE;
    const defaultValue = property.defaultValue;

    act(() => {
      propertiesRepository.setProperty(property.key, !defaultValue);
    });
    expect(propertiesRepository.typingIndicatorMode()).not.toBe(defaultValue);

    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });
    await act(async () => {
      fireEvent.input(inputBar, {data: testMessage});
      await vi.runOnlyPendingTimersAsync();
    });

    expect(inputBar.textContent).toBe(testMessage);
    expect(props.conversationRepository.sendTypingStart).not.toHaveBeenCalled();
    expect(props.conversationRepository.sendTypingStop).not.toHaveBeenCalled();
  });

  it('has pasted image', async () => {
    const props = getDefaultProps();
    const {getByTestId, queryByTestId, fireAndForgetInvoker} = renderInputBar(props);
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    const textArea = getByTestId('input-message');

    expect(textArea).not.toBeNull();
    expect(queryByTestId('pasted-file-controls')).toBeNull();

    fireEvent.paste(document, {
      clipboardData: {
        files: [pngFile],
        types: ['image/png'],
      },
    });

    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    const pastedFileControls = getByTestId('pasted-file-controls');
    expect(pastedFileControls).toBeDefined();
  });

  describe('editing the last message with arrow up', () => {
    const createLastMessage = (status: StatusType, selfUser: User): ContentMessage => {
      const message = new ContentMessage(createUuid(), translateForTest);
      selfUser.isMe = true;
      message.user(selfUser);
      message.status(status);
      message.assets.push(new Text(createUuid(), 'hello'));
      return message;
    };

    const pressArrowUp = async (
      props: ReturnType<typeof getDefaultProps>,
      isOutboxEnabled: boolean,
    ): Promise<boolean> => {
      const wrapper = createRootProviderWrapperForTest(
        createRootContextValueForTest({
          translate: translateForTest,
          isFeatureToggleEnabled: featureName => {
            return isOutboxEnabled && featureName === pendingOfflineMessagesFeatureToggleName;
          },
        }),
      );
      const {getByTestId, container} = render(
        <ThemeProvider>{wrapper({children: <InputBar {...props} />})}</ThemeProvider>,
      );
      await act(async () => {
        await vi.runOnlyPendingTimersAsync();
      });
      await act(async () => {
        fireEvent.keyDown(getByTestId('input-message'), {key: 'ArrowUp', keyCode: 38});
      });
      return container.querySelector('.conversation-input-bar__input--editing') !== null;
    };

    afterEach(() => {
      cleanup();
      useNoInternetState.setState({hasNoInternet: false});
    });

    it('starts editing a sent message while online', async () => {
      const props = getDefaultProps();
      vi.spyOn(props.conversation, 'getLastEditableMessage').mockReturnValue(
        createLastMessage(StatusType.SENT, props.selfUser) as never,
      );

      await expect(pressArrowUp(props, true)).resolves.toBe(true);
    });

    it('does not start editing a sent message while offline', async () => {
      useNoInternetState.setState({hasNoInternet: true});
      const props = getDefaultProps();
      vi.spyOn(props.conversation, 'getLastEditableMessage').mockReturnValue(
        createLastMessage(StatusType.SENT, props.selfUser) as never,
      );

      await expect(pressArrowUp(props, true)).resolves.toBe(false);
    });

    it('starts editing a pending message while offline', async () => {
      useNoInternetState.setState({hasNoInternet: true});
      const props = getDefaultProps();
      vi.spyOn(props.conversation, 'getLastEditableMessage').mockReturnValue(
        createLastMessage(StatusType.SENDING, props.selfUser) as never,
      );

      await expect(pressArrowUp(props, true)).resolves.toBe(true);
    });

    it('starts editing a failed message while offline', async () => {
      useNoInternetState.setState({hasNoInternet: true});
      const props = getDefaultProps();
      vi.spyOn(props.conversation, 'getLastEditableMessage').mockReturnValue(
        createLastMessage(StatusType.FAILED, props.selfUser) as never,
      );

      await expect(pressArrowUp(props, true)).resolves.toBe(true);
    });

    it('starts editing a sent message while offline with the toggle off', async () => {
      useNoInternetState.setState({hasNoInternet: true});
      const props = getDefaultProps();
      vi.spyOn(props.conversation, 'getLastEditableMessage').mockReturnValue(
        createLastMessage(StatusType.SENT, props.selfUser) as never,
      );

      await expect(pressArrowUp(props, false)).resolves.toBe(true);
    });
  });
});
