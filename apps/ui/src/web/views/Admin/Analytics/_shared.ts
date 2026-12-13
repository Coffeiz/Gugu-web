/** Admin 分析页面共用：图表配置、格式化、排除开发者与 BYOK 筛选。 */
import { ref, watch } from 'vue'
import type { Chart } from 'chart.js'
// fmtTok 实现在公共 utils（个人面板趋势图也用）；必须先 import 建立本地绑定再导出——
// 纯 `export { x } from` 转发不创建本地绑定，本模块内部的引用会运行时 ReferenceError。
import { cssVar, fmtTok, lineChartOptions, chartThemeKey } from '@/utils/chartKit'
export { fmtTok }

// ── 排除开发者（全局开关，localStorage 持久，两页共享同一状态）──────────────
const _XD_KEY = 'admin_exclude_dev'
export const excludeDev = ref(localStorage.getItem(_XD_KEY) === '1')
watch(excludeDev, v => localStorage.setItem(_XD_KEY, v ? '1' : '0'))
const _BYOK_KEY = 'admin_include_byok'
export const includeByok = ref(localStorage.getItem(_BYOK_KEY) === '1')
watch(includeByok, v => localStorage.setItem(_BYOK_KEY, v ? '1' : '0'))
/** 拼到请求 query 上（首参用 ?，已有 query 用 &） */
export function xdQuery(prefix: '?' | '&' = '?'): string {
  return excludeDev.value ? `${prefix}exclude_dev=true` : ''
}

export function usageQuery(prefix: '?' | '&' = '?'): string {
  const params = new URLSearchParams()
  if (excludeDev.value) params.set('exclude_dev', 'true')
  if (includeByok.value) params.set('include_byok', 'true')
  const query = params.toString()
  return query ? `${prefix}${query}` : ''
}

// ── 颜色 ─────────────────────────────────────────────────────────────────────
export const BLUE  = 'rgba(123,127,178,1)'
export const AMBER = 'rgba(201,148,58,1)'
export const TEAL  = 'rgba(90,158,136,1)'
export const CORAL = 'rgba(180,100,100,1)'

export const donutColors = [
  'rgba(123,127,178,0.85)',
  'rgba(90,158,136,0.85)',
  'rgba(201,148,58,0.85)',
  'rgba(180,100,100,0.85)',
  'rgba(100,160,210,0.85)',
  'rgba(160,130,200,0.85)',
]

// ── 格式化 ───────────────────────────────────────────────────────────────────
export function sumArr(arr?: number[]): number { return arr?.reduce((a, b) => a + b, 0) ?? 0 }
export function dailyAvg(arr?: number[]): string {
  if (!arr?.length) return '0'
  return (sumArr(arr) / arr.length).toFixed(1)
}
export function pct(rate: number): string { return (rate * 100).toFixed(1) }
export function convRate(prev: number, curr: number): string {
  if (!prev) return '—'
  return (curr / prev * 100).toFixed(1) + '%'
}

// ── Chart.js ────────────────────────────────────────────────────────────────
export const crosshairPlugin = {
  id: 'crosshair',
  beforeDatasetsDraw(chart: Chart<'line'>) {
    const active = chart.tooltip?.getActiveElements()[0]
    if (!active) return
    const { ctx, chartArea } = chart
    const { x } = active.element
    if (!Number.isFinite(x) || x < chartArea.left || x > chartArea.right) return
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(x, chartArea.top)
    ctx.lineTo(x, chartArea.bottom)
    ctx.lineWidth = 1
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.setLineDash([])
    ctx.stroke()
    ctx.restore()
  },
}
export const chartPlugins = [crosshairPlugin]

export function mkDataset(data: number[], color: string) {
  return {
    data,
    borderColor: color,
    backgroundColor(ctx: any) {
      const chart = ctx.chart
      const { chartArea, ctx: c } = chart
      if (!chartArea) return color.replace(',1)', ',0.15)')
      const grad = c.createLinearGradient(0, chartArea.top, 0, chartArea.bottom)
      grad.addColorStop(0, color.replace(',1)', ',0.28)'))
      grad.addColorStop(0.6, color.replace(',1)', ',0.08)'))
      grad.addColorStop(1, color.replace(',1)', ',0.0)'))
      return grad
    },
    fill: true,
    tension: 0.45,
    pointRadius: 0,
    pointHoverRadius: 4,
    pointBackgroundColor: color,
    pointBorderColor: 'rgba(14,14,28,0.85)',
    pointBorderWidth: 1.5,
    borderWidth: 1.5,
    clip: 10,   // 允许越出绘图区绘制：贴边 hover 点不被裁半
  }
}

/** 读取设计 token 的计算值（chart.js canvas 不继承 CSS 颜色，需运行时解析）。 */
export function lineOpts(isTok: boolean, showLegend = false) {
  // 统一走公共折线图工厂（令牌配色 + 首尾点对齐 + tooltip 防重叠）。
  return lineChartOptions({ isTok, showLegend })
}

export function donutOpts() {
  void chartThemeKey.value   // 主题/调色板切换时让模板渲染依赖失效，重新解析令牌色
  return {
    responsive: true,
    maintainAspectRatio: true,
    cutout: '68%',
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: cssVar('--surface-floating', 'rgba(15,15,30,0.95)'),
        borderColor: cssVar('--border-subtle', 'rgba(255,255,255,0.1)'),
        borderWidth: 1,
        titleColor: cssVar('--chart-tick', 'rgba(255,255,255,0.6)'),
        bodyColor: cssVar('--content-primary', 'rgba(255,255,255,0.85)'),
        padding: 10,
      },
    },
  }
}
