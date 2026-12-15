import type { ChartRequest } from './render.js'
import type { Document as XmlDocument, Element as XmlElement } from '@xmldom/xmldom'
type Colors = ReturnType<typeof resolveMermaidThemeColors>
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { Resvg } from '@resvg/resvg-js'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { createHTMLWindow } from 'svgdom'
import { normalizeMermaidEdgeLabelBounds, normalizeMermaidEdgeStyles, normalizeMermaidKanbanSectionColors, normalizeMermaidKanbanSectionTitles, normalizeMermaidMindmapRootLabel, normalizeMermaidNodeCorners, normalizeMermaidRasterColors, normalizeMermaidRasterText, normalizeMermaidRasterTextContrast, normalizeMermaidStateDiagramLabelAlignment, normalizeMermaidTimelineSectionColors } from './svg-style.js'
import { calculateMathRasterDimensions, calculateMermaidRasterDimensions } from './raster-dimensions.js'
import { prepareMermaidDiagramSource, restoreMermaidDiagramLabels } from './diagram-source.js'
import { createMermaidThemeConfig, resolveMermaidThemeColors } from './theme.js'

const MAX_SOURCE_CHARS = 20_000
const MAX_CHARTS = 4
const MAX_SVG_BYTES = 5 * 1024 * 1024
const MAX_PNG_BYTES = 3 * 1024 * 1024
const MATH_IMAGE_PADDING = 16
const CJK_FONT_FILE = fileURLToPath(new URL('../assets/NotoSansSC-VariableFont_wght.ttf', import.meta.url))
if (!existsSync(CJK_FONT_FILE)) throw new Error('cjk_font_unavailable')
const FORBIDDEN_SVG_ELEMENTS = new Set([
  'a', 'animate', 'animatemotion', 'animatetransform', 'audio', 'foreignobject',
  'iframe', 'image', 'script', 'set', 'video',
])

let mathJaxPromise: Promise<typeof import('mathjax').default> | undefined
async function initializeMath() {
  if (mathJaxPromise) return mathJaxPromise
  const mathJaxRequire = createRequire(import.meta.resolve('mathjax'))
  mathJaxPromise = (async () => {
    // MathJax 的 Node 启动阶段必须选择 lite adaptor。
    const globals = ['window', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
    for (const [key] of globals) Reflect.deleteProperty(globalThis, key)
    try {
      const { default: MathJax } = await import('mathjax')
      await MathJax.init({
        loader: {
          load: ['input/tex', 'output/svg'],
          // Windows盘符不是ESM URL；转换本地绝对路径，保留包名/file:的正常解析。
          require: (file: string) => import(file.startsWith('file:') ? file : pathToFileURL(mathJaxRequire.resolve(file)).href),
          // stdout仅允许长度前缀PNG帧，不能让MathJax默认日志泄露路径或污染协议。
          failed: () => { throw new Error('mathjax_initialization_failed') },
        },
        startup: { typeset: false },
        tex: { packages: ['base', 'ams'], maxBuffer: MAX_SOURCE_CHARS, maxMacros: 500 },
        svg: { fontCache: 'none' },
      })
      return MathJax
    } finally {
      for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      }
    }
  })()
  return mathJaxPromise
}

const window = createHTMLWindow()
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  enumerable: true,
  value: window,
  writable: true,
})
globalThis.document = window.document
for (const key of [
  'window', 'document', 'navigator', 'HTMLElement', 'SVGElement', 'Element', 'Node',
  'DOMParser', 'XMLSerializer', 'MutationObserver', 'CSSStyleSheet', 'getComputedStyle',
]) {
  if (key in window) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      enumerable: true,
      value: Reflect.get(window, key),
      writable: true,
    })
  }
}
// svgdom 提供 parentNode，但没有实现浏览器标准的 parentElement；Mermaid Gantt
// 会通过它读取父容器宽度。补齐 DOM 语义后，未提供 offsetWidth 时 Mermaid 会用默认宽度。
Object.defineProperty(window.Element.prototype, 'parentElement', {
  configurable: true,
  get() {
    const parent = this.parentNode
    return parent?.nodeType === 1 ? parent : null
  },
})
// Mermaid 12.1 的 block 布局会 JSON.stringify 尺寸对象，其中保留了 D3 selection。
// 浏览器原生 DOM 节点没有可枚举的循环引用字段；svgdom 会枚举 ownerDocument，导致循环引用异常。
// 让 svgdom 节点按浏览器节点的 JSON 行为序列化，供 Mermaid 内部诊断字符串使用。
if (window.Node?.prototype && typeof Reflect.get(window.Node.prototype, 'toJSON') !== 'function') {
  Object.defineProperty(window.Node.prototype, 'toJSON', {
    configurable: true,
    value() {
      return {}
    },
  })
}
// svgdom 的 getBBox 会漏算 flowchart 多行标签的行高，也会低估中文字符宽度，导致节点过窄；
// Resvg 再按完整字体绘制时，文字会穿出节点。测量阶段补齐行高和中文宽度，让 Mermaid 同步调整布局。
const originalGetTextBBox = window.SVGGraphicsElement.prototype.getBBox
const fullWidthTextCharacter = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff01-\uff60]/u
function estimateRasterTextWidth(text: string, fontSize: number) {
  return [...text].reduce((width, character) => {
    if (fullWidthTextCharacter.test(character)) return width + fontSize
    if (/\s/u.test(character)) return width + fontSize * 0.33
    if (/[ilI.,:;'|!]/u.test(character)) return width + fontSize * 0.32
    if (/[MW@%]/u.test(character)) return width + fontSize * 0.85
    if (character === '→') return width + fontSize * 0.95
    return width + fontSize * 0.56
  }, 0)
}
function inEdgeLabels(element: Element) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.getAttribute('class')?.split(/\s+/).includes('edgeLabels')) return true
  }
  return false
}

// Mermaid Kanban 在逐词拆行时会直接测量内层 tspan。svgdom 的原始字宽不含中文字宽，
// 导致混排项目名在计算阶段被判断为可放进单行，最终光栅化后溢出卡片。
const textContentPrototype = window.SVGTextContentElement?.prototype
const originalGetComputedTextLength = textContentPrototype?.getComputedTextLength
if (textContentPrototype && typeof originalGetComputedTextLength === 'function') {
  Object.defineProperty(textContentPrototype, 'getComputedTextLength', {
    configurable: true,
    value() {
      const originalWidth = originalGetComputedTextLength.call(this)
      const text = this.textContent || ''
      // 连线分词测宽时 svgdom 可能只计入部分内层 tspan，导致长英文行没有换行。
      const edgeLine = this.getAttribute('class')?.split(/\s+/).includes('text-outer-tspan') && inEdgeLabels(this)
      if (!edgeLine && !fullWidthTextCharacter.test(text)) return originalWidth
      const fontSize = Number.parseFloat(window.getComputedStyle(this).fontSize || '16') || 16
      return Math.max(originalWidth, estimateRasterTextWidth(text, fontSize))
    },
  })
}
function getIshikawaTextAnchor(element: Element) {
  const classes = ` ${element.getAttribute('class') || ''} `
  if (classes.includes(' ishikawa-head-label ') || classes.includes(' ishikawa-label cause ')) return 'middle'
  return classes.includes(' ishikawa-label ') ? 'end' : null
}

function expandTextBounds(bounds: DOMRect, width: number, textAnchor: string, anchorX: number) {
  let x = bounds.x
  if (Number.isFinite(anchorX)) {
    if (textAnchor === 'middle') x = anchorX - width / 2
    else if (textAnchor === 'end') x = anchorX - width
    else x = anchorX
  } else if (textAnchor === 'middle') {
    x = bounds.x + bounds.width / 2 - width / 2
  } else if (textAnchor === 'end') {
    x = bounds.x + bounds.width - width
  }
  return { ...bounds, x, left: x, width, right: x + width }
}

function getIshikawaTextBounds(element: Element, bounds: DOMRect, width: number) {
  const textAnchor = getIshikawaTextAnchor(element)
  if (!textAnchor) return null
  const attributeAnchor = Number.parseFloat(element.getAttribute('x') || '')
  const lineAnchor = [...element.getElementsByTagName('tspan')]
    .map(line => Number.parseFloat(line.getAttribute('x') || ''))
    .find(Number.isFinite)
  const anchorX = Number.isFinite(attributeAnchor) ? attributeAnchor : lineAnchor ?? NaN
  return Number.isFinite(anchorX) ? expandTextBounds(bounds, width, textAnchor, anchorX) : null
}

Object.defineProperty(window.SVGGraphicsElement.prototype, 'getBBox', {
  configurable: true,
  value(this: SVGGraphicsElement) {
    const bounds = originalGetTextBBox.call(this)
    if (this.nodeName !== 'text') return bounds

    const positionedLines = Array.from(this.childNodes || []).filter((child) =>
      child.nodeType === 1 && 'hasAttribute' in child && typeof child.hasAttribute === 'function' &&
      'localName' in child && child.localName === 'tspan' &&
      (child.hasAttribute('y') || child.hasAttribute('dy')),
    )
    const computedFontSize = window.getComputedStyle(this).fontSize
    const fontSize = Number.parseFloat(computedFontSize || this.style.fontSize || this.getAttribute('font-size') || '16') || 16
    const lines = positionedLines.length
      ? positionedLines.map(line => line.textContent || '')
      : [this.textContent || '']
    // Mermaid 按文字包围盒中心平移连线标签。嵌套词段的原始包围盒偏向右侧，
    // 这里以行锚点为中心，让布局和最终绘制使用同一个中心。
    if (this.getAttribute('text-anchor') === 'middle' && positionedLines.length && inEdgeLabels(this)) {
      const width = Math.max(...lines.map(line => estimateRasterTextWidth(line, fontSize)), bounds.width)
      const height = Math.max(bounds.height, lines.length * fontSize * 1.1)
      return { ...expandTextBounds(bounds, width, 'middle', 0), y: -height / 2, top: -height / 2, bottom: height / 2, height }
    }
    const containsFullWidthText = lines.some(line => [...line].some(character => fullWidthTextCharacter.test(character)))
    const measuredWidth = containsFullWidthText
      ? Math.max(...lines.map(line => estimateRasterTextWidth(line, fontSize)))
      : bounds.width
    const height = positionedLines.length >= 2 ? positionedLines.length * fontSize * 1.1 : bounds.height
    // 鱼骨图把 text-anchor 写在 SVG 样式表里，svgdom 的 getBBox 看不到该 CSS；
    // 它会把居中/右对齐标签当成从 x 起绘制，错误计算鱼头位置、骨刺间距和 viewBox。
    const width = Math.max(bounds.width, measuredWidth)
    const ishikawaBounds = getIshikawaTextBounds(this, bounds, width)
    if (measuredWidth <= bounds.width && height <= bounds.height && !ishikawaBounds) return bounds
    return {
      ...(ishikawaBounds || expandTextBounds(
        bounds,
        width,
        this.getAttribute('text-anchor') || this.style?.textAnchor || 'start',
        NaN,
      )),
      y: positionedLines.length >= 2 ? Math.min(bounds.y, -height / 2) : bounds.y,
      height,
    }
  },
})
// d3-selection 的 Sankey 节点 join 依赖 compareDocumentPosition；svgdom 未实现它，
// 这里按 DOM 祖先链补齐节点顺序关系，供光栅化器使用。
if (window.Node?.prototype && typeof window.Node.prototype.compareDocumentPosition !== 'function') {
  Object.defineProperty(window.Node.prototype, 'compareDocumentPosition', {
    configurable: true,
    value(this: Node, other: Node) {
      if (this === other) return 0
      const thisAncestors = []
      const otherAncestors = []
      for (let node: Node | null = this; node; node = node.parentNode) thisAncestors.unshift(node)
      for (let node: Node | null = other; node; node = node.parentNode) otherAncestors.unshift(node)
      if (thisAncestors[0] !== otherAncestors[0]) return 1 | 32

      let commonIndex = 0
      while (
        commonIndex < thisAncestors.length && commonIndex < otherAncestors.length &&
        thisAncestors[commonIndex] === otherAncestors[commonIndex]
      ) commonIndex += 1
      if (commonIndex === thisAncestors.length) return 4 | 16
      if (commonIndex === otherAncestors.length) return 2 | 8

      const parent = thisAncestors[commonIndex - 1]
      const siblings: Node[] = Array.from(parent.childNodes || [])
      return siblings.indexOf(thisAncestors[commonIndex]) < siblings.indexOf(otherAncestors[commonIndex])
        ? 4
        : 2
    },
  })
}
if (!globalThis.CSSStyleSheet) Reflect.set(globalThis, 'CSSStyleSheet', class {
  cssRules: { cssText: string }[] = []
  insertRule(rule: string, index = this.cssRules.length) {
    this.cssRules.splice(index, 0, { cssText: String(rule) })
    return index
  }
  replaceSync(css: string) {
    this.cssRules = css ? [{ cssText: String(css) }] : []
  }
})
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0)
globalThis.cancelAnimationFrame = (handle) => clearTimeout(handle)
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

// 单公式请求不应加载整套Mermaid/布局引擎；单图表请求也不初始化MathJax。
// 仍使用同一个受限进程、原时限与逐图安全校验，不缓存跨用户的源码或渲染状态。
let mermaid: typeof import('mermaid').default
let zenumlRegistered = false
async function initializeMermaid(charts: ChartRequest['charts'], colors: Colors) {
  mermaid ??= (await import('mermaid')).default
  if (!zenumlRegistered && charts.some(chart => chart.type === 'mermaid' && /^\s*zenuml\b/im.test(chart.source))) {
    // ZenUML 在模块加载时读取站点和主题偏好。离线渲染只使用默认主题，禁止访问宿主存储。
    Object.defineProperties(globalThis, {
      location: { configurable: true, value: new URL('about:blank') },
      localStorage: { configurable: true, value: Object.freeze({ getItem: () => null }) },
    })
    const { default: zenuml } = await import('@mermaid-js/mermaid-zenuml')
    await mermaid.registerExternalDiagrams([zenuml])
    zenumlRegistered = true
  }
  mermaid.initialize({
    startOnLoad: false,
    // 输出只会进入 Resvg，不会作为 SVG 回传浏览器；对 Mermaid loose 模式产生的
    // SVG 做严格元素/属性校验，拒绝链接、脚本、动画、HTML 与外部资源。
    securityLevel: 'loose',
    // Mermaid 的 Journey 默认使用 foreignObject 包裹标签；IM 图片渲染拒绝 HTML 节点，
    // 改用 SVG 文字，避免整张图被安全校验拒绝。
    journey: { textPlacement: 'svg' },
    // 时序图的 actor/message/note 有独立字体配置，themeVariables.fontFamily 和 themeCSS
    // 不会覆盖其默认的 Trebuchet + 400；显式指定可变字体和栅格化需要的字重。
    sequence: {
      actorFontFamily: '"Noto Sans SC", sans-serif',
      actorFontWeight: 600,
      messageFontFamily: '"Noto Sans SC", sans-serif',
      messageFontWeight: 600,
      noteFontFamily: '"Noto Sans SC", sans-serif',
      noteFontWeight: 600,
    },
    suppressErrorRendering: true,
    maxTextSize: MAX_SOURCE_CHARS,
    maxEdges: 1_000,
    secure: [
      'secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering',
      'maxEdges', 'htmlLabels', 'theme', 'themeVariables', 'themeCSS', 'flowchart', 'journey', 'sequence', 'look', 'layout',
    ],
    ...createMermaidThemeConfig(colors, '"Noto Sans SC", sans-serif'),
  })
}

function diagramType(source: string) {
  const body = source.replace(/^\s*---\s*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '')
  const firstLine = body.split(/\r?\n/).find((line) => line.trim()) || ''
  const match = firstLine.trim().match(/^([a-z][a-z0-9-]*)\b/i)
  return match?.[1].toLowerCase() || 'unknown'
}

async function renderMathSvg(source: string) {
  const mathJax = await initializeMath()
  mathJax.texReset()
  const container = await mathJax.tex2svgPromise(source, { display: true })
  const svg = mathJax.startup.adaptor.firstChild(container)
  if (!svg || mathJax.startup.adaptor.kind(svg) !== 'svg') throw new Error('svg_dimensions_missing')
  return mathJax.startup.adaptor.outerHTML(svg)
}

function getSvgViewBoxDimensions(root: Element) {
  const viewBox = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  if (!viewBox || viewBox.length !== 4 || !viewBox.every(Number.isFinite)) {
    throw new Error('svg_dimensions_missing')
  }
  const [, , width, height] = viewBox
  if (width < 1 || height < 1) throw new Error('svg_dimensions_missing')
  return viewBox
}

function addMathImagePadding(root: Element, padding: number) {
  const [x, y, width, height] = getSvgViewBoxDimensions(root)
  root.setAttribute(
    'viewBox',
    `${x - padding} ${y - padding} ${width + padding * 2} ${height + padding * 2}`,
  )
  return { width: width + padding * 2, height: height + padding * 2 }
}

let bundledFont: ReturnType<typeof import('fontkit').openSync> | undefined
async function needsSystemFonts(document: XmlDocument) {
  for (const label of document.getElementsByTagName('text')) {
    const value = label.textContent || ''
    // Emoji 组合依赖字形序列，不能只按单个码点判断覆盖。
    if (/[\p{Extended_Pictographic}\u200D\uFE0E\uFE0F\u20E3]/u.test(value)) return true
    for (const character of value) {
      if (/\s/u.test(character)) continue
      bundledFont ??= (await import('fontkit')).openSync(CJK_FONT_FILE)
      if (!bundledFont.hasGlyphForCodePoint(character.codePointAt(0)!)) return true
    }
  }
  return false
}

function clearDocument() {
  for (const container of [document.head, document.body]) {
    while (container?.firstChild) container.removeChild(container.firstChild)
  }
}

async function renderRequest(request: ChartRequest | string[]) {
  const charts = Array.isArray(request) ? request.map((source) => ({ type: 'mermaid' as const, source })) : request?.charts
  const colors = resolveMermaidThemeColors(Array.isArray(request) ? {} : request?.theme)
  if (
    !Array.isArray(charts) || charts.length > MAX_CHARTS ||
    charts.some((chart) => !chart || !['mermaid', 'math'].includes(chart.type)
      || typeof chart.source !== 'string' || !chart.source || chart.source.length > MAX_SOURCE_CHARS)
  ) throw new Error('input_too_large')

  if (charts.some(chart => chart.type === 'math')) await initializeMath()
  if (charts.some(chart => chart.type === 'mermaid')) await initializeMermaid(charts, colors)
  const frames = []
  try {
    for (let index = 0; index < charts.length; index += 1) {
      frames.push(await renderDiagram(charts[index], colors, index))
    }
    return frames
  } finally {
    clearDocument()
  }
}

async function renderDiagram(chart: ChartRequest['charts'][number], colors: Colors, index: number) {
  let png: Buffer = Buffer.alloc(0)
  const chartType = chart.type
  const prepared = chartType === 'mermaid'
    ? prepareMermaidDiagramSource(chart.source, { forRasterizer: true })
    : { source: chart.source, labels: {} }
  const source = prepared.source
  const type = chartType === 'mermaid' ? diagramType(source) : 'math'
  try {
    let svg
    if (chartType === 'math') {
      svg = await renderMathSvg(source)
    } else {
      try {
        ({ svg } = await mermaid.render(`gugu-${process.pid}-${index}`, source))
      } catch {
        throw new Error('diagram_parse_or_render_failed')
      }
    }
    if (Buffer.byteLength(svg, 'utf8') > MAX_SVG_BYTES) throw new Error('svg_too_large')
    const document = new DOMParser({
      errorHandler: (level) => {
        if (level !== 'warning') throw new Error('invalid_svg')
      },
    }).parseFromString(svg, 'image/svg+xml')
    const root = document.documentElement as (XmlElement & Element) | null
    if (!root || root.localName.toLowerCase() !== 'svg') {
      throw new Error('invalid_svg')
    }
    if (chartType === 'mermaid') {
      normalizeMermaidStateDiagramLabelAlignment(root)
      normalizeMermaidMindmapRootLabel(root)
      restoreMermaidDiagramLabels(root, prepared.labels)
      normalizeMermaidNodeCorners(root)
      if (type === 'kanban') {
        normalizeMermaidKanbanSectionColors(root)
        normalizeMermaidKanbanSectionTitles(root)
      }
      if (type === 'timeline' || type === 'timeline-beta') normalizeMermaidTimelineSectionColors(root)
      normalizeMermaidEdgeLabelBounds(root)
      normalizeMermaidRasterColors(root)
      const colorAllText = ['sequencediagram', 'journey', 'kanban'].includes(type)
      normalizeMermaidRasterText(root, colors.primaryTextColor, {
        allText: true,
        fontFamily: 'Noto Sans SC',
        fontWeight: type === 'ishikawa-beta' ? 700 : 600,
        strokeWidth: type === 'ishikawa-beta' ? '0.6px' : '0.4px',
        colorAllText,
        strokeAllText: true,
      })
      // 这些图表的标签与底色形状分组不同，按主题着色以免把卡片误判成深色底。
      if (!colorAllText) {
        normalizeMermaidRasterTextContrast(root, colors.primaryTextColor)
      }
      normalizeMermaidEdgeStyles(root, colors.arrowheadColor)
    } else {
      root.setAttribute('color', colors.primaryTextColor)
    }
    for (const element of document.getElementsByTagName('*')) {
      if (element.namespaceURI !== 'http://www.w3.org/2000/svg') {
        throw new Error('non_svg_content_rejected')
      }
      if (!element.localName || FORBIDDEN_SVG_ELEMENTS.has(element.localName.toLowerCase())) {
        throw new Error('active_svg_content_rejected')
      }
      for (const attribute of element.attributes) {
        const name = attribute.name.toLowerCase()
        const value = attribute.value
        if (
          name === 'href' || name.endsWith(':href') || /^on[a-z]/i.test(name) ||
          /javascript\s*:/i.test(value)
        ) {
          throw new Error('unsafe_svg_attribute_rejected')
        }
        for (const match of value.matchAll(/url\(([^)]*)\)/gi)) {
          const target = match[1].trim().replace(/^(["'])(.*)\1$/, '$2').trim()
          if (!target.startsWith('#')) throw new Error('external_svg_reference_rejected')
        }
      }
      if (element.localName.toLowerCase() === 'style') {
        const css = element.textContent || ''
        if (/@import|@font-face|expression\s*\(|behavior\s*:/i.test(css)) {
          throw new Error('unsafe_svg_css_rejected')
        }
      }
    }

    let dimensions
    if (chartType === 'math') {
      dimensions = addMathImagePadding(root, MATH_IMAGE_PADDING)
    }
    const serializer = new XMLSerializer()
    const renderOptions = {
      background: colors.background,
      font: {
        loadSystemFonts: await needsSystemFonts(document),
        fontFiles: [CJK_FONT_FILE],
        defaultFontFamily: 'Noto Sans SC',
        sansSerifFamily: 'Noto Sans SC',
      },
    }
    if (chartType === 'mermaid') {
      const [originalX, , originalWidth, originalHeight] = getSvgViewBoxDimensions(root)
      let width = originalWidth, height = originalHeight
      root.setAttribute('width', String(width))
      root.setAttribute('height', String(height))
      const bounds = new Resvg(serializer.serializeToString(root), renderOptions).getBBox()
      if (bounds && [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)
        && bounds.width > 0 && bounds.height > 0) {
        // 按光栅器的可见内容边界在四周各留 10 个 SVG 单位，避免 Mermaid 的布局留白偏向一侧。
        // Sankey 的横向测量范围大于实际绘制区域，保留其原有的专用宽度。
        const x = type === 'sankey' ? originalX : bounds.x - 10
        if (type !== 'sankey') width = bounds.width + 20
        height = bounds.height + 20
        root.setAttribute('viewBox', `${x} ${bounds.y - 10} ${width} ${height}`)
      }
      dimensions = { width, height }
    }
    if (!dimensions) throw new Error('svg_dimensions_missing')
    const width = Math.ceil(dimensions.width)
    const height = Math.ceil(dimensions.height)
    const raster = chartType === 'math'
      ? calculateMathRasterDimensions(width, height)
      : calculateMermaidRasterDimensions(width, height)
    root.setAttribute('width', String(raster.width))
    root.setAttribute('height', String(raster.height))
    try {
      png = new Resvg(serializer.serializeToString(root), renderOptions).render().asPng()
    } catch {
      throw new Error('png_conversion_failed')
    }
    if (png.byteLength > MAX_PNG_BYTES) throw new Error('png_too_large')
  } catch (error) {
    const knownReasons = new Set([
      'diagram_parse_or_render_failed', 'svg_too_large', 'invalid_svg',
      'non_svg_content_rejected', 'active_svg_content_rejected',
      'unsafe_svg_attribute_rejected', 'external_svg_reference_rejected',
      'unsafe_svg_css_rejected', 'svg_dimensions_missing', 'pixel_limit_exceeded',
      'png_conversion_failed', 'png_too_large',
    ])
    const reason = error instanceof Error && knownReasons.has(error.message) ? error.message : 'render_failed'
    process.stderr.write(
      `CHART_RENDER_FAILURE index=${index} type=${type} reason=${reason}\n`,
    )
    png = Buffer.alloc(0)
  }
  return png
}

async function writeFrame(png: Buffer, persistent: boolean) {
  const header = Buffer.alloc(persistent ? 8 : 4)
  header.writeUInt32BE(png.byteLength)
  if (persistent) header.writeUInt32BE(Math.min(process.memoryUsage.rss(), 0xffffffff), 4)
  await new Promise<void>((resolve, reject) => {
    process.stdout.write(Buffer.concat([header, png]), error => error ? reject(error) : resolve())
  })
}

const maxInputBytes = MAX_SOURCE_CHARS * MAX_CHARTS * 4 + 1024
if (process.argv.includes('--persistent')) {
  let buffered = Buffer.alloc(0)
  for await (const chunk of process.stdin) {
    buffered = Buffer.concat([buffered, chunk])
    let end
    while ((end = buffered.indexOf(10)) >= 0) {
      if (end > maxInputBytes) throw new Error('input_too_large')
      const request = JSON.parse(buffered.subarray(0, end).toString('utf8'))
      buffered = end + 1 === buffered.length ? Buffer.alloc(0) : buffered.subarray(end + 1)
      if (request?.charts?.length !== 1) throw new Error('invalid_persistent_request')
      const [png] = await renderRequest(request)
      await writeFrame(png, true)
    }
    if (buffered.length > maxInputBytes) throw new Error('input_too_large')
  }
  if (buffered.length) throw new Error('incomplete_persistent_request')
} else {
  const input = await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    process.stdin.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_SOURCE_CHARS * MAX_CHARTS * 4 + 1024) {
        reject(new Error('input_too_large'))
        process.stdin.destroy()
        return
      }
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
    })
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    process.stdin.on('error', reject)
  })
  for (const png of await renderRequest(JSON.parse(input))) await writeFrame(png, false)
}
