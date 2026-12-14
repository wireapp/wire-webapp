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

import {HTMLProps, PropsWithRef, forwardRef, useMemo} from 'react';

import {CSSObject} from '@emotion/react';
import {isNonEmptyString, isUndefined} from '@sindresorhus/is';

import {containerStyles, dataListOption, headingStyle, rangeStyles} from './indicatorRangeInput.styles';

import type {Theme} from '../../identity/theme/theme';
import {InputLabel} from '../inputLabel/inputLabel';

const percentageScale = 100;

type DataListOptions = {
  value: number;
  label: string;
  heading?: string;
};

export interface IndicatorRangeInputProps<T = HTMLInputElement> extends PropsWithRef<HTMLProps<T>> {
  label?: string;
  wrapperCSS?: CSSObject;
  onOptionClick?: (value: number) => void;
  dataListOptions: DataListOptions[];
}

export const IndicatorRangeInput = forwardRef<HTMLInputElement, IndicatorRangeInputProps<HTMLInputElement>>(
  (
    {
      id = Math.random().toString(),
      label,
      min = '0',
      max = '100',
      value = '0',
      onChange,
      onOptionClick,
      wrapperCSS,
      dataListOptions = [],
      ...inputProps
    },
    ref,
  ) => {
    const minNum = Number(min);

    const isCustomSlider = !!Boolean(dataListOptions.length);

    const listLength = dataListOptions.length - 1;
    const valueNum = Number(value);

    const maxNum = isCustomSlider ? Number(listLength) : Number(max);

    const backgroundSize = useMemo(() => {
      if (isCustomSlider && valueNum === 0) {
        const firstOptionThumbPosition = `calc(((100% - 10px) / (${listLength} * 2) - 4px) / 2)`;

        return `${firstOptionThumbPosition} 100%`;
      }

      return `${((valueNum - minNum) * percentageScale) / (maxNum - minNum)}% 100%`;
    }, [isCustomSlider, valueNum, minNum, maxNum, listLength]);

    const valueText = !isUndefined(dataListOptions[valueNum]?.heading)
      ? `${dataListOptions[valueNum].label} (${dataListOptions[valueNum].heading})`
      : dataListOptions[valueNum].label;

    return (
      <div css={{wrapperCSS, width: '100%'}}>
        {isNonEmptyString(label) ? (
          <InputLabel
            css={(theme: Theme) => {
              return {fontSize: theme.fontSizes.base};
            }}
            htmlFor={id}
          >
            {label}
          </InputLabel>
        ) : null}

        <div css={containerStyles}>
          {isCustomSlider && (
            <div css={{position: 'relative', display: 'flex', marginBottom: '20px'}}>
              {dataListOptions.map((dataListOption, index) => {
                return (
                  <div
                    key={dataListOption.value}
                    css={(theme: Theme) => {
                      return headingStyle(listLength, theme);
                    }}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (!isUndefined(dataListOption?.heading) && !isUndefined(onOptionClick)) {
                        onOptionClick(index);
                      }
                    }}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        if (!isUndefined(dataListOption?.heading) && !isUndefined(onOptionClick)) {
                          onOptionClick(index);
                        }
                      }
                    }}
                  >
                    {dataListOption?.heading}
                  </div>
                );
              })}
            </div>
          )}

          <input
            ref={ref}
            css={(theme: Theme) => {
              return rangeStyles(backgroundSize, valueNum, listLength, isCustomSlider, theme);
            }}
            id={id}
            name={id}
            min={minNum}
            max={maxNum}
            value={value}
            onChange={onChange}
            type="range"
            list="tickMarks"
            {...(isCustomSlider && {
              'aria-valuetext': valueText,
            })}
            {...inputProps}
          />

          {isCustomSlider && (
            <datalist
              id="tickMarks"
              css={(theme: Theme) => {
                return dataListOption(listLength, theme);
              }}
            >
              {dataListOptions.map((dataListOption, index) => {
                return (
                  <option
                    key={index}
                    value={dataListOption.value}
                    label={dataListOption.label}
                    onClick={() => {
                      return onOptionClick?.(index);
                    }}
                  />
                );
              })}
            </datalist>
          )}
        </div>
      </div>
    );
  },
);
IndicatorRangeInput.displayName = 'IndicatorRangeInput';
