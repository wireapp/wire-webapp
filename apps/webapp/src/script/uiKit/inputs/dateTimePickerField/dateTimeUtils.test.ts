import {parseDate} from '@internationalized/date';
import {describe, expect, it} from 'vitest';

import {combineDateAndTime} from './dateTimeUtils';

describe('combineDateAndTime', () => {
  it.each([2, 20, 202, 2027])('preserves typed year %s', year => {
    const date = parseDate(`${String(year).padStart(4, '0')}-08-17`);
    const combined = combineDateAndTime(date, {value: '2:30 PM', label: '2:30 PM'});

    expect(combined?.getFullYear()).toBe(year);
    expect(combined?.getMonth()).toBe(7);
    expect(combined?.getDate()).toBe(17);
    expect(combined?.getHours()).toBe(14);
    expect(combined?.getMinutes()).toBe(30);
  });
});
