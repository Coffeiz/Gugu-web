import { expect, it } from 'vitest'
import { chinaHolidayType } from '@/utils/chinaHolidays'

it.each([
  ['2024-02-09', null],
  ['2024-02-18', 'workday'],
  ['2025-05-31', 'holiday'],
  ['2025-06-02', 'holiday'],
  ['2026-01-04', 'workday'],
  ['2026-10-04', 'holiday'],
  ['2026-12-06', null],
  ['2027-01-01', 'holiday'],
  ['2027-01-31', 'workday'],
  ['2027-10-08', null],
  ['2028-01-01', null],
] as const)('按已公布的安排标记 %s', (date, expected) => {
  expect(chinaHolidayType(date, 'zh-CN')).toBe(expected)
})
