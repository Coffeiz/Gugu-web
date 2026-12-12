// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { CalendarRenderItem } from '@/views/Calendar/domain/calendarTypes'
import {
  capWeekBars,
  dayLayout,
  maxSlots,
  timedLayoutFor,
  weekBars,
  type CalendarLayoutConstants,
} from '@/views/Calendar/utils/calendarLayout'

const constants: CalendarLayoutConstants = {
  headerHeight: 32,
  cellTop: 31,
  bottomPadding: 8,
  barHeight: 20,
  hourHeight: 48,
}

function project(id: string, startDate: string, endDate: string, extra: Partial<CalendarRenderItem> = {}): CalendarRenderItem {
  return {
    id,
    name: id,
    accent: '#7b7fb2',
    calendarType: 'project',
    status: 'active',
    startDate,
    endDate,
    ...extra,
  }
}

function event(id: string, date: string, time: string, endTime: string): CalendarRenderItem {
  return { id, name: id, date, time, endTime, accent: '#7ab8c8', calendarType: 'event' }
}

const week = [1, 2, 3, 4, 5, 6, 7].map(day => ({ iso: `2026-08-0${day}` }))

describe('calendarLayout', () => {
  it('计算跨天项目分行并保持输入不变', () => {
    const input = [
      project('a', '2026-08-01', '2026-08-03'),
      project('b', '2026-08-02', '2026-08-04'),
    ]
    const snapshot = structuredClone(input)

    const result = weekBars(input, week)

    expect(input).toEqual(snapshot)
    expect(result.map(item => [item.id, item.colStart, item.colEnd, item.row])).toEqual([
      ['a', 0, 2, 0],
      ['b', 1, 3, 1],
    ])
    expect(weekBars(input, week)).toEqual(result)
  })

  it('按最大行数截断项目条', () => {
    const bars = weekBars([
      project('long', '2026-07-01', '2026-08-05', { priority: 'high' }),
      project('ends-later', '2026-08-02', '2026-08-04'),
      project('ends-earlier', '2026-08-01', '2026-08-03'),
      project('single', '2026-08-01', '2026-08-01', { status: 'done' }),
    ], week)
    expect(maxSlots(80, constants)).toBe(2)
    expect(bars.map(item => [item.id, item.row])).toEqual([
      ['single', 0],
      ['ends-earlier', 1],
      ['ends-later', 2],
      ['long', 3],
    ])
    expect(capWeekBars(bars, 2).map(item => item.id)).toEqual(['single', 'ends-earlier'])
  })

  it('跨周项目按完整时长排序，不受本周可见段长影响', () => {
    const bars = weekBars([
      project('short', '2026-08-04', '2026-08-07'),
      project('long', '2026-08-07', '2026-09-03'),
      project('disjoint', '2026-08-01', '2026-08-02'),
    ], week)
    expect(bars.map(item => [item.id, item.row])).toEqual([
      ['disjoint', 0],
      ['short', 0],
      ['long', 1],
    ])
  })

  it('隐藏的长项目和当天活动进入更多列表', () => {
    const bars = weekBars([
      project('a', '2026-08-01', '2026-08-03'),
      project('b', '2026-08-02', '2026-08-04'),
      project('single', '2026-08-02', '2026-08-02'),
    ], week)
    const result = dayLayout(
      '2026-08-02',
      capWeekBars(bars, 1),
      bars,
      [event('event', '2026-08-02', '', '')],
      2,
      constants,
    )

    expect(result.paddingTop).toBe(21)
    expect(result.moreCount).toBe(3)
    expect(result.moreItems.map(item => item.id)).toEqual(['a', 'b', 'event'])
  })

  it('按重叠聚簇计算周视图时间活动列', () => {
    const input = [
      event('a', '2026-08-02', '09:00', '10:00'),
      event('b', '2026-08-02', '09:30', '10:30'),
      event('c', '2026-08-02', '11:00', '12:00'),
    ]
    const snapshot = structuredClone(input)
    const result = timedLayoutFor(input, '2026-08-02', 48)

    expect(input).toEqual(snapshot)
    expect(result.map(item => [item.ev.id, item.leftPct, item.widthPct])).toEqual([
      ['a', 0, 50],
      ['b', 50, 50],
      ['c', 0, 100],
    ])
    expect(timedLayoutFor(input, '2026-08-02', 48)).toEqual(result)
  })

  it('周视图活动在实际时段的上下两端保留等距留白，短活动仍可点击', () => {
    const date = '2026-08-02'
    const hourHeight = 48
    const [hour, halfHour, endOfDay] = timedLayoutFor([
      event('hour', date, '02:00', '03:00'),
      event('half', date, '08:30', '09:00'),
      event('short', date, '23:55', '00:00'),
    ], date, hourHeight)

    expect([hour.top - 2 * hourHeight, 3 * hourHeight - hour.top - hour.height]).toEqual([1, 1])
    expect([halfHour.top - 8.5 * hourHeight, 9 * hourHeight - halfHour.top - halfHour.height]).toEqual([1, 1])
    expect(endOfDay.height).toBe(15)
    expect(endOfDay.top + endOfDay.height).toBe(24 * hourHeight - 1)
  })
})
