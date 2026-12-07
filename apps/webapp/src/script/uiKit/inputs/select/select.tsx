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

import {ReactElement, type JSX} from 'react';

import {CSSObject, useTheme} from '@emotion/react';
import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import ReactSelect, {GroupBase, SelectComponentsConfig, StylesConfig} from 'react-select';
import type {StateManagerProps} from 'react-select/dist/declarations/src/stateManager';

import {BaseSelectDropdownIndicator} from './baseSelect/baseSelectDropdownIndicator';
import {customStyles} from './select.styles';
import {SelectContainer} from './selectContainer/selectContainer';
import {SelectIndicatorsContainer} from './selectIndicatorsContainer/selectIndicatorsContainer';
import {SelectMenu} from './selectMenu/selectMenu';
import {SelectMenuList} from './selectMenuList/selectMenuList';
import {isGroup, SelectOption} from './selectOption/selectOption';
import {SelectValueContainer} from './selectValueContainer/selectValueContainer';

import type {Theme} from '../../identity/theme/theme';
import {TabIndex} from '../../utils/enums';
import {InputLabel} from '../inputLabel/inputLabel';

export type Option = {
  value: string | number;
  label: string;
  description?: string;
  isDisabled?: boolean;
};

export interface SelectProps<IsMulti extends boolean, Group extends GroupBase<Option>> extends StateManagerProps<
  Option,
  IsMulti,
  Group
> {
  id: string;
  disabled?: boolean;
  dataUieName: string;
  options: Option[] | Group[];
  menuCSS?: CSSObject;
  wrapperCSS?: CSSObject;
  selectControlCSS?: CSSObject;
  selectContainerCSS?: CSSObject;
  selectMenuCSS?: CSSObject;
  selectGroupCSS?: CSSObject;
  selectGroupHeadingCSS?: CSSObject;
  selectMenuPortalCSS?: CSSObject;
  label?: string;
  helperText?: string;
  error?: ReactElement;
  markInvalid?: boolean;
  required?: boolean;
  isMulti?: IsMulti;
  isSearchable?: boolean;
  overlayMenu?: boolean;
  menuListHeading?: string;
  hideControl?: boolean;
  menuMatchControlWidth?: boolean;
}

export const Select = <IsMulti extends boolean = false, Group extends GroupBase<Option> = GroupBase<Option>>({
  id,
  label,
  error,
  helperText,
  disabled = false,
  dataUieName,
  options,
  isMulti,
  wrapperCSS = {},
  menuCSS = {},
  selectControlCSS = {},
  selectContainerCSS = {},
  selectMenuCSS = {},
  selectGroupCSS = {},
  selectGroupHeadingCSS = {},
  selectMenuPortalCSS = {},
  markInvalid = false,
  required = false,
  isSearchable = false,
  overlayMenu = true,
  menuListHeading,
  hideControl = false,
  menuMatchControlWidth = false,
  ...props
}: SelectProps<IsMulti, Group>): JSX.Element => {
  const theme = useTheme();
  const hasError = !!Boolean(error);

  return (
    <div
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus={isGroup(options)}
      css={(theme: Theme) => {
        return {
          marginBottom: markInvalid ? '2px' : '20px',
          width: '100%',
          '&:focus-within label': {
            color: theme.general.primaryColor,
          },
          ...wrapperCSS,
        };
      }}
      data-uie-name={dataUieName}
    >
      {isNonEmptyString(label) && (
        <InputLabel htmlFor={id} markInvalid={markInvalid} isRequired={required}>
          {label}
        </InputLabel>
      )}

      <ReactSelect
        styles={
          customStyles({
            theme: theme as Theme,
            markInvalid,
            menuPosition: overlayMenu ? 'absolute' : 'relative',
            menuMatchControlWidth,
            controlCSS: selectControlCSS,
            containerCSS: selectContainerCSS,
            menuCSS: selectMenuCSS,
            groupCSS: selectGroupCSS,
            groupHeadingCSS: selectGroupHeadingCSS,
            menuPortalCSS: selectMenuPortalCSS,
          }) as StylesConfig<Option, IsMulti, Group>
        }
        components={
          {
            SelectContainer: SelectContainer,
            DropdownIndicator: BaseSelectDropdownIndicator,
            Option: SelectOption(dataUieName),
            Menu: SelectMenu(dataUieName, menuCSS),
            ValueContainer: SelectValueContainer,
            IndicatorsContainer: SelectIndicatorsContainer,
            ...(hideControl && {
              Control: () => {
                return null;
              },
            }),
            ...(isNonEmptyString(menuListHeading) && {MenuList: SelectMenuList(menuListHeading, dataUieName)}),
          } as Partial<SelectComponentsConfig<Option, IsMulti, Group>>
        }
        inputId={id}
        tabIndex={TabIndex.UNFOCUSABLE}
        isDisabled={disabled}
        hideSelectedOptions={false}
        isSearchable={isSearchable}
        isClearable={false}
        closeMenuOnSelect={isMulti !== true}
        isMulti={isMulti}
        options={options}
        {...props}
      />

      {!hasError && !isNullOrUndefined(helperText) && (
        <p
          css={(theme: Theme) => {
            return {
              fontSize: theme.fontSizes.small,
              fontWeight: 400,
              color: theme.Input.labelColor,
              marginTop: 8,
            };
          }}
        >
          {helperText}
        </p>
      )}

      {error}
    </div>
  );
};
