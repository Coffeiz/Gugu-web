import { expect, test } from '@playwright/test'

const palettes = ['neutral', 'cafe', 'red', 'blue', 'green']

test('所有浅色配色和材质下的分隔线与虚线边界都有可见对比', async ({ page }) => {
  await page.goto('/skills')
  await expect(page.locator('.skills-panel')).toBeVisible()

  const samples = await page.evaluate((palettes) => {
    const root = document.documentElement
    const previous = {
      theme: root.dataset.theme,
      family: root.dataset.family,
      palette: root.dataset.palette,
    }
    const probe = document.createElement('div')
    probe.style.cssText = [
      'position:fixed',
      'left:-10000px',
      'top:0',
      'width:100px',
      'height:8px',
      'border-top:1px solid var(--content-divider)',
      'border-bottom:1px dashed var(--content-outline)',
    ].join(';')
    document.body.append(probe)

    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建颜色对比画布')

    const distanceFromWhite = (color: string) => {
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
      return Math.sqrt((255 - red) ** 2 + (255 - green) ** 2 + (255 - blue) ** 2)
    }

    try {
      return palettes.flatMap(palette => ['mono'].map(family => {
        root.dataset.theme = 'light'
        root.dataset.family = family
        root.dataset.palette = palette
        const style = getComputedStyle(probe)
        return {
          palette,
          family,
          solidDividerDistance: distanceFromWhite(style.borderTopColor),
          dashedOutlineDistance: distanceFromWhite(style.borderBottomColor),
        }
      }))
    } finally {
      probe.remove()
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete root.dataset[key]
        else root.dataset[key] = value
      }
    }
  }, palettes)

  for (const sample of samples) {
    expect(
      sample.solidDividerDistance,
      `${sample.palette}/${sample.family} 浅色分隔线不应融入白色背景`,
    ).toBeGreaterThanOrEqual(10)
    expect(
      sample.dashedOutlineDistance,
      `${sample.palette}/${sample.family} 浅色虚线边界不应融入白色背景`,
    ).toBeGreaterThanOrEqual(10)
  }
})

test('日历侧栏的组间分隔线跟随主题内容色，不受卡片描边样式覆盖', async ({ page }) => {
  await page.goto('/calendar')
  const sidebar = page.locator('.cal-sidebar')
  await expect(sidebar).toBeVisible()
  const dividers = sidebar.locator('.sidebar-divider')
  await expect(dividers).toHaveCount(3)

  const samples = await dividers.evaluateAll((lines, palettes) => {
    const root = document.documentElement
    const previous = { theme: root.dataset.theme, family: root.dataset.family, palette: root.dataset.palette }
    const reference = document.createElement('span')
    reference.style.cssText = 'position:absolute;background-color:var(--content-divider)'
    lines[0].parentElement!.append(reference)

    try {
      return ['light', 'dark'].flatMap(theme => ['mono'].flatMap(family => palettes.map(palette => {
        Object.assign(root.dataset, { theme, family, palette })
        return {
          name: `${theme}/${family}/${palette}`,
          expectedColor: getComputedStyle(reference).backgroundColor,
          colors: lines.map(line => getComputedStyle(line).backgroundColor),
        }
      })))
    } finally {
      reference.remove()
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete root.dataset[key]
        else root.dataset[key] = value
      }
    }
  }, palettes)

  for (const { name, colors, expectedColor } of samples) {
    expect(colors, `${name} 日历侧栏三个分隔线颜色`).toEqual(Array(3).fill(expectedColor))
  }
})

test.describe('笔记表格', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('Markdown 预览的边线、表头与隔行底色跟随主题，悬停不改写底色', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/e2e/fixtures/mind-table.html')
    const cells = page.locator('#preview tr > :first-child')
    await expect(cells).toHaveCount(4)
    await cells.nth(2).hover()
    for (const theme of ['light', 'dark']) {
      const colors = await cells.evaluateAll((nodes, mode) => {
        document.documentElement.dataset.theme = mode
        const sample = document.createElement('span')
        sample.style.cssText = 'border: 1px solid var(--border-document-table); background: var(--surface-soft); color: var(--surface-soft-hover)'
        nodes[0].append(sample)
        const reference = getComputedStyle(sample)
        const result = {
          borders: nodes.map(node => getComputedStyle(node).borderTopColor),
          widths: nodes.map(node => getComputedStyle(node).borderTopWidth),
          fills: nodes.map(node => getComputedStyle(node).backgroundColor),
          hover: nodes.map(node => getComputedStyle(node, '::after').opacity),
          border: reference.borderTopColor,
          header: reference.backgroundColor,
          stripe: reference.color,
        }
        sample.remove()
        return result
      }, theme)
      expect(colors.widths).toEqual(Array(4).fill('1px'))
      expect(colors.borders).toEqual(Array(4).fill(colors.border))
      expect(colors.fills[0]).toBe(colors.header)
      expect(colors.fills[1]).toBe(colors.fills[3])
      expect(colors.fills[2]).toBe(colors.stripe)
      expect(colors.fills[1]).not.toBe(colors.fills[2])
      expect(colors.hover).toEqual(['0', '0', '1', '0'])
    }
  })

  test('跨表头、普通行与深色条纹拖选，悬停和选区各自保留，取消后恢复底色', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/e2e/fixtures/mind-table.html')
    const cells = page.locator('.ne-body tr > :first-child')
    await expect(cells).toHaveCount(4)
    const backgrounds = () => cells.evaluateAll(nodes => nodes.map(cell => getComputedStyle(cell).backgroundColor))
    const initial = await backgrounds()
    expect(initial[1]).not.toBe(initial[2])
    await cells.first().hover()
    await page.mouse.down()
    await cells.nth(2).hover()
    await page.mouse.up()
    await expect(page.locator('.selectedCell')).toHaveCount(3)
    await expect.poll(backgrounds).toEqual(initial)
    for (const theme of ['light', 'dark']) {
      for (const palette of palettes) {
        await page.evaluate(values => Object.assign(document.documentElement.dataset, values), { theme, palette })
        const paint = await cells.evaluateAll(nodes => nodes.map(cell => {
          const selection = getComputedStyle(cell, '::before')
          const hover = getComputedStyle(cell, '::after')
          return {
            selected: selection.opacity,
            hovered: hover.opacity,
            tint: selection.backgroundColor,
            hit: selection.pointerEvents,
          }
        }))
        expect(paint.map(p => p.selected), theme + '/' + palette).toEqual(['1', '1', '1', '0'])
        expect(paint.map(p => p.hovered)).toEqual(['0', '0', '1', '0'])
        expect(new Set(paint.map(p => p.tint)).size).toBe(1)
        expect(paint[0].tint).not.toBe('rgba(0, 0, 0, 0)')
        expect(paint.every(p => p.hit === 'none')).toBe(true)
      }
    }
    await cells.last().click()
    await expect(page.locator('.selectedCell')).toHaveCount(0)
    await expect.poll(() => cells.nth(2).evaluate(cell => getComputedStyle(cell, '::before').opacity)).toBe('0')
  })
})
