/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {StatusCodes as StatusCode} from 'http-status-codes';

import {BackendError, BackendErrorData} from '../http/backendError';
import {BackendErrorLabel} from '../http/backendErrorLabel';
import type {QualifiedId} from '../user/qualifiedId';

export class ConversationError extends BackendError {
  constructor(message: string, label: BackendErrorLabel, code: StatusCode, data?: BackendErrorData) {
    super(message, label, code, data);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'ConversationError';
  }
}

export class ConversationIsUnknownError extends ConversationError {
  constructor(
    message: string,
    label: BackendErrorLabel = BackendErrorLabel.CLIENT_ERROR,
    code: StatusCode = StatusCode.BAD_REQUEST,
  ) {
    super(message, label, code);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'ConversationIsUnknownError';
  }
}

export class ConversationOperationError extends ConversationError {
  constructor(
    message: string,
    label: BackendErrorLabel = BackendErrorLabel.INVALID_OPERATION,
    code: StatusCode = StatusCode.FORBIDDEN,
  ) {
    super(message, label, code);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'ConversationOperationError';
  }
}

export class ConversationLegalholdMissingConsentError extends ConversationError {
  constructor(
    message: string,
    label: BackendErrorLabel = BackendErrorLabel.LEGAL_HOLD_MISSING_CONSENT,
    code: StatusCode = StatusCode.PRECONDITION_FAILED,
  ) {
    super(message, label, code);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'ConversationLegalholdConsentNeededError';
  }
}

export class ConversationCodeNotFoundError extends ConversationError {
  constructor(
    message: string,
    label: BackendErrorLabel = BackendErrorLabel.NO_CONVERSATION_CODE,
    code: StatusCode = StatusCode.NOT_FOUND,
  ) {
    super(message, label, code);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'ConversationCodeNotFoundError';
  }
}

export class ConversationFullError extends ConversationError {
  constructor(
    message: string,
    label: BackendErrorLabel = BackendErrorLabel.TOO_MANY_MEMBERS,
    code: StatusCode = StatusCode.NOT_FOUND,
  ) {
    super(message, label, code);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'ConversationFullError';
  }
}

export class MLSInvalidLeafNodeSignatureError extends ConversationError {
  constructor(
    message: string,
    label: BackendErrorLabel = BackendErrorLabel.MLS_INVALID_LEAF_NODE_SIGNATURE,
    code: StatusCode = StatusCode.BAD_REQUEST,
  ) {
    super(message, label, code);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'MLSInvalidLeafNodeSignatureError';
  }
}

export class MLSInvalidLeafNodeIndexError extends ConversationError {
  constructor(
    message: string,
    label: BackendErrorLabel = BackendErrorLabel.MLS_INVALID_LEAF_NODE_INDEX,
    code: StatusCode = StatusCode.BAD_REQUEST,
  ) {
    super(message, label, code);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'MLSInvalidLeafNodeIndexError';
  }
}

export class MLSStaleMessageError extends ConversationError {
  constructor(
    message: string,
    label: BackendErrorLabel = BackendErrorLabel.MLS_STALE_MESSAGE,
    code: StatusCode = StatusCode.CONFLICT,
  ) {
    super(message, label, code);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'MLSStaleMessageError';
  }
}

export class MLSGroupOutOfSyncError extends ConversationError {
  public missing_users: QualifiedId[];

  constructor(
    code: StatusCode = StatusCode.CONFLICT,
    missingUsers: QualifiedId[] = [],
    message: string,
    label: BackendErrorLabel = BackendErrorLabel.MLS_GROUP_OUT_OF_SYNC,
    data?: BackendErrorData,
  ) {
    super(message, label, code, data);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'MLSGroupOutOfSyncError';
    this.missing_users = missingUsers;
  }
}
