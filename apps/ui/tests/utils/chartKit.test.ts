import { describe, expect, it } from 'vitest'
import { lineChartOptions, linePointRadius } from '@/utils/chartKit'

describe('折线图数值轴上限', () => {
  it('百分比图表固定在 100，不因自动留白扩展到 150', () => {
    const options = lineChartOptions({ yMax: 100 })

    expect(options.scales.y).toMatchObject({ beginAtZero: true, max: 100 })
    expect(options.scales.y).not.toHaveProperty('grace')
  })

  it('无上限指标继续使用自动刻度和顶部留白', () => {
    const options = lineChartOptions()

    expect(options.scales.y).toMatchObject({ beginAtZero: true, grace: '5%' })
    expect(options.scales.y).not.toHaveProperty('max')
  })
})

it('多入口折线悬浮时显示分类和值，包括零次调用', () => {
  const { tooltip } = lineChartOptions({ showLegend: true }).plugins

  expect(tooltip.callbacks.label({ dataset: { label: 'QQ' }, raw: 17 })).toBe('QQ: 17')
  expect(tooltip.callbacks.label({ dataset: { label: '飞书' }, raw: 0 })).toBe('飞书: 0')
})

it('命中率只标出孤立值，保留真实零值，连续线段无常驻圆点', () => {
  expect(linePointRadius([93, null, 0, null, 75, 80, null, 76], '%'))
    .toEqual([3, 0, 3, 0, 0, 0, 0, 3])
  expect(linePointRadius([100], '%')).toEqual([3])
  expect(linePointRadius([5], '次')).toBe(0)
})

it('命中率刻度带百分号，普通刻度保持原格式', () => {
  const ticks = (tickSuffix?: string) => lineChartOptions({ isTok: true, tickSuffix }).scales.y.ticks
  expect(ticks('%').callback?.(50)).toBe('50%')
  expect(ticks().callback?.(50)).toBe('50')
})
