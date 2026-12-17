/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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
 */

type CssDeclarationTestOptions = {
  readonly element: Element;
  readonly property: string;
  readonly pseudoElement?: 'before';
};

function matchesStyledElement(selector: string, options: CssDeclarationTestOptions): boolean {
  const {element, pseudoElement} = options;
  if (pseudoElement === undefined) {
    return element.matches(selector);
  }

  const elementSelector = selector.replace(/::?before$/, '');

  return elementSelector !== selector && element.matches(elementSelector);
}

export function getCssDeclarationForTest(options: CssDeclarationTestOptions): string | undefined {
  const {element, property} = options;
  let declaration: string | undefined;
  for (const styleSheet of element.ownerDocument.styleSheets) {
    for (const rule of styleSheet.cssRules) {
      if (rule.type === CSSRule.STYLE_RULE) {
        const styleRule = rule as CSSStyleRule;
        const matches = styleRule.selectorText.split(',').some(selector => {
          return matchesStyledElement(selector.trim(), options);
        });
        if (matches === false) {
          continue;
        }

        const value = styleRule.style.getPropertyValue(property);
        if (value !== '') {
          declaration = value;
        }
      }
    }
  }

  return declaration;
}
