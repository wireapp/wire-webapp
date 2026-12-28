/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {isEmptyString, isNonEmptyArray, isNull, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import MarkdownIt from 'markdown-it';
import {escape} from 'underscore';

import {highlightCode, languages} from './highlightCode';
import {replaceInRange} from './stringUtil';

import {QualifiedId} from '../apiClient/user/qualifiedId';
import type {MentionEntity} from '../message/mentionEntity';

const linkClosingTokenOffset = 2;

interface MentionText {
  domain: string | null | undefined;
  isEveryone: boolean;
  isSelfMentioned: boolean;
  text: string;
  userId: string;
}

interface MarkdownItWithOptions extends MarkdownIt {
  options: MarkdownIt['options'];
}

// Note: We are using "Underscore.js" to escape HTML in the original message
const markdownit = new MarkdownIt('zero', {
  breaks: true,
  html: false,
  langPrefix: 'lang-',
  linkify: true,
}).enable([
  'autolink',
  'backticks',
  'code',
  'emphasis',
  'escape',
  'fence',
  'heading',
  'link',
  'linkify',
  'newline',
  'list',
  'strikethrough',
  'blockquote',
]);

markdownit.linkify.add('wire:', {
  validate: (text, pos) => {
    // Typical linkify schema: valid url chars to first whitespace or control char
    const tail = text.slice(pos);

    // A simple matcher: up to the first space, <, or a parenthesis.
    const match = /^[^\s<>()]+/.exec(tail);
    if (!isNull(match)) {
      return match[0].length;
    }
    return 0;
  },
  normalize: match => {
    // match.url has the form ‘wire:/...’; replace it with ‘wire://...’ if needed
    if (match.url.startsWith('wire:/') && !match.url.startsWith('wire://')) {
      match.url = match.url.replace('wire:/', 'wire://');
    }
  },
});

const originalFenceRule = markdownit.renderer.rules.fence;
if (isUndefined(originalFenceRule)) {
  throw new Error('Markdown renderer fence rule is not configured');
}

markdownit.renderer.rules.heading_open = (tokens, idx) => {
  const headingLevel = tokens[idx].tag.slice(1);
  return `<div class="md-heading md-heading--${headingLevel}">`;
};
markdownit.renderer.rules.heading_close = () => {
  return '</div>';
};
const originalNormalizeLink = markdownit.normalizeLink;
if (isUndefined(originalNormalizeLink)) {
  throw new Error('Markdown link normalizer is not configured');
}

const isValidUrl = (url: string): boolean => {
  // only allow urls to wire://, https://, http:// and mailto:
  return !isNull(url.match(/^(wire:\/\/|https?:\/\/|mailto:)/i));
};
markdownit.validateLink = isValidUrl;
markdownit.normalizeLink = (url: string): string => {
  url = originalNormalizeLink(url);
  if (isValidUrl(url)) {
    return url;
  }
  // prepend "https://" if url does not begin with a protocol or vbscript:, javascript:, file:, data:
  if (isNull(url.match(/^(.*:\/\/|(vbscript|javascript|file|data):)/i))) {
    return `https://${url}`;
  }
  return url;
};

markdownit.renderer.rules.blockquote_open = () => {
  return '<blockquote class="md-blockquote">';
};
markdownit.renderer.rules.blockquote_close = () => {
  return '</blockquote>';
};

markdownit.renderer.rules.softbreak = () => {
  return '<br>';
};
markdownit.renderer.rules.hardbreak = () => {
  return '<br>';
};
markdownit.renderer.rules.paragraph_open = (tokens, idx) => {
  const tokenMap = tokens[idx].map;
  const [position] = isNullOrUndefined(tokenMap) ? [0, 0] : tokenMap;

  const previousWithMap = tokens
    .slice(0, idx)
    .toReversed()
    .find(({map}) => {
      return isNonEmptyArray(map);
    });
  const previousMap = previousWithMap?.map;
  const previousPosition = isNullOrUndefined(previousWithMap)
    ? 0
    : (isNullOrUndefined(previousMap) ? [0, 0] : previousMap)[1] - 1;
  const count = position - previousPosition;

  const previousToken = tokens[idx - 1];
  const isPreviousTokenList =
    previousToken !== undefined &&
    (previousToken.type === 'bullet_list_close' ||
      previousToken.type === 'ordered_list_close' ||
      previousToken.type === 'blockquote_close');

  if (isPreviousTokenList) {
    return count > 1 ? `${'<br>'.repeat(count - 1)}` : '';
  }
  return '<br>'.repeat(Math.max(count, 0));
};
markdownit.renderer.rules.paragraph_close = () => {
  return '';
};

export type RenderMessageOptions = {
  /** Whether mentions of everyone (`@all`) are highlighted as mentioning the self user. */
  highlightEveryoneMention?: boolean;
};

const renderEveryoneMention = (mentionData: MentionText): string => {
  // A mention of everyone has no user to open, so it is not interactive.
  const elementClasses = mentionData.isSelfMentioned ? ' everyone-mention self-mention' : ' everyone-mention';
  const mentionText = mentionData.text.replace(/^@/, '');
  const content = `<span class="mention-at-sign">@</span>${escape(mentionText)}`;
  return `<span class="message-mention${elementClasses}" data-uie-name="label-everyone-mention">${content}</span>`;
};

const renderMention = (mentionData: MentionText): string => {
  if (mentionData.isEveryone) {
    return renderEveryoneMention(mentionData);
  }
  const elementClasses = mentionData.isSelfMentioned ? ' self-mention' : '';
  let elementAttributes = mentionData.isSelfMentioned
    ? ' data-uie-name="label-self-mention" role="button"'
    : ` data-uie-name="label-other-mention" data-user-id="${escape(mentionData.userId)}" role="button"`;
  if (!mentionData.isSelfMentioned && mentionData.domain !== null && mentionData.domain !== undefined) {
    elementAttributes += ` data-user-domain="${escape(mentionData.domain)}"`;
  }

  const mentionText = mentionData.text.replace(/^@/, '');
  const content = `<span class="mention-at-sign">@</span>${escape(mentionText)}`;
  return `<span class="message-mention${elementClasses}"${elementAttributes}>${content}</span>`;
};

markdownit.normalizeLinkText = text => {
  return text;
};

export const renderMessage = (
  message: string,
  selfId?: QualifiedId,
  mentionEntities: MentionEntity[] = [],
  {highlightEveryoneMention = false}: RenderMessageOptions = {},
): string => {
  const createMentionHash = (mention: MentionEntity): string => {
    return `@@${window.btoa(JSON.stringify(mention)).replace(/=/g, '')}`;
  };

  const mentionTexts: Record<string, MentionText> = {};

  let mentionlessText = mentionEntities
    .slice()
    // sort mentions to start with the latest mention first (in order not to have to recompute the index every time we modify the original text)
    .toSorted((mention1, mention2) => {
      return mention2.startIndex - mention1.startIndex;
    })
    .reduce((strippedText, mention) => {
      const mentionText = message.slice(mention.startIndex, mention.startIndex + mention.length);
      const mentionKey = createMentionHash(mention);
      mentionTexts[mentionKey] = {
        domain: mention.domain,
        isEveryone: mention.isEveryone,
        isSelfMentioned: mention.isEveryone
          ? highlightEveryoneMention
          : !isNullOrUndefined(selfId) && mention.targetsUser(selfId),
        text: mentionText,
        userId: mention.userId,
      };
      return replaceInRange(strippedText, mentionKey, mention.startIndex, mention.startIndex + mention.length);
    }, message);

  const removeMentionsHashes = (hashedText: string): string => {
    return Object.entries(mentionTexts).reduce((text, [mentionHash, mention]) => {
      return text.replace(mentionHash, () => {
        return mention.text;
      });
    }, hashedText);
  };

  const renderMentions = (inputText: string): string => {
    const replacedText = Object.keys(mentionTexts).reduce((text, mentionHash) => {
      const mentionMarkup = renderMention(mentionTexts[mentionHash]);
      return text.replace(mentionHash, () => {
        return mentionMarkup;
      });
    }, inputText);
    return replacedText;
  };

  markdownit.renderer.rules.text = (tokens, idx) => {
    const escapedText = markdownit.utils.escapeHtml(tokens[idx].content);

    return renderMentions(escapedText);
  };

  markdownit.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    token.info = removeMentionsHashes(token.info);
    const highlighted = originalFenceRule(tokens, idx, options, env, self);
    (tokens[idx].map ?? [0, 0])[1] += 1;

    const replacedText = renderMentions(highlighted);

    return replacedText.replace(/\n$/, '');
  };

  markdownit.set({
    highlight: function (code, lang): string {
      const containsMentions = mentionEntities.some(mention => {
        const hash = createMentionHash(mention);
        return code.includes(hash);
      });
      if (containsMentions) {
        // disable code highlighting if there is a mention in there
        // highlighting will be wrong anyway because this is not valid code
        return escape(code);
      }

      if (typeof lang === 'string' && lang in languages) {
        return highlightCode({code, grammar: languages[lang], lang});
      }

      return highlightCode({code, grammar: languages.javascript, lang: 'javascript'});
    },
  });

  markdownit.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const cleanString = (hashedString: string): string => {
      return escape(removeMentionsHashes(hashedString));
    };
    const link = tokens[idx];
    const href = removeMentionsHashes(link.attrGet('href') ?? '');
    const isEmail = href.startsWith('mailto:');
    const isWireDeepLink = href.toLowerCase().startsWith('wire://');
    const nextToken = tokens[idx + 1];
    const text = nextToken?.type === 'text' ? nextToken.content : '';
    const closeToken = tokens.slice(idx).find(token => {
      return token.type === 'link_close';
    });

    if (
      href == '' ||
      closeToken == nextToken ||
      (isEmptyString(text.trim()) && closeToken == tokens[idx + linkClosingTokenOffset])
    ) {
      if (!isNullOrUndefined(closeToken)) {
        closeToken.type = 'text';
        closeToken.content = `](${cleanString(href)})`;
      }
      return '['; //'${cleanString(text)}`;
    }
    if (isEmail) {
      link.attrPush(['data-email-link', 'true']);
    } else {
      link.attrPush(['target', '_blank']);
      link.attrPush(['rel', 'nofollow noopener noreferrer']);
    }
    link.attrSet('href', href);
    if (!isWireDeepLink && !['autolink', 'linkify'].includes(link.markup)) {
      const title = link.attrGet('title');
      if (title !== null && title !== undefined) {
        link.attrSet('title', removeMentionsHashes(title));
      }
      link.attrPush(['data-md-link', 'true']);
      link.attrPush(['data-uie-name', 'markdown-link']);
    }
    if (isWireDeepLink) {
      link.attrPush(['data-uie-name', 'wire-deep-link']);
    }
    if (link.markup === 'linkify') {
      const displayedLink = removeMentionsHashes(nextToken.content);
      if (!href.endsWith(`://${displayedLink}`) && href != displayedLink && href != `mailto:${displayedLink}`) {
        link.attrPush(['data-md-link', 'true']);
        link.attrPush(['data-uie-name', 'markdown-link']);
      }
    }
    return self.renderToken(tokens, idx, options);
  };

  const tokens = markdownit.parse(mentionlessText, {});
  mentionlessText = markdownit.renderer.render(tokens, (markdownit as MarkdownItWithOptions).options, {});
  // Remove <br> and \n if it is the last thing in a message
  mentionlessText = mentionlessText.replace(/(<br>|\n)*$/, '');

  return mentionlessText;
};

export const getRenderedTextContent = (text: string): string => {
  const renderedMessage = renderMessage(text, {domain: '', id: ''});
  const messageWithLinebreaks = renderedMessage.replace(/<br>/g, '\n');
  const strippedMessage = messageWithLinebreaks.replace(/<.+?>/g, '');
  return markdownit.utils.unescapeAll(strippedMessage);
};
