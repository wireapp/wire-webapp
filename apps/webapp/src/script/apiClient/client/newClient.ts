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

import type {MLSPublicKeyRecord} from './clientApi';
import {ClientCapability} from './clientCapability';
import {ClientCapabilityData} from './clientCapabilityData';
import {ClientClassification} from './clientClassification';
import {ClientType} from './clientType';
import type {Location} from './location';

import type {PreKey} from '../auth/preKey';

type BaseUpdatePayload = ClientCapabilityData & {label?: string};
type MLSUpdatePayload = {
  mls_public_keys: MLSPublicKeyRecord;
} & BaseUpdatePayload;

type ProteusUpdatePayload = {
  label?: string;
  lastkey: PreKey;
  prekeys: PreKey[];
} & BaseUpdatePayload;

export type UpdateClientPayload = Partial<ProteusUpdatePayload | MLSUpdatePayload>;

export type CreateClientPayload = {
  class: ClientClassification.DESKTOP | ClientClassification.PHONE | ClientClassification.TABLET;
  capabilities?: ClientCapability[];
  cookie: string;
  label?: string;
  lastkey: PreKey;
  prekeys: PreKey[];
  location?: Location;
  model?: string;
  password?: string;
  verification_code?: string;
  type: ClientType.PERMANENT | ClientType.TEMPORARY;
};
