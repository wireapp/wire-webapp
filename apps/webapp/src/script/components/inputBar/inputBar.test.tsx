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

import {act, cleanup, fireEvent, render, waitFor, type RenderResult} from '@testing-library/react';
import {clearAllMocks, fn, restoreAllMocks, spyOn} from '@vitest/spy';
import type {Mock} from '@vitest/spy';

import {CONVERSATION_CELLS_STATE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {FEATURE_STATUS} from '../../apiClient/team/feature/featureList.types';

import {FileWithPreview} from '../conversation/useFilesUploadState/useFilesUploadState';
import '../../../../test/helper/moduleMocks/inputBar.mocks';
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
import {withThemeAndRootContext} from '../../auth/util/test/testUtil';
import {Config} from '../../config';
import {disableMessagePreprocessingFeatureToggleName} from '../../featureToggles/startupFeatureToggleNames';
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

type TestTimerApi = Pick<
  typeof jest,
  'runOnlyPendingTimers' | 'runOnlyPendingTimersAsync' | 'useFakeTimers' | 'useRealTimers'
>;
type RenderInputBarResult = ReturnType<typeof render> & {
  readonly fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
};

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

describe('InputBar', () => {
  afterAll(() => {
    restoreAllMocks();
    testFactory.dispose();
  });

  beforeAll(async () => {
    eventRepository = await testFactory.exposeEventActors();

    searchRepository = await testFactory.exposeSearchActors();

    storageRepository = await testFactory.exposeStorageActors();

    getConfigSpy = spyOn(Config, 'getConfig').mockReturnValue(defaultConfig);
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
        sendTypingStart: fn(),
        sendTypingStop: fn(),
      } as unknown as ConversationRepository,
      eventRepository,
      messageRepository: {} as MessageRepository,
      openGiphy: fn(),
      propertiesRepository,
      searchRepository,
      storageRepository,
      isCellsEnabled: false,
      teamState: new TeamState(),
      selfUser: new User('id', '', translateForTest),
      onShiftTab: fn(),
      uploadDroppedFiles: fn(),
      uploadImages: fn(),
      uploadPastedFiles: fn(),
      uploadFiles: fn(),
      onCellImageUpload: fn(),
      onCellAssetUpload: fn(),
    };
  };

  beforeEach(() => {
    testTimerApi.useFakeTimers();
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
    clearAllMocks();
    await act(async () => {
      await testTimerApi.runOnlyPendingTimersAsync();
    });
    testTimerApi.useRealTimers();
  });

  const testMessage = 'text';
  const pngFile = new File(['(⌐□_□)'], 'wire-example-image.png', {type: 'image/png'});

  function renderInputBar(properties: ReturnType<typeof getDefaultProps>): RenderInputBarResult {
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({fireAndForgetInvoker, translate: translateForTest}),
    );
    const renderedInputBar = render(withThemeAndRootContext(<InputBar {...properties} />, rootProviderWrapper));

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
      await testTimerApi.runOnlyPendingTimersAsync();
    });
    const inputBar = getByTestId('input-message');

    expect(inputBar).not.toBeNull();

    await act(async () => {
      fireEvent.input(inputBar, {data: testMessage});
      await testTimerApi.runOnlyPendingTimersAsync();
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

      return render(withThemeAndRootContext(<InputBar {...getDefaultProps()} />, featureToggleRootProviderWrapper));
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
      await testTimerApi.runOnlyPendingTimersAsync();
    });
    await act(async () => {
      fireEvent.input(inputBar, {data: testMessage});
      await testTimerApi.runOnlyPendingTimersAsync();
    });

    expect(inputBar.textContent).toBe(testMessage);
    expect(props.conversationRepository.sendTypingStart).not.toHaveBeenCalled();
    expect(props.conversationRepository.sendTypingStop).not.toHaveBeenCalled();
  });

  it('has pasted image', async () => {
    const props = getDefaultProps();
    const {getByTestId, queryByTestId, fireAndForgetInvoker} = renderInputBar(props);
    await act(async () => {
      await testTimerApi.runOnlyPendingTimersAsync();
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
      await testTimerApi.runOnlyPendingTimersAsync();
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    const pastedFileControls = getByTestId('pasted-file-controls');
    expect(pastedFileControls).toBeDefined();
  });
});
