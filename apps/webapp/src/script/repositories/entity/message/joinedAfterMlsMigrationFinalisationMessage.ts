/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {Config} from 'src/script/Config';
import {SystemMessageType} from 'src/script/message/systemMessageType';
import {type Translate, replaceLink} from 'Util/localizerUtil';

import {SystemMessage} from './systemMessage';

export class JoinedAfterMLSMigrationFinalisationMessage extends SystemMessage {
  constructor(translate: Translate) {
    super(translate);
    this.system_message_type = SystemMessageType.JOINED_AFTER_MLS_MIGRATION;
    this.affect_order(false);
    this.caption = this.translate(
      'conversationJoinedAfterMLSMigrationFinalisation',
      undefined,
      replaceLink(Config.getConfig().URL.SUPPORT.MLS_LEARN_MORE),
    );
  }
}
