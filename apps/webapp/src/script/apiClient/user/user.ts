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

import {App} from './app';
import {QualifiedId} from './qualifiedId';
import type {UserAsset} from './userAsset';

import type {AccentColorID} from '../../commons/util/accentColor';
import type {ServiceRef} from '../conversation/serviceRef';
import type {Picture} from '../self/picture';
import {CONVERSATION_PROTOCOL} from '../team/feature/featureList.types';

export enum UserType {
  REGULAR = 'regular',
  APP = 'app',
  BOT = 'bot',
}

export type ContactStatusState = 'contactable' | 'non-contactable';

export interface ContactStatus {
  state: ContactStatusState;
}

export interface User {
  accent_id?: AccentColorID;
  app?: App;
  assets?: UserAsset[];
  contact_status?: ContactStatus;
  deleted?: boolean;
  email?: string;
  expires_at?: string;
  handle?: string;
  id: string;
  name: string;
  picture?: Picture[];
  user_groups?: string[];
  qualified_id: QualifiedId;
  service?: ServiceRef;
  team?: string;
  searchable?: boolean;
  supported_protocols?: CONVERSATION_PROTOCOL[];
  type: UserType;
}
