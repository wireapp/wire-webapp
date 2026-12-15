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

import {LegalHoldStatus, IMention as MentionContent, IQuote as QuoteContent} from '@wireapp/protocol-messaging';

import {EditedTextContent} from '../content/editedTextContent';
import {LinkPreviewUploadedContent} from '../content/linkPreviewContent';
import {TextContent} from '../content/textContent';

export class TextContentBuilder<T extends TextContent | EditedTextContent> {
  private readonly content: T;

  constructor(textContent: T) {
    this.content = textContent;
  }

  build(): T {
    return this.content;
  }

  withLinkPreviews(linkPreviews?: LinkPreviewUploadedContent[]): this {
    if (linkPreviews !== undefined && linkPreviews.length > 0) {
      this.content.linkPreviews = linkPreviews;
    }

    return this;
  }

  withMentions(mentions?: MentionContent[]): this {
    if (mentions !== undefined && mentions.length > 0) {
      this.content.mentions = mentions;
    }

    return this;
  }

  withQuote(quote?: QuoteContent): this {
    if (quote !== undefined) {
      this.content.quote = quote as QuoteContent;
    }

    return this;
  }

  withReadConfirmation(expectsReadConfirmation = false): this {
    if (typeof expectsReadConfirmation !== 'undefined') {
      this.content.expectsReadConfirmation = expectsReadConfirmation;
    }
    return this;
  }

  withLegalHoldStatus(legalHoldStatus = LegalHoldStatus.UNKNOWN): this {
    if (typeof legalHoldStatus !== 'undefined') {
      this.content.legalHoldStatus = legalHoldStatus;
    }
    return this;
  }
}
