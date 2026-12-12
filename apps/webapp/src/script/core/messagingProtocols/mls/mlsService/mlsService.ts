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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyArray} from '@sindresorhus/is';
import {Maybe, Task, result, task} from 'true-myth';

import {
  CipherSuite as Ciphersuite,
  ClientId as CoreCryptoClientId,
  CommitBundle,
  ConversationId,
  CoreCrypto,
  Credential,
  CredentialRef,
  CredentialType,
  DecryptedMessage,
  EpochObserver,
  ExternalSender,
  GroupInfo,
  MlsTransport,
  MlsTransportError,
  KeyPackage,
  CoreCryptoContext,
  Welcome,
} from '@wireapp/core-crypto';

import {ClientMLSError, ClientMLSErrorLabel} from './clientMlsError';
import {
  BufferedMessageError,
  isCoreCryptoMLSBufferedMessageError,
  isCoreCryptoMLSConversationAlreadyExistsError,
  isMlsMessageRejectedError,
  serializeAbortReason,
  shouldMLSDecryptionErrorBeIgnored,
  UPLOAD_COMMIT_BUNDLE_ABORT_REASONS,
} from './coreCryptoMlsError';
import {getMLSDeviceStatus, isMLSDevice, MLSDeviceStatus} from './mlsDeviceStatus';

import {APIClient} from '../../../../apiClient/apiClient';
import type {
  ClaimedKeyPackages,
  MLSPublicKeyAlgorithmKeys,
  MLSPublicKeyRecord,
} from '../../../../apiClient/client/clientApi';
import type {RegisteredClient} from '../../../../apiClient/client/registeredClient';
import {
  MLSGroupOutOfSyncError,
  MLSInvalidLeafNodeIndexError,
  MLSInvalidLeafNodeSignatureError,
  MLSStaleMessageError,
} from '../../../../apiClient/conversation/conversationError';
import {SUBCONVERSATION_ID} from '../../../../apiClient/conversation/subconversation';
import {
  ConversationMLSMessageAddEvent,
  ConversationMLSWelcomeEvent,
} from '../../../../apiClient/event/conversationEvent';
import {BackendError} from '../../../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../../../apiClient/http/backendErrorLabel';
import {QualifiedId} from '../../../../apiClient/user/qualifiedId';
import {Converter} from '../../../../commons/base64/converter';
import {Decoder} from '../../../../commons/base64/decoder';
import {Encoder} from '../../../../commons/base64/encoder';
import {TypedEventEmitter} from '../../../../commons/typedEventEmitter/typedEventEmitter';
import {TimeInMillis} from '../../../../commons/util/timeUtil';
import {getLogger} from '../../../../logger/getLogger';
import {
  type AddUsersFailure,
  AddUsersFailureReasons,
  type KeyPackageClaimUser,
} from '../../../conversation/conversationService/conversationService.types';
import type {HandledEventPayload} from '../../../notification/notificationService';
import {CoreDatabase} from '../../../storage/coreDb';
import {parseFullQualifiedClientId} from '../../../util/fullyQualifiedClientIdUtils';
import {numberToHex} from '../../../util/numberToHex';
import {RecurringTaskScheduler} from '../../../util/recurringTaskScheduler/recurringTaskScheduler';
import {TaskScheduler} from '../../../util/taskScheduler/taskScheduler';
import type {User} from '../e2eIdentityService/e2eiService.types';
import {E2EIServiceInternal, getAllConversationsCallback} from '../e2eIdentityService/e2eiServiceInternal';
import {getSignatureAlgorithmForCiphersuite} from '../e2eIdentityService/helper';
import {handleMLSMessageAdd} from '../eventHandler/events/messageAdd/messageAdd';
import {handleMLSWelcomeMessage} from '../eventHandler/events/welcomeMessage/welcomeMessage';
import {BufferedMlsMessageRecoveryTracker} from '../recovery/bufferedMlsMessageRecoveryTracker';
import {MlsBufferedMessageRecoveryRequiredError} from '../recovery/mlsBufferedMessageRecoveryRequiredError';
import {ClientId, HandlePendingProposalsParams} from '../types';
import {createMLSClientId} from '../utils/mlsId';

const keyingMaterialLifetimeInDays = 30;
const keyPackageReplenishmentDivisor = 2;

type Optional<T, K extends keyof T> = Pick<Partial<T>, K> & Omit<T, K>;

interface MLSConfig {
  /** List of ciphersuites that could be used for MLS */
  ciphersuites: Ciphersuite[];
  /** preferred ciphersuite to use */
  defaultCiphersuite: Ciphersuite;
  /**
   * (milliseconds) period of time between automatic updates of the keying material (30 days by default)
   */
  keyingMaterialUpdateThreshold: number;
  /**
   * number of key packages client should upload to the server (100 by default)
   */
  nbKeyPackages: number;
  /** Resolve the current upload allowance, including time-dependent consumer policy. */
  getNbKeyPackages?: () => number;
}
type ConfiguredMLSConfig = MLSConfig & {signatureAlgorithm: MLSPublicKeyAlgorithmKeys};
export type InitClientOptions = Optional<MLSConfig, 'keyingMaterialUpdateThreshold' | 'nbKeyPackages'> & {
  skipInitIdentity?: boolean;
};

const defaultConfig = {
  keyingMaterialUpdateThreshold: TimeInMillis.DAY * keyingMaterialLifetimeInDays,
  nbKeyPackages: 100,
};

export enum MLSServiceEvents {
  NEW_EPOCH = 'newEpoch',
  MLS_CLIENT_MISMATCH = 'mlsClientMismatch',
  MLS_EVENT_DISTRIBUTED = 'mlsEventDistributed',
  KEY_MATERIAL_UPDATE_FAILURE = 'keyMaterialUpdateFailure',
  MLS_CONVERSATION_RECOVERY_REQUIRED = 'mlsConversationRecoveryRequired',
}

type Events = {
  [MLSServiceEvents.KEY_MATERIAL_UPDATE_FAILURE]: {error: unknown; groupId: string};
  [MLSServiceEvents.NEW_EPOCH]: {epoch: bigint; groupId: string};
  [MLSServiceEvents.MLS_CLIENT_MISMATCH]: void;
  [MLSServiceEvents.MLS_EVENT_DISTRIBUTED]: {
    events: any;
    time: string;
  };
  [MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED]: void;
};

const MLS_CONVERSATION_RECOVERY_KEY = 'required';
const KEY_PACKAGE_UPLOAD_BATCH_SIZE = 100;
export class MLSService extends TypedEventEmitter<Events> {
  logger = getLogger('@wireapp/core/MLSService');
  private _config?: ConfiguredMLSConfig;
  private clientInitialized = false;
  private epochObserverRegistered = false;
  private readonly textDecoder = new TextDecoder();
  private initialKeyPackageUploadDeferred = false;
  private readonly mlsTransport: MlsTransport;
  private readonly pendingProposalRetries = new Set<string>();
  private readonly keyPackageSyncs = new Map<string, Task<void, unknown>>();
  private readonly bufferedMessageRecoveryTracker = new BufferedMlsMessageRecoveryTracker();

  constructor(
    private readonly apiClient: APIClient,
    private readonly coreCryptoClient: CoreCrypto,
    private readonly coreDatabase: CoreDatabase,
    private readonly recurringTaskScheduler: RecurringTaskScheduler,
    private readonly fireAndForgetInvoker: FireAndForgetInvoker,
  ) {
    super();

    this.mlsTransport = {
      sendCommitBundle: this._uploadCommitBundle,
      prepareForTransport: historySecret => {
        return Promise.resolve(historySecret.data);
      },
    };
  }

  private async ensureEpochObserverRegistered(): Promise<void> {
    if (this.epochObserverRegistered) {
      return;
    }

    const epochObserver: EpochObserver = {
      epochChanged: async (groupId, epoch) => {
        const groupIdStr = Encoder.toBase64(groupId.copyBytes()).asString;
        this.logger.info(`Epoch changed for group ${groupIdStr}, new epoch: ${epoch}`);
        this.emit(MLSServiceEvents.NEW_EPOCH, {epoch, groupId: groupIdStr});
      },
    };

    await this.coreCryptoClient.registerEpochObserver(epochObserver);
    this.epochObserverRegistered = true;
  }

  /**
   * return true if the MLS service if configured and ready to be used
   */
  get isEnabled(): boolean {
    return this._config !== undefined && this.clientInitialized;
  }

  get config(): ConfiguredMLSConfig {
    if (this._config === undefined) {
      throw new Error('mls config is not set, did you forget to call initClient?');
    }
    return this._config;
  }

  public async hasCredential(credentialType: CredentialType): Promise<boolean> {
    const credentials = await this.coreCryptoClient.findCredentials({
      cipherSuite: this.config.defaultCiphersuite,
      credentialType,
    });
    return credentials.length > 0;
  }

  private getCredentialRef(): Task<CredentialRef, unknown> {
    const findCredentials = (credentialType: CredentialType): Task<CredentialRef[], unknown> => {
      return task.tryOrElse(
        error => {
          return error;
        },
        () => {
          return this.coreCryptoClient.findCredentials({
            cipherSuite: this.config.defaultCiphersuite,
            credentialType,
          });
        },
      );
    };

    return findCredentials(CredentialType.X509)
      .andThen(x509Credentials => {
        return x509Credentials.length > 0 ? task.resolve(x509Credentials) : findCredentials(CredentialType.Basic);
      })
      .andThen(credentials => {
        const selectedCredential = credentials.reduce<CredentialRef | undefined>((latest, credential) => {
          if (latest === undefined || credential.earliestValidity() > latest.earliestValidity()) {
            return credential;
          }
          return latest;
        }, undefined);

        return selectedCredential === undefined
          ? task.reject(new Error(`No credential found for cipher suite ${this.config.defaultCiphersuite}`))
          : task.resolve(selectedCredential);
      });
  }

  private async requireCredentialRef(): Promise<CredentialRef> {
    const credentialRef = await this.getCredentialRef();
    return credentialRef.match({
      Ok: value => {
        return Promise.resolve(value);
      },
      Err: error => {
        return Promise.reject(error);
      },
    });
  }

  private async ensureBasicCredentials(clientId: CoreCryptoClientId): Promise<void> {
    const missingCipherSuites: Ciphersuite[] = [];
    for (const cipherSuite of this.config.ciphersuites) {
      const credentials = await this.coreCryptoClient.findCredentials({
        cipherSuite,
        clientId,
        credentialType: CredentialType.Basic,
      });
      if (credentials.length === 0) {
        missingCipherSuites.push(cipherSuite);
      }
    }

    if (missingCipherSuites.length === 0) {
      return;
    }

    await this.coreCryptoClient.transaction(async context => {
      for (const cipherSuite of missingCipherSuites) {
        await context.addCredential(Credential.basic(cipherSuite, clientId));
      }
    });
  }

  private get keyPackageUploadAmount(): number {
    return this.config.getNbKeyPackages?.() ?? this.config.nbKeyPackages;
  }

  private get minRequiredKeyPackages(): number {
    return Math.floor(this.keyPackageUploadAmount / keyPackageReplenishmentDivisor);
  }

  /** Recheck after a consumer policy change, without reinitializing the MLS client. */
  public async refreshKeyPackages(clientId: string): Promise<void> {
    if (!this.isEnabled || this.initialKeyPackageUploadDeferred) {
      return;
    }
    await this.verifyRemoteMLSKeyPackagesAmount(clientId);
  }

  /**
   * Will initialize an MLS client
   * @param userId the user owning the client
   * @param client id of the client to initialize
   * @param skipInitIdentity avoid registering the client's identity to the backend (needed for e2eidentity as the identity will be uploaded and signed only when enrollment is successful)
   */
  public async initClient(
    userId: QualifiedId,
    client: RegisteredClient,
    {skipInitIdentity, ...mlsConfig}: InitClientOptions,
  ): Promise<void> {
    this.clientInitialized = false;
    // filter out undefined values from mlsConfig
    const filteredMLSConfig = Object.fromEntries(
      Object.entries(mlsConfig).filter(([, value]) => {
        return value !== undefined;
      }),
    ) as typeof mlsConfig;

    this.initialKeyPackageUploadDeferred = skipInitIdentity === true;
    const signatureAlgorithm = await getSignatureAlgorithmForCiphersuite(mlsConfig.defaultCiphersuite).match({
      Ok: value => {
        return Promise.resolve(value);
      },
      Err: error => {
        return Promise.reject(error);
      },
    });
    this._config = {
      ...defaultConfig,
      ...filteredMLSConfig,
      signatureAlgorithm,
    };

    const coreCryptoClientId = createMLSClientId(userId, client.id);
    await this.coreCryptoClient.transaction(cx => {
      return cx.mlsInit(coreCryptoClientId, this.mlsTransport);
    });
    await this.ensureEpochObserverRegistered();
    await this.ensureBasicCredentials(coreCryptoClientId);

    this.initialKeyPackageUploadDeferred =
      skipInitIdentity === true && !(await this.hasCredential(CredentialType.X509));

    try {
      const ccClientSignature = await this.getCCClientSignatureString();
      const mlsDeviceStatus = getMLSDeviceStatus(client, this.config.signatureAlgorithm, ccClientSignature);

      switch (mlsDeviceStatus) {
        case MLSDeviceStatus.REGISTERED:
          if (!this.initialKeyPackageUploadDeferred) {
            await this.verifyRemoteMLSKeyPackagesAmount(client.id);
          } else {
            this.logger.info(`Blocked initial key package upload for client ${client.id} as E2EI is enabled`);
          }
          break;
        case MLSDeviceStatus.MISMATCH:
          this.logger.error(`Client ${client.id} is registered but with a different signature`);
          this.emit(MLSServiceEvents.MLS_CLIENT_MISMATCH);
          break;
        case MLSDeviceStatus.FRESH:
          if (!this.initialKeyPackageUploadDeferred) {
            await this.uploadMLSPublicKeys(client);
            // Initial registration needs packages immediately, without triggering exhaustion recovery.
            await this.synchronizeKeyPackages(client.id, async () => {
              if (this.keyPackageUploadAmount > this.config.nbKeyPackages) {
                await this.replenishRemoteMLSKeyPackages(client.id, false);
              } else {
                const keyPackages = await this.generateKeyPackages(this.keyPackageUploadAmount);
                await this.uploadMLSKeyPackages(client.id, keyPackages);
              }
            });
          } else {
            this.logger.info(`Blocked initial key package upload for client ${client.id} as E2EI is enabled`);
          }
          break;
      }
    } catch (error: unknown) {
      this.logger.error('Error while initializing client', {error, clientId: client.id});
      throw error;
    }
    this.clientInitialized = true;
  }

  /**
   * returns true if the client has a valid MLS identity in regard of the default ciphersuite set
   * @param client the client to check
   */
  public isInitializedMLSClient = (client: RegisteredClient): boolean => {
    return isMLSDevice(client, this.config.signatureAlgorithm);
  };

  private readonly _uploadCommitBundle = async ({commit, groupInfo, welcome}: CommitBundle): Promise<void> => {
    const bundlePayload = new Uint8Array([...commit, ...groupInfo.payload, ...(welcome?.serialize() ?? [])]);

    const uploadResult = await task
      .tryOrElse(
        error => {
          return this.toMlsTransportError(error);
        },
        () => {
          return this.apiClient.api.conversation.postMlsCommitBundle(bundlePayload);
        },
      )
      .andThen(response => {
        if (response.failed_to_send !== undefined) {
          this.logger.warn('Failed to send commit bundle to backend', {failedToSend: response.failed_to_send});
          return task.reject(
            MlsTransportError.MessageRejected.new({
              reason: serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.OTHER}),
            }),
          );
        }

        const {events, time} = response;
        this.emit(MLSServiceEvents.MLS_EVENT_DISTRIBUTED, {events, time});

        return task.resolve(undefined);
      });

    return uploadResult.match({
      Ok: () => {
        return Promise.resolve();
      },
      Err: error => {
        return Promise.reject(error);
      },
    });
  };

  private toMlsTransportError(error: unknown): MlsTransportError {
    this.logger.warn('Failed to upload commit bundle', {error});

    if (error instanceof MLSInvalidLeafNodeSignatureError || error instanceof MLSInvalidLeafNodeIndexError) {
      this.logger.info('Rejecting commit bundle upload due to broken MLS conversation');
      return MlsTransportError.MessageRejected.new({
        reason: serializeAbortReason({
          message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.BROKEN_MLS_CONVERSATION,
        }),
      });
    }

    if (error instanceof BackendError && error.label === BackendErrorLabel.MLS_COMMIT_MISSING_REFERENCES) {
      return MlsTransportError.MessageRejected.new({
        reason: serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_COMMIT_MISSING_REFERENCES}),
      });
    }

    if (error instanceof MLSStaleMessageError) {
      this.logger.info('Rejecting commit bundle upload due to stale MLS message');
      return MlsTransportError.MessageRejected.new({
        reason: serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_STALE_MESSAGE}),
      });
    }

    if (error instanceof MLSGroupOutOfSyncError) {
      this.logger.info('Rejecting commit bundle upload due to group out of sync');
      return MlsTransportError.MessageRejected.new({
        reason: serializeAbortReason({
          message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_GROUP_OUT_OF_SYNC,
          missing_users: error.missing_users,
        }),
      });
    }

    this.logger.info('Rejecting commit bundle upload due to unknown error');
    return MlsTransportError.MessageRejected.new({
      reason: serializeAbortReason({
        message: error instanceof Error ? error.message : UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.OTHER,
      }),
    });
  }

  /**
   * Will add users to an existing MLS group and send a commit bundle to backend.
   * Cannot be called with an empty array of keys.
   *
   * @param groupId - the group id of the MLS group
   * @param keyPackages - the list of keys of clients to add to the MLS group
   */
  public async addUsersToExistingConversation(
    groupId: string,
    keyPackages: Uint8Array[],
    coreCryptoTransactionContext?: CoreCryptoContext,
  ): Promise<void> {
    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;

    if (keyPackages.length < 1) {
      throw new Error('Empty list of keys provided to addUsersToExistingConversation');
    }

    const parsedKeyPackages = keyPackages.map(keyPackage => {
      return new KeyPackage(keyPackage);
    });

    /**
     * this is introducing conditional logic based on the presence of the coreCryptoTransactionContext, which is not ideal
     * as soon as other consumers of this method are refactored to use the transactions api we should remove the possibility to
     * not pass coreCryptoTransactionContext and simplify the method implementation by always using the transaction context passed as an argument
     * Consumer to be migrated to use transactions api: performAddUsersToMLSConversationAPI in ConversationService
     */
    if (coreCryptoTransactionContext !== undefined) {
      await coreCryptoTransactionContext.addClientsToConversation(new ConversationId(groupIdBytes), parsedKeyPackages);
    } else {
      await this.coreCryptoClient.transaction(transactionContext => {
        return transactionContext.addClientsToConversation(new ConversationId(groupIdBytes), parsedKeyPackages);
      });
    }
  }

  /**
   * Will return a list of client ids which are already in the group at core crypto level
   *
   * @param groupId - the group id of the MLS group
   * @returns list of client ids
   */
  public async getClientIdsInGroup(groupId: string): Promise<string[]> {
    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;
    const currentClientIdsInGroup = [];

    for (const clientId of await this.coreCryptoClient.getClientIds(new ConversationId(groupIdBytes))) {
      // [user-id]:[client-id]@[domain] -> [client-id]
      // example: fb880fac-b549-4d8b-9398-4246324c7b85:67f41928e2844b6c@staging.zinfra.io -> 67f41928e2844b6c
      const fullClientId = Converter.arrayBufferViewToStringUTF8(clientId.copyBytes()).split('@')[0];
      const clientIdParts = fullClientId?.split(':');
      const groupClientId = clientIdParts?.[1];

      if (groupClientId !== undefined && groupClientId.length > 0) {
        currentClientIdsInGroup.push(groupClientId);
      }
    }

    return currentClientIdsInGroup;
  }

  public async getKeyPackagesPayload(
    qualifiedUsers: KeyPackageClaimUser[],
    skipClientIds: string[] = [],
  ): Promise<{keyPackages: Uint8Array[]; failures: AddUsersFailure[]}> {
    /**
     * @note We need to fetch key packages for all the users
     * we want to add to the new MLS conversations,
     * includes self user too.
     */
    const failedKeyPackageClaims: QualifiedId[] = [];
    const emptyKeyPackagesUsers: QualifiedId[] = [];

    const keyPackagesSettledResult = await Promise.allSettled(
      qualifiedUsers.map(async ({id, domain, skipOwnClientId}) => {
        try {
          const keys = await this.apiClient.api.client.claimMLSKeyPackages(
            id,
            domain,
            numberToHex(this.config.defaultCiphersuite),
            skipOwnClientId,
          );

          const isSelfUser = this.apiClient.userId === id && this.apiClient.domain === domain;

          // It's possible that user's backend is reachable but they have not uploaded their MLS key packages (or all of them have been claimed already)
          // We don't care about the self user here.
          if (!isSelfUser && keys.key_packages.length === 0) {
            this.logger.warn(`User ${id} has no key packages uploaded`);
            emptyKeyPackagesUsers.push({id, domain});
          }

          return keys;
        } catch (error: unknown) {
          failedKeyPackageClaims.push({id, domain});
          // Throw the error so we don't get {status: 'fulfilled', value: undefined}
          throw error;
        }
      }),
    );

    // Process successful claims even when another user's claim fails.
    const keyPackages = keyPackagesSettledResult
      .filter((result): result is PromiseFulfilledResult<ClaimedKeyPackages> => {
        return result.status === 'fulfilled';
      })
      .map(result => {
        return result.value;
      });

    const coreCryptoKeyPackagesPayload = keyPackages.reduce<Uint8Array[]>((previousValue, {key_packages}) => {
      // skip users that have not uploaded their MLS key packages
      if (key_packages.length > 0) {
        return [
          ...previousValue,
          ...key_packages
            .filter(keyPackage => {
              return !skipClientIds.includes(keyPackage.client);
            })
            .map(keyPackage => {
              return Decoder.fromBase64(keyPackage.key_package).asBytes;
            }),
        ];
      }
      return previousValue;
    }, []);

    const failures: AddUsersFailure[] = [];

    if (emptyKeyPackagesUsers.length > 0) {
      failures.push({reason: AddUsersFailureReasons.NOT_MLS_CAPABLE, users: emptyKeyPackagesUsers});
    }

    if (isNonEmptyArray(failedKeyPackageClaims)) {
      failures.push({
        reason: AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED,
        users: failedKeyPackageClaims,
      });
    }

    return {keyPackages: coreCryptoKeyPackagesPayload, failures};
  }

  /**
   * @deprecated Use `getSafeEpoch` to receive a `Task` with explicit error handling.
   */
  public getEpoch(groupId: string | Uint8Array): Promise<bigint> {
    const groupIdBytes = typeof groupId === 'string' ? Decoder.fromBase64(groupId).asBytes : groupId;
    return this.coreCryptoClient.conversationEpoch(new ConversationId(groupIdBytes));
  }

  /**
   * Safely reads the current MLS epoch for a conversation.
   *
   * Returns a `Task` so errors are modeled in the type instead of surfacing
   * as an uncaught promise rejection.
   *
   * A common rejection reason is a core-crypto error equivalent to:
   * `MlsErrorOther: Couldn't find conversation` (for example when the group is
   * not present on core-crypto level).
   */
  public getSafeEpoch(groupId: string | Uint8Array): Task<bigint, unknown> {
    return task.tryOrElse(
      errorReason => {
        return `Failed to get safe epoch for group ${groupId}: ${errorReason}`;
      },
      () => {
        const groupIdBytes = typeof groupId === 'string' ? Decoder.fromBase64(groupId).asBytes : groupId;
        return this.coreCryptoClient.conversationEpoch(new ConversationId(groupIdBytes));
      },
    );
  }

  public async joinByExternalCommit(getGroupInfo: () => Promise<Uint8Array>): Promise<void> {
    try {
      this.logger.info('Trying to join MLS group via external commit');
      const credentialRef = await this.requireCredentialRef();

      const groupInfo = await getGroupInfo();

      const conversationId = await this.coreCryptoClient.transaction(cx => {
        return cx.joinByExternalCommit(new GroupInfo(groupInfo), credentialRef);
      });

      //after we've successfully joined via external commit, we schedule periodic key material renewal
      const groupIdStr = Encoder.toBase64(conversationId.copyBytes()).asString;
      // Buffered messages from before the rejoin are no longer relevant for recovery.
      this.bufferedMessageRecoveryTracker.clear(groupIdStr);
      const newEpoch = await this.getEpoch(groupIdStr);

      // Schedule the next key material renewal
      await this.scheduleKeyMaterialRenewal(groupIdStr);

      // Notify subscribers about the new epoch
      this.emit(MLSServiceEvents.NEW_EPOCH, {groupId: groupIdStr, epoch: newEpoch});
      this.logger.info(`Joined MLS group with id ${groupIdStr} via external commit, new epoch: ${newEpoch}`);
    } catch (error: unknown) {
      this.logger.warn('Failed to join MLS group via external commit', {error});
      throw error;
    }
  }

  public async exportSecretKey(groupId: string, keyLength: number): Promise<string> {
    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;
    const key = await this.coreCryptoClient.exportSecretKey(new ConversationId(groupIdBytes), keyLength);
    return Encoder.toBase64(key.copyBytes()).asString;
  }

  public async processWelcomeMessage(welcomeMessage: Uint8Array): Promise<ConversationId> {
    return this.coreCryptoClient.transaction(cx => {
      return cx.processWelcomeMessage(new Welcome(welcomeMessage));
    });
  }

  /**
   * Decrypts an incoming MLS message.
   *
   * Returns `undefined` when CoreCrypto reports an error that can safely be ignored, including messages it buffered
   * for later consumption. If messages of the group keep being buffered for longer than the recovery threshold
   * (based on `eventTime`), a {@link MlsBufferedMessageRecoveryRequiredError} is thrown so the caller can verify
   * the group epoch and recover from a missed commit.
   */
  public async decryptMessage(
    conversationId: ConversationId,
    payload: Uint8Array,
    qualifiedConversationId: QualifiedId,
    eventTime?: string,
  ): Promise<DecryptedMessage | undefined> {
    const groupId = Encoder.toBase64(conversationId.copyBytes()).asString;
    try {
      const start = Date.now();
      this.logger.info('Decrypting message', {qualifiedConversationId});
      const decryptedMessage = await this.coreCryptoClient.transaction(cx => {
        return cx.decryptMessage(conversationId, payload);
      });
      this.bufferedMessageRecoveryTracker.clear(groupId);
      await this.resumePendingProposalsAfterIncomingMessage(conversationId);
      this.logger.info('Message decrypted successfully', {qualifiedConversationId, duration: Date.now() - start});
      return decryptedMessage;
    } catch (error: unknown) {
      // This is safe (read-only) and helps correlate decryption failures with local epoch.
      const coreCryptoEpochNumber = await task.tryOrElse<bigint, unknown>(
        errorReason => {
          return `Failed to collect epoch details for decryption failure: ${conversationId}: ${errorReason}`;
        },
        () => {
          return this.coreCryptoClient.conversationEpoch(conversationId);
        },
      );
      this.logger.warn('Failed to decrypt MLS message', {
        qualifiedConversationId,
        coreCryptoEpochError: coreCryptoEpochNumber.match({
          Ok: epoch => {
            return epoch;
          },
          Err: errorReason => {
            return errorReason;
          },
        }),
        error,
      });
      if (isCoreCryptoMLSBufferedMessageError(error)) {
        return this.handleBufferedMessage(groupId, error, qualifiedConversationId, eventTime);
      }
      // According to CoreCrypto JS doc on .decryptMessage method, we should ignore some errors (corecrypto handle them internally)
      if (shouldMLSDecryptionErrorBeIgnored(error)) {
        return undefined;
      }
      throw error;
    }
  }

  /**
   * CoreCrypto buffered the message and will consume it once the missing messages arrive.
   * If the group keeps buffering for too long, a commit was most likely missed and recovery is required.
   */
  private handleBufferedMessage(
    groupId: string,
    error: BufferedMessageError,
    qualifiedConversationId: QualifiedId,
    eventTime?: string,
  ): undefined {
    const timestamp = eventTime !== undefined ? new Date(eventTime).getTime() : Number.NaN;
    if (Number.isNaN(timestamp)) {
      this.logger.warn('Buffered MLS message has no valid event time, skipping recovery tracking', {
        qualifiedConversationId,
        groupId,
        eventTime,
      });
      return undefined;
    }

    if (this.bufferedMessageRecoveryTracker.observeBufferedMessage(groupId, timestamp)) {
      throw new MlsBufferedMessageRecoveryRequiredError(groupId, error.inner.mlsError.tag, error);
    }
    return undefined;
  }

  /**
   * Stops tracking buffered messages for the given group, so a new tracking window starts with the next
   * buffered message. Should be called once stale epoch recovery has been performed (or scheduled).
   */
  public clearBufferedMessageRecoveryTracking(groupId: string): void {
    this.bufferedMessageRecoveryTracker.clear(groupId);
  }

  public async encryptMessage(conversationId: ConversationId, message: Uint8Array): Promise<Uint8Array> {
    return this.coreCryptoClient.transaction(cx => {
      return cx.encryptMessage(conversationId, message);
    });
  }

  /**
   * Updates the keying material of a group within the given core-crypto transaction.
   *
   * Failures are propagated to the caller on purpose. When the commit is rejected (for instance
   * with a stale epoch, after another client committed to the group first) core-crypto rolls the
   * commit back, so the local epoch stays behind the backend and rebuilding the same commit is
   * rejected identically. Recovering requires re-syncing the epoch first, which only the call site
   * can do through the MLS recovery orchestrator.
   */
  private async updateKeyingMaterial(groupId: string, context: CoreCryptoContext): Promise<void> {
    try {
      const groupIdBytes = Decoder.fromBase64(groupId).asBytes;
      await context.updateKeyingMaterial(new ConversationId(groupIdBytes));
    } catch (error: unknown) {
      this.logger.warn(`Failed to update keying material for group`, {error, groupId});
      throw error;
    }
  }

  public async updateKeyingMaterialForConversation(groupId: string): Promise<void> {
    await this.coreCryptoClient.transaction(context => {
      return this.updateKeyingMaterial(groupId, context);
    });
  }

  /**
   * Will create an empty conversation inside of coreCrypto.
   * @param groupId the id of the group to create inside of coreCrypto
   * @param parentGroupId in case the conversation is a subconversation, the id of the parent conversation
   */
  public async registerEmptyConversation(
    groupId: string,
    coreCryptoTransactionContext: CoreCryptoContext,
    mlsPublicRemovalKeys: MLSPublicKeyRecord,
    parentGroupId?: string,
    removalKeyFor1to1Signature?: MLSPublicKeyRecord,
  ): Promise<void> {
    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;

    const credentialRef = await this.requireCredentialRef();
    let externalSender: ExternalSender;
    if (parentGroupId !== undefined && parentGroupId.length > 0) {
      const parentGroupIdBytes = Decoder.fromBase64(parentGroupId).asBytes;
      externalSender = await this.coreCryptoClient.getExternalSender(new ConversationId(parentGroupIdBytes));
    } else {
      const ciphersuiteSignature = this.config.signatureAlgorithm;
      const removalKeyForSignature =
        removalKeyFor1to1Signature?.[ciphersuiteSignature] ?? mlsPublicRemovalKeys[ciphersuiteSignature];
      if (removalKeyForSignature === undefined || removalKeyForSignature.length === 0) {
        throw new Error(
          `Cannot create conversation: No backend removal key found for the signature ${ciphersuiteSignature}`,
        );
      }
      const parsedExternalSender = result.tryOrElse(
        error => {
          return error;
        },
        () => {
          return ExternalSender.parse(
            Decoder.fromBase64(removalKeyForSignature).asBytes,
            credentialRef.signatureScheme(),
          );
        },
      );
      externalSender = await parsedExternalSender.match({
        Ok: value => {
          return Promise.resolve(value);
        },
        Err: error => {
          return Promise.reject(error);
        },
      });
    }

    await coreCryptoTransactionContext.createConversation(
      new ConversationId(groupIdBytes),
      credentialRef,
      externalSender,
    );
  }

  /**
   * Will create a conversation inside of coreCrypto, add users to it or update the keying material if empty key packages list is provided.
   * @param groupId the id of the group to create inside of coreCrypto
   * @param users the list of users that will be members of the conversation (including the self user)
   * @param options.creator the creator of the list. Most of the time will be the self user (or empty if the conversation was created by backend first)
   * @param options.parentGroupId in case the conversation is a subconversation, the id of the parent conversation
   */
  public async registerConversation(
    groupId: string,
    users: QualifiedId[],
    options?: {creator?: {user: QualifiedId; client?: string}; parentGroupId?: string},
  ): Promise<AddUsersFailure[]> {
    const mlsPublicRemovalKeys = (await this.apiClient.api.client.getPublicKeys()).removal;
    const creator = options?.creator;
    const {keyPackages, failures: keysClaimingFailures} = await this.getKeyPackagesPayload(
      users.map(user => {
        if (user.id === creator?.user.id) {
          /**
           * we should skip fetching key packages for current self client,
           * it's already added by the backend on the group creation time
           */
          return {...creator.user, skipOwnClientId: creator.client};
        }
        return user;
      }),
    );

    return this.coreCryptoClient.transaction(async transactionContext => {
      await this.registerEmptyConversation(groupId, transactionContext, mlsPublicRemovalKeys, options?.parentGroupId);

      if (keyPackages.length <= 0) {
        // If there are no clients to add, just update the keying material
        await this.updateKeyingMaterial(groupId, transactionContext);
        await this.scheduleKeyMaterialRenewal(groupId);

        return keysClaimingFailures;
      }

      await this.addUsersToExistingConversation(groupId, keyPackages, transactionContext);

      // We schedule a periodic key material renewal
      await this.scheduleKeyMaterialRenewal(groupId);

      /**
       * @note If we can't fetch a user's key packages then we can not add them to mls conversation
       * so we're adding them to the list of failed users.
       */
      return keysClaimingFailures;
    });
  }

  /**
   * Will create a 1:1 conversation inside of coreCrypto, try claiming key packages for user and (if succesfull) add them to the MLS group.
   * @param groupId the id of the group to create inside of coreCrypto
   * @param userId the id of the user to register the conversation with
   * @param selfUser the self user that is creating the 1:1 conversation (user and client ids)
   */
  public async register1to1Conversation(
    groupId: string,
    userId: QualifiedId,
    selfUser: {user: QualifiedId; client: string},
    removalKeyFor1to1Signature?: MLSPublicKeyRecord,
  ): Promise<AddUsersFailure[]> {
    try {
      const mlsPublicRemovalKeys = (await this.apiClient.api.client.getPublicKeys()).removal;
      await this.coreCryptoClient.transaction(async context => {
        await this.registerEmptyConversation(
          groupId,
          context,
          mlsPublicRemovalKeys,
          undefined,
          removalKeyFor1to1Signature,
        );
      });

      // We fist fetch key packages for the user we want to add
      const {keyPackages: otherUserKeyPackages, failures: otherUserKeysClaimingFailures} =
        await this.getKeyPackagesPayload([userId]);

      // If we're missing key packages for the user we want to add, we can't register the conversation
      if (otherUserKeyPackages.length <= 0) {
        if (
          otherUserKeysClaimingFailures.length > 0 &&
          otherUserKeysClaimingFailures.some(({reason}) => {
            return reason === AddUsersFailureReasons.OFFLINE_FOR_TOO_LONG;
          })
        ) {
          throw new ClientMLSError(ClientMLSErrorLabel.NO_KEY_PACKAGES_AVAILABLE);
        }
      }

      const {keyPackages: selfKeyPackages, failures: selfKeysClaimingFailures} = await this.getKeyPackagesPayload([
        {...selfUser.user, skipOwnClientId: selfUser.client},
      ]);

      await this.coreCryptoClient.transaction(transactionContext => {
        return this.addUsersToExistingConversation(
          groupId,
          [...otherUserKeyPackages, ...selfKeyPackages],
          transactionContext,
        );
      });

      // We schedule a periodic key material renewal
      await this.scheduleKeyMaterialRenewal(groupId);

      return [...otherUserKeysClaimingFailures, ...selfKeysClaimingFailures];
    } catch (error: unknown) {
      await this.wipeConversation(groupId);
      throw error;
    }
  }

  /**
   * Will try to register mls group and send an empty commit to establish it.
   *
   * @param groupId - id of the MLS group
   * @returns true if the client has successfully established the group, false otherwise
   */
  public readonly tryEstablishingMLSGroup = async (groupId: string): Promise<boolean> => {
    this.logger.debug(`Trying to establish a MLS group with id ${groupId}.`);

    // Before trying to register a group, check if the group is already established locally.
    // We could have received a welcome message in the meantime.
    const doesMLSGroupExistLocally = await this.conversationExists(groupId);
    if (doesMLSGroupExistLocally) {
      this.logger.debug(`MLS Group with id ${groupId} already exists, skipping the initialisation.`);
      return false;
    }

    try {
      await this.registerConversation(groupId, []);
      return true;
    } catch (error: unknown) {
      this.logger.warn("Couldn't establish the MLS group", {error});
      // If conversation already existed, locally, nothing more to do, we've received a welcome message.
      if (isCoreCryptoMLSConversationAlreadyExistsError(error)) {
        this.logger.debug(`MLS Group with id ${groupId} already exists, skipping the initialisation.`);
        return false;
      }

      this.logger.warn(`MLS Group with id ${groupId} was not established succesfully, wiping the group locally...`);
      // Otherwise it's a backend error. Somebody else might have created the group in the meantime.
      // We should wipe the group locally, wait for the welcome message or join later via external commit.
      await this.wipeConversation(groupId);
      return false;
    }
  };

  /**
   * Will send a removal commit for given clients
   * @param groupId groupId of the conversation
   * @param clientIds the list of **qualified** ids of the clients we want to remove from the group
   */
  public removeClientsFromConversation(groupId: string, clientIds: ClientId[]): Promise<void> {
    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;

    return this.coreCryptoClient.transaction(cx => {
      return cx.removeClientsFromConversation(
        new ConversationId(groupIdBytes),
        clientIds.map(id => {
          const {user, client, domain} = parseFullQualifiedClientId(id);
          return createMLSClientId({id: user, domain}, client);
        }),
      );
    });
  }

  /**
   * Will check if mls group exists in corecrypto.
   * @param groupId groupId of the conversation
   */
  public async conversationExists(groupId: string): Promise<boolean> {
    if (!this.isEnabled) {
      return false;
    }
    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;
    return this.coreCryptoClient.conversationExists(new ConversationId(groupIdBytes));
  }

  /**
   * Will check if mls group is established in coreCrypto.
   * Group is established after the first commit was sent in the group and epoch number is at least 1.
   * @param groupId groupId of the conversation
   */
  public async isConversationEstablished(groupId: string): Promise<boolean> {
    const doesConversationExist = await this.conversationExists(groupId);
    return doesConversationExist && (await this.getEpoch(groupId)) > 0;
  }

  public async countValidKeyPackages(): Promise<number> {
    const credentialRef = await this.requireCredentialRef();
    return this.coreCryptoClient.transaction(async cx => {
      const keyPackages = await cx.getKeyPackages();
      return keyPackages.filter(keyPackage => {
        return (
          keyPackage.cipherSuite() === credentialRef.cipherSuite() &&
          keyPackage.credentialType() === credentialRef.type() &&
          keyPackage.isValid()
        );
      }).length;
    });
  }

  public async generateKeyPackages(amountRequested: number): Promise<Uint8Array[]> {
    const credentialRef = await this.requireCredentialRef();
    return this.coreCryptoClient.transaction(async cx => {
      const keyPackages: Uint8Array[] = [];
      for (let index = 0; index < amountRequested; index++) {
        const keyPackage = await cx.generateKeyPackage(credentialRef);
        keyPackages.push(keyPackage.serialize());
      }
      return keyPackages;
    });
  }

  /**
   * Will send an empty commit into a group (renew key material)
   *
   * @param groupId groupId of the conversation
   */
  public async renewKeyMaterial(groupId: string): Promise<void> {
    try {
      await this.coreCryptoClient.transaction(async coreCryptoContext => {
        const groupConversationExists = await this.conversationExists(groupId);

        if (!groupConversationExists) {
          return this.cancelKeyMaterialRenewal(groupId);
        }

        await this.updateKeyingMaterial(groupId, coreCryptoContext);
      });
    } catch (error: unknown) {
      this.logger.error('Error while renewing key material', {error, groupId});
      // Renewal runs from the recurring task scheduler, so there is no call site that could handle
      // this. Hand the failure to the consumer, which owns the MLS recovery orchestrator.
      this.emit(MLSServiceEvents.KEY_MATERIAL_UPDATE_FAILURE, {error, groupId});
    }
  }

  private createKeyMaterialUpdateTaskSchedulerId(groupId: string): `renew-key-material-update-${string}` {
    return `renew-key-material-update-${groupId}` as const;
  }

  /**
   * Will reset the renewal to the threshold given as config
   * @param groupId The group that should have its key material updated
   */
  public async resetKeyMaterialRenewal(groupId: string): Promise<void> {
    await this.cancelKeyMaterialRenewal(groupId);
    await this.scheduleKeyMaterialRenewal(groupId);
  }

  /**
   * Will cancel the renewal of the key material for a given groupId
   * @param groupId The group that should stop having its key material updated
   */
  private cancelKeyMaterialRenewal(groupId: string): Promise<void> {
    return this.recurringTaskScheduler.cancelTask(this.createKeyMaterialUpdateTaskSchedulerId(groupId));
  }

  /**
   * Will schedule a task to update the key material of the conversation according to the threshold given as config
   * @param groupId
   */
  public scheduleKeyMaterialRenewal(groupId: string): Promise<void> {
    const key = this.createKeyMaterialUpdateTaskSchedulerId(groupId);

    return this.recurringTaskScheduler.registerTask({
      task: () => {
        return this.renewKeyMaterial(groupId);
      },
      every: this.config.keyingMaterialUpdateThreshold,
      key,
    });
  }

  /**
   * Schedules a task to periodically (every 24h) check if new key packages should be generated and uploaded to backend.
   * Function must only be called once, after application start
   * @param clientId id of the client
   */
  public schedulePeriodicKeyPackagesBackendSync(clientId: string): Promise<void> {
    const task = async (): Promise<void> => {
      this.logger.info('Executed Periodic check for key packages');
      await this.verifyRemoteMLSKeyPackagesAmount(clientId);
    };

    // Schedule the task to run every day
    return this.recurringTaskScheduler.registerTask({
      every: TimeInMillis.DAY,
      key: 'try-key-packages-backend-sync',
      task,
      addTaskOnWindowFocusEvent: true,
    });
  }

  /**
   * Checks if there are enough key packages locally and if not,
   * checks the number of keys available on backend and (if needed) generates new keys and uploads them.
   * @param clientId id of the client
   */
  private async verifyLocalMLSKeyPackagesAmount(clientId: string): Promise<void> {
    // Local packages cannot tell us how many uploaded packages have already been claimed.
    if (this.keyPackageUploadAmount > this.config.nbKeyPackages) {
      return this.verifyRemoteMLSKeyPackagesAmount(clientId);
    }
    const keyPackagesCount = await this.countValidKeyPackages();

    if (keyPackagesCount <= this.minRequiredKeyPackages) {
      return this.verifyRemoteMLSKeyPackagesAmount(clientId);
    }
  }

  private verifyRemoteMLSKeyPackagesAmount(clientId: string, allowRecovery = true): Promise<void> {
    return this.synchronizeKeyPackages(clientId, () => {
      return this.replenishRemoteMLSKeyPackages(clientId, allowRecovery);
    });
  }

  /** Queue pool mutations and fresh count checks for this client, including E2EI replacement. */
  private async synchronizeKeyPackages(clientId: string, synchronize: () => Promise<void>): Promise<void> {
    const predecessor = Maybe.of(this.keyPackageSyncs.get(clientId)).match<Task<void, unknown>>({
      Just: pending => {
        // A failed operation must not discard a later trigger or certificate replacement.
        return pending.orElse(() => {
          return task.resolve(undefined);
        });
      },
      Nothing: () => {
        return task.resolve(undefined);
      },
    });
    const operation = predecessor
      .andThen(() => {
        return task.tryOrElse(error => {
          return error;
        }, synchronize);
      })
      .map(value => {
        if (this.keyPackageSyncs.get(clientId) === operation) {
          this.keyPackageSyncs.delete(clientId);
        }
        return value;
      })
      .mapRejected(error => {
        if (this.keyPackageSyncs.get(clientId) === operation) {
          this.keyPackageSyncs.delete(clientId);
        }
        return error;
      });
    this.keyPackageSyncs.set(clientId, operation);
    const syncResult = await operation;

    // Preserve the Promise-based service boundary while keeping errors explicit internally.
    return syncResult.match({
      Ok: () => {
        return Promise.resolve();
      },
      Err: error => {
        return Promise.reject(error);
      },
    });
  }

  private async replenishRemoteMLSKeyPackages(clientId: string, allowRecovery: boolean): Promise<void> {
    const uploadAmount = this.keyPackageUploadAmount;
    const increasedAllowance = uploadAmount > this.config.nbKeyPackages;
    const threshold = increasedAllowance ? uploadAmount : Math.floor(uploadAmount / keyPackageReplenishmentDivisor);
    const backendKeyPackagesCount = await this.getRemoteMLSKeyPackageCount(clientId);
    let isConversationRecoveryRequired = await this.isMLSConversationRecoveryRequired();

    // If we have enough keys uploaded on backend, there's no need to upload more.
    if (increasedAllowance ? backendKeyPackagesCount >= threshold : backendKeyPackagesCount > threshold) {
      if (isConversationRecoveryRequired) {
        this.emit(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED);
      }
      return;
    }

    let remaining = increasedAllowance ? uploadAmount - backendKeyPackagesCount : uploadAmount;
    while (remaining > 0) {
      // Stop an in-progress migration refill if the feature is disabled or its deadline passes.
      if (increasedAllowance && this.keyPackageUploadAmount <= this.config.nbKeyPackages) {
        break;
      }
      const batchSize = Math.min(remaining, KEY_PACKAGE_UPLOAD_BATCH_SIZE);
      const keyPackages = await this.generateKeyPackages(batchSize);
      // On failure, stop. The next check reads the backend count before uploading again,
      // including when a request reached the backend but its response was lost.
      await this.uploadMLSKeyPackages(clientId, keyPackages);
      remaining -= batchSize;

      // Mark recovery only after a successful upload, so the marker never outlives a failed refill attempt.
      if (allowRecovery && backendKeyPackagesCount === 0 && !isConversationRecoveryRequired) {
        const recoveryResult = await task.tryOrElse(
          error => {
            return error;
          },
          () => {
            return this.coreDatabase.put('mlsConversationRecovery', {required: true}, MLS_CONVERSATION_RECOVERY_KEY);
          },
        );
        recoveryResult.match({
          Ok: () => {
            isConversationRecoveryRequired = true;
          },
          Err: error => {
            this.logger.error('Failed to persist MLS conversation recovery marker', {error});
          },
        });
      }
    }

    if (isConversationRecoveryRequired) {
      this.emit(MLSServiceEvents.MLS_CONVERSATION_RECOVERY_REQUIRED);
    }
  }

  public async isMLSConversationRecoveryRequired(): Promise<boolean> {
    const recoveryState = await this.coreDatabase.get('mlsConversationRecovery', MLS_CONVERSATION_RECOVERY_KEY);
    return recoveryState?.required === true;
  }

  public async prepareMLSConversationRecovery(clientId: string): Promise<boolean> {
    if (!(await this.isMLSConversationRecoveryRequired())) {
      return false;
    }

    await this.verifyRemoteMLSKeyPackagesAmount(clientId);
    return true;
  }

  public async completeMLSConversationRecovery(): Promise<void> {
    await this.coreDatabase.delete('mlsConversationRecovery', MLS_CONVERSATION_RECOVERY_KEY);
  }

  public async getPendingRecoveryConversationIds(): Promise<QualifiedId[] | undefined> {
    const recoveryState = await this.coreDatabase.get('mlsConversationRecovery', MLS_CONVERSATION_RECOVERY_KEY);
    return recoveryState?.pendingConversationIds;
  }

  public async updatePendingRecoveryConversationIds(conversationIds: QualifiedId[]): Promise<void> {
    const recoveryState = await this.coreDatabase.get('mlsConversationRecovery', MLS_CONVERSATION_RECOVERY_KEY);
    if (recoveryState !== undefined) {
      await this.coreDatabase.put(
        'mlsConversationRecovery',
        {...recoveryState, pendingConversationIds: conversationIds},
        MLS_CONVERSATION_RECOVERY_KEY,
      );
    }
  }

  private async getRemoteMLSKeyPackageCount(clientId: string): Promise<number> {
    return this.apiClient.api.client.getMLSKeyPackageCount(clientId, numberToHex(this.config.defaultCiphersuite));
  }

  private async getCCClientSignatureString(): Promise<string> {
    const credentialRef = await this.requireCredentialRef();
    const publicKey = await this.coreCryptoClient.publicKey(credentialRef);
    return btoa(Converter.arrayBufferViewToBaselineString(publicKey));
  }

  /**
   * Will update the given client on backend with its public key.
   *
   * @param mlsClient Intance of the coreCrypto that represents the mls client
   * @param client Backend client data
   */
  private async uploadMLSPublicKeys(client: RegisteredClient): Promise<void> {
    // If we've already updated a client with its public key, there's no need to do it again.
    try {
      const clientSignature = await this.getCCClientSignatureString();
      return this.apiClient.api.client.putClient(client.id, {
        mls_public_keys: {
          [this.config.signatureAlgorithm]: clientSignature,
        },
      });
    } catch (error: unknown) {
      this.logger.error('Failed to upload public keys for client', {error, clientId: client.id});
      throw error;
    }
  }

  private async replaceKeyPackages(clientId: string, keyPackages: Uint8Array[]): Promise<void> {
    return this.apiClient.api.client.replaceMLSKeyPackages(
      clientId,
      keyPackages.map(keyPackage => {
        return btoa(Converter.arrayBufferViewToBaselineString(keyPackage));
      }),
      numberToHex(this.config.defaultCiphersuite),
    );
  }

  private async uploadMLSKeyPackages(clientId: string, keyPackages: Uint8Array[]): Promise<void> {
    return this.apiClient.api.client.uploadMLSKeyPackages(
      clientId,
      keyPackages.map(keyPackage => {
        return btoa(Converter.arrayBufferViewToBaselineString(keyPackage));
      }),
    );
  }

  public async wipeConversation(groupId: string): Promise<void> {
    this.bufferedMessageRecoveryTracker.clear(groupId);
    await this.cancelKeyMaterialRenewal(groupId);
    await this.cancelPendingProposalsTask(groupId);

    const doesConversationExist = await this.conversationExists(groupId);
    if (!doesConversationExist) {
      //if the mls group does not exist, we don't need to wipe it
      return;
    }

    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;
    return this.coreCryptoClient.transaction(cx => {
      return cx.wipeConversation(new ConversationId(groupIdBytes));
    });
  }

  /**
   * If there are pending proposals, we need to either process them,
   * or save them in the database for later processing
   *
   * @param groupId groupId of the mls conversation
   * @param delayInMs delay in ms before processing proposals
   * @param eventTime time of the event that had the proposals
   */
  public async handlePendingProposals({delayInMs, groupId, eventTime}: HandlePendingProposalsParams): Promise<void> {
    const eventDate = new Date(eventTime);
    const firingDate = eventDate.setTime(eventDate.getTime() + delayInMs);

    await this.schedulePendingProposalsTask(groupId, firingDate);
  }

  private async schedulePendingProposalsTask(groupId: string, firingDate: number): Promise<void> {
    await this.coreDatabase.put('pendingProposals', {groupId, firingDate}, groupId);

    this.registerPendingProposalsTask(groupId, firingDate);
  }

  private registerPendingProposalsTask(groupId: string, firingDate: number): void {
    TaskScheduler.addTask({
      fireAndForgetInvoker: this.fireAndForgetInvoker,
      task: () => {
        this.logger.info('Trying to commit pending proposals from scheduled task', {groupId});
        return this.runPendingProposalsTask(groupId);
      },
      firingDate,
      key: this.createPendingProposalsTaskKey(groupId),
    });
  }

  private async runPendingProposalsTask(groupId: string): Promise<void> {
    const commitResult = await task.tryOrElse(
      error => {
        return error;
      },
      () => {
        return this.commitPendingProposals(groupId);
      },
    );

    commitResult.match({
      Ok: () => {
        this.pendingProposalRetries.delete(groupId);
      },
      Err: error => {
        if (isMlsMessageRejectedError(error)) {
          this.pendingProposalRetries.add(groupId);
          this.logger.warn('Pending proposals remain queued until another incoming message is processed', {
            error,
            groupId,
          });
        } else {
          this.logger.error('Scheduled pending proposals commit failed', {error, groupId});
        }
      },
    });
  }

  private async resumePendingProposalsAfterIncomingMessage(conversationId: ConversationId): Promise<void> {
    const groupId = Encoder.toBase64(conversationId.copyBytes()).asString;
    if (!this.pendingProposalRetries.has(groupId)) {
      return;
    }

    const pendingProposalResult = await task.tryOrElse(
      error => {
        return error;
      },
      () => {
        return this.coreDatabase.get('pendingProposals', groupId);
      },
    );

    pendingProposalResult.match({
      Ok: pendingProposal => {
        this.pendingProposalRetries.delete(groupId);
        if (pendingProposal !== undefined) {
          this.logger.info('Retrying pending proposals after processing incoming MLS state', {groupId});
          this.registerPendingProposalsTask(groupId, pendingProposal.firingDate);
        }
      },
      Err: error => {
        this.logger.warn('Could not resume pending proposals after processing incoming MLS state', {error, groupId});
      },
    });
  }

  private async cancelPendingProposalsTask(groupId: string): Promise<void> {
    this.pendingProposalRetries.delete(groupId);
    TaskScheduler.cancelTask(this.createPendingProposalsTaskKey(groupId));
    await this.coreDatabase.delete('pendingProposals', groupId);
  }

  private createPendingProposalsTaskKey(groupId: string): `pending-proposals-${string}` {
    return `pending-proposals-${groupId}` as const;
  }

  /**
   * Commit all pending proposals for a given groupId.
   *
   * A failed V11 CoreCrypto transaction is rolled back. The error must leave this method so the
   * MLS recovery orchestrator can process incoming state before replaying the complete operation
   * in a fresh transaction; retrying immediately would only rebuild the same stale commit.
   *
   * @param groupId groupId of the conversation
   */
  public async commitPendingProposals(groupId: string): Promise<void> {
    this.logger.info(`Committing pending proposals for groupId ${groupId}`);

    const doesConversationExist = await this.conversationExists(groupId);
    if (!doesConversationExist) {
      this.logger.info('Skipping pending proposals commit because local MLS conversation is missing', {
        groupId,
      });
      await this.cancelPendingProposalsTask(groupId);
      return;
    }

    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;

    await this.coreCryptoClient.transaction(cx => {
      return cx.commitPendingProposals(new ConversationId(groupIdBytes));
    });
    await this.cancelPendingProposalsTask(groupId);
  }

  /**
   * Reads persisted pending proposals from the database and registers matching {@link TaskScheduler} tasks.
   * {@link Account} invokes this at most once per logged-in session (via lodash `once`), on the first catch-up → LIVE
   * transition (not during app startup), so timers are not armed while the notification backlog is replaying.
   */
  public async initialisePendingProposalsTasks(): Promise<void> {
    try {
      const pendingProposals = await this.coreDatabase.getAll('pendingProposals');
      if (pendingProposals.length > 0) {
        await Promise.all(
          pendingProposals.map(async ({groupId, firingDate}) => {
            const doesConversationExist = await this.conversationExists(groupId);
            if (!doesConversationExist) {
              this.logger.info('Pruning stale pending proposals task for missing local MLS conversation', {groupId});
              await this.cancelPendingProposalsTask(groupId);
              return;
            }

            this.registerPendingProposalsTask(groupId, firingDate);
          }),
        );
      }
    } catch (error: unknown) {
      this.logger.error('Could not get pending proposals', {error});
    }
  }

  /**
   * Get all conversation members client ids.
   *
   * @param groupId groupId of the conversation
   */
  public async getClientIds(groupId: string): Promise<{userId: string; clientId: ClientId; domain: string}[]> {
    const groupIdBytes = Decoder.fromBase64(groupId).asBytes;

    const rawClientIds = await this.coreCryptoClient.getClientIds(new ConversationId(groupIdBytes));

    const clientIds = rawClientIds.map(id => {
      const {user, client, domain} = parseFullQualifiedClientId(this.textDecoder.decode(id.copyBytes()));
      return {userId: user, clientId: client, domain};
    });
    return clientIds;
  }

  public async handleMLSMessageAddEvent(
    event: ConversationMLSMessageAddEvent,
    groupIdFromConversationId: (
      conversationId: QualifiedId,
      subconversationId?: SUBCONVERSATION_ID,
    ) => Promise<string | undefined>,
  ): Promise<HandledEventPayload[]> {
    const qualifiedConversationId = event.qualified_conversation ?? {id: event.conversation, domain: ''};

    const groupId = await groupIdFromConversationId(qualifiedConversationId, event.subconv);

    // We should not receive a message for a group the client is not aware of
    if (groupId === undefined || groupId.length === 0) {
      throw new Error(
        `Could not find a group_id for conversation ${qualifiedConversationId.id}@${qualifiedConversationId.domain}${
          event.subconv !== undefined ? `/subconversation:${event.subconv}` : ''
        }`,
      );
    }

    return handleMLSMessageAdd({event, mlsService: this, groupId, qualifiedConversationId});
  }

  public async handleMLSWelcomeMessageEvent(
    event: ConversationMLSWelcomeEvent,
    clientId: string,
  ): Promise<HandledEventPayload> {
    // Every time we've received a welcome message, it means that our key package was consumed,
    // we need to verify if we need to upload new ones.
    // Note that this has to be done before we even process the welcome message (even if it fails),
    // receiving a welcome message means that one of our key packages on backend was claimed.
    try {
      await this.verifyLocalMLSKeyPackagesAmount(clientId);
    } catch {
      this.logger.error('Failed to verify the amount of MLS key packages');
    }

    return handleMLSWelcomeMessage({event, mlsService: this});
  }

  /**
   *
   * @param discoveryUrl URL of the acme server
   * @param user User object
   * @param clientId The client id of the current device
   * @param nbPrekeys Amount of prekeys to generate
   * @returns the newly generated key packages
   */
  public async enrollE2EI(
    discoveryUrl: string,
    user: User,
    client: RegisteredClient,
    nbPrekeys: number,
    certificateTtl: number,
    getAllConversations: getAllConversationsCallback,
  ): Promise<void> {
    const isCertificateRenewal = await this.hasCredential(CredentialType.X509);
    const enrollmentKeyPackages = this.config.getNbKeyPackages?.() ?? nbPrekeys;
    const e2eiServiceInternal = new E2EIServiceInternal(
      this.coreDatabase,
      this.coreCryptoClient,
      certificateTtl,
      this.keyPackageUploadAmount > this.config.nbKeyPackages
        ? Math.min(enrollmentKeyPackages, KEY_PACKAGE_UPLOAD_BATCH_SIZE)
        : enrollmentKeyPackages,
      {user, clientId: client.id, discoveryUrl},
    );

    const {keyPackages} = await e2eiServiceInternal.generateCertificate(
      isCertificateRenewal,
      getAllConversations,
      this.config.defaultCiphersuite,
    );

    // upload the clients public keys
    if (!this.isInitializedMLSClient(client)) {
      // we only upload public keys for the initial certification process if the device is not already a registered MLS device.
      await this.uploadMLSPublicKeys(client);
    }
    await this.synchronizeKeyPackages(client.id, async () => {
      // Replacement resets the pool, so it must finish before any new count or refill.
      await this.replaceKeyPackages(client.id, keyPackages);
      this.initialKeyPackageUploadDeferred = false;
      await this.replenishRemoteMLSKeyPackages(client.id, true);
    });
  }
}
