import { test, expect } from '@playwright/test'

const readCssAlpha = (color: string) => {
  const modernColorAlpha = color.match(/\/\s*([\d.]+)(%)?\s*\)$/)
  if (modernColorAlpha) {
    const alpha = Number(modernColorAlpha[1])
    return modernColorAlpha[2] ? alpha / 100 : alpha
  }

  const rgbaAlpha = color.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)(%)?\s*\)$/)
  if (rgbaAlpha) {
    const alpha = Number(rgbaAlpha[1])
    return rgbaAlpha[2] ? alpha / 100 : alpha
  }

  return 1
}

test('日历月视图与周视图可以切换', async ({ page }) => {
  await page.goto('/calendar')
  await expect(page.locator('.cal-page')).toBeVisible()

  const monthButton = page.getByRole('tab', { name: '月', exact: true })
  const weekButton = page.getByRole('tab', { name: '周', exact: true })
  await monthButton.click()
  await expect(page.locator('.month-body')).toBeVisible()
  expect(await page.locator('.month-cell').count()).toBeGreaterThan(0)

  await weekButton.click()
  await expect(page.locator('.week-view')).toBeVisible()
  await expect(page.locator('.month-body')).toHaveCount(0)

  await monthButton.click()
  await expect(page.locator('.month-body')).toBeVisible()
})

test('周视图选中时段的底色与月视图选中日期一致', async ({ page }) => {
  await page.goto('/calendar')
  await page.getByRole('tab', { name: '周', exact: true }).click()
  await expect(page.locator('.week-view')).toBeVisible()
  await page.addStyleTag({ content: '.wv-selected { transition: none !important; }' })

  for (const theme of ['light', 'dark']) {
    await page.evaluate((selectedTheme) => {
      document.documentElement.dataset.theme = selectedTheme
      document.documentElement.dataset.family = 'mono'
      document.documentElement.dataset.palette = 'neutral'
    }, theme)

    for (const weekend of [false, true]) {
      const column = page.locator(weekend ? '.wv-col.weekend' : '.wv-col:not(.weekend)').first()
      const box = await column.boundingBox()
      expect(box).not.toBeNull()
      await page.mouse.click(box!.x + box!.width / 2, box!.y + 3 * (box!.height / 24) + 2)
      const selection = column.locator('.wv-selected')
      await expect(selection).toBeVisible()

      const colors = await selection.evaluate((node, isWeekend) => {
        const calendar = document.querySelector('.cal-page')
        if (!calendar) throw new Error('日历页面未挂载')
        const referenceCell = document.createElement('div')
        referenceCell.style.cssText = 'position: absolute; visibility: hidden; pointer-events: none'
        referenceCell.style.backgroundColor = isWeekend
          ? 'var(--calendar-weekend-selected-bg)'
          : 'var(--calendar-selected-cell-bg)'
        calendar.append(referenceCell)
        const reference = getComputedStyle(referenceCell).backgroundColor
        referenceCell.remove()
        return { actual: getComputedStyle(node).backgroundColor, reference }
      }, weekend)
      expect(colors.actual, `${theme} 模式周${weekend ? '末' : '间'}时段选色`).toBe(colors.reference)
    }
  }
})

test('框选日期后可以从侧栏创建带日期范围的项目', async ({ page }) => {
  await page.goto('/calendar')
  await expect(page.locator('.month-body')).toBeVisible()

  const cells = page.locator('.month-cell:not(.other-month)')
  const start = cells.nth(0)
  const end = cells.nth(1)
  const startIso = await start.getAttribute('data-iso')
  const endIso = await end.getAttribute('data-iso')
  expect(startIso).toBeTruthy()
  expect(endIso).toBeTruthy()

  const startBox = await start.boundingBox()
  const endBox = await end.boundingBox()
  expect(startBox).not.toBeNull()
  expect(endBox).not.toBeNull()
  await page.mouse.move(startBox!.x + 10, startBox!.y + 12)
  await page.mouse.down()
  await page.mouse.move(endBox!.x + 10, endBox!.y + 12)
  await page.mouse.up()

  const addProject = page.locator('.add-proj-btn')
  await expect(addProject).toBeVisible()
  await addProject.click()
  await expect(page.locator('.header-name-input')).toBeVisible()

  const fmt = (iso: string) => {
    const [year, month, day] = iso.split('-').map(Number)
    const currentYear = new Date().getFullYear()
    return year === currentYear ? `${month}/${day}` : `${year}/${month}/${day}`
  }
  await expect(page.locator('.drp-input')).toContainText(`${fmt(startIso!)} — ${fmt(endIso!)}`)
})

test('暗色月视图中框选覆盖层保留周末底色', async ({ page }) => {
  // 断言静态主题颜色，不应采样到背景色过渡的中间帧。
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/calendar')
  await expect(page.locator('.month-body')).toBeVisible()
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark'
    document.documentElement.dataset.family = 'mono'
  })

  let friday: ReturnType<typeof page.locator> | null = null
  let sunday: ReturnType<typeof page.locator> | null = null
  {
    // 按月视图的完整日期序列定位，兼容周日/周一起始以及跨行框选。
    const cells = page.locator('.month-body .month-cell')
    const dates = await cells.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-iso')))
    for (let dayIndex = 0; dayIndex <= dates.length - 3; dayIndex += 1) {
      const startDate = dates[dayIndex]
      const endDate = dates[dayIndex + 2]
      if (!startDate || !endDate) continue
      const startDay = new Date(`${startDate}T00:00:00`).getDay()
      const middleDay = new Date(`${dates[dayIndex + 1]}T00:00:00`).getDay()
      const endDay = new Date(`${endDate}T00:00:00`).getDay()
      if (startDay === 5 && middleDay === 6 && endDay === 0) {
        friday = cells.nth(dayIndex)
        sunday = cells.nth(dayIndex + 2)
        break
      }
    }
  }

  expect(friday).not.toBeNull()
  expect(sunday).not.toBeNull()
  const startBox = await friday!.boundingBox()
  const endBox = await sunday!.boundingBox()
  expect(startBox).not.toBeNull()
  expect(endBox).not.toBeNull()
  await page.mouse.move(startBox!.x + startBox!.width / 2, startBox!.y + 12)
  await page.mouse.down()
  await page.mouse.move(endBox!.x + endBox!.width / 2, endBox!.y + 12)
  await page.mouse.up()
  await page.waitForTimeout(150)

  const weekendPaint = await page.locator('.month-cell.in-range.is-weekend:not(.range-start):not(.range-end)').evaluate(cell => {
    const probe = document.createElement('div')
    probe.style.backgroundColor = 'var(--calendar-weekend-selected-bg)'
    // 探针必须继承日历单元格的主题变量；放在 body 会绕过 .cal-page 的局部 token。
    cell.append(probe)
    const selected = getComputedStyle(probe).backgroundColor
    probe.style.backgroundColor = 'var(--calendar-weekend-bg)'
    const regular = getComputedStyle(probe).backgroundColor
    probe.remove()
    const overlay = getComputedStyle(cell, '::before')
    return { base: getComputedStyle(cell).backgroundColor, tint: overlay.backgroundColor, opacity: overlay.opacity, selected, regular }
  })
  expect(weekendPaint.base).toBe(weekendPaint.regular)
  expect(weekendPaint.tint).toBe(weekendPaint.selected)
  expect(weekendPaint.opacity).toBe('1')
})

test('周末作为框选头尾时比范围内的周末日期更突出', async ({ page }) => {
  await page.goto('/calendar')
  await expect(page.locator('.month-body')).toBeVisible()

  let friday: ReturnType<typeof page.locator> | null = null
  let saturday: ReturnType<typeof page.locator> | null = null
  let sunday: ReturnType<typeof page.locator> | null = null
  let monday: ReturnType<typeof page.locator> | null = null
  {
    // 周五到周一通常跨越两行，不能要求四天都在同一个 week-row。
    const cells = page.locator('.month-body .month-cell')
    const dates = await cells.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-iso')))
    for (let dayIndex = 0; dayIndex <= dates.length - 4; dayIndex += 1) {
      const days = dates.slice(dayIndex, dayIndex + 4).map(date => date ? new Date(`${date}T00:00:00`).getDay() : -1)
      if (days[0] === 5 && days[1] === 6 && days[2] === 0 && days[3] === 1) {
        friday = cells.nth(dayIndex)
        saturday = cells.nth(dayIndex + 1)
        sunday = cells.nth(dayIndex + 2)
        monday = cells.nth(dayIndex + 3)
        break
      }
    }
  }

  expect(friday).not.toBeNull()
  expect(saturday).not.toBeNull()
  expect(sunday).not.toBeNull()
  expect(monday).not.toBeNull()

  const alpha = async (selector: string) => readCssAlpha(await page.locator(selector).evaluate(
    element => getComputedStyle(element).backgroundColor,
  ))

  for (const theme of ['light', 'dark']) {
    await page.evaluate((selectedTheme) => {
      document.documentElement.dataset.theme = selectedTheme
      document.documentElement.dataset.family = 'mono'
      document.documentElement.dataset.palette = 'neutral'
    }, theme)

    for (const [startCell, endCell, edgeSelector] of [
      [saturday!, monday!, '.month-cell.range-start.is-weekend'],
      [friday!, sunday!, '.month-cell.range-end.is-weekend'],
    ] as const) {
      const startBox = await startCell.boundingBox()
      const endBox = await endCell.boundingBox()
      expect(startBox).not.toBeNull()
      expect(endBox).not.toBeNull()
      await page.mouse.move(startBox!.x + startBox!.width / 2, startBox!.y + 12)
      await page.mouse.down()
      await page.mouse.move(endBox!.x + endBox!.width / 2, endBox!.y + 12)
      await page.mouse.up()
      await page.waitForTimeout(150)

      // 当前设计用日期数字的底色突出范围边界，整格保持与中段同色。
      const edgeAlpha = await alpha(`${edgeSelector} .cell-num`)
      const middleAlpha = await alpha('.month-cell.in-range.is-weekend:not(.range-start):not(.range-end) .cell-num')
      expect(edgeAlpha, `${theme} 模式下周末范围边界应强于范围内周末`).toBeGreaterThan(middleAlpha)
    }
  }
})

test('框选范围头尾在亮暗主题中都比中段更突出', async ({ page }) => {
  await page.goto('/calendar')
  await expect(page.locator('.month-body')).toBeVisible()
  // 颜色断言比较最终背景，不应取到 120 ms 背景过渡的中间帧。
  await page.addStyleTag({ content: '.month-cell { transition: none !important; }' })

  let monday: ReturnType<typeof page.locator> | null = null
  let tuesday: ReturnType<typeof page.locator> | null = null
  let wednesday: ReturnType<typeof page.locator> | null = null
  for (let weekIndex = 0; weekIndex < await page.locator('.week-row').count(); weekIndex += 1) {
    const cells = page.locator('.week-row').nth(weekIndex).locator('.month-cell')
    const dates = await cells.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-iso')))
    for (let dayIndex = 0; dayIndex <= dates.length - 3; dayIndex += 1) {
      const startDate = dates[dayIndex]
      const middleDate = dates[dayIndex + 1]
      const endDate = dates[dayIndex + 2]
      if (!startDate || !middleDate || !endDate) continue
      if (
        new Date(`${startDate}T00:00:00`).getDay() === 1
        && new Date(`${middleDate}T00:00:00`).getDay() === 2
        && new Date(`${endDate}T00:00:00`).getDay() === 3
      ) {
        monday = cells.nth(dayIndex)
        tuesday = cells.nth(dayIndex + 1)
        wednesday = cells.nth(dayIndex + 2)
        break
      }
    }
    if (monday && wednesday) break
  }

  expect(monday).not.toBeNull()
  expect(tuesday).not.toBeNull()
  expect(wednesday).not.toBeNull()
  const startBox = await monday!.boundingBox()
  const endBox = await wednesday!.boundingBox()
  expect(startBox).not.toBeNull()
  expect(endBox).not.toBeNull()

  for (const theme of ['light', 'dark']) {
    await page.evaluate((selectedTheme) => {
      document.documentElement.dataset.theme = selectedTheme
      document.documentElement.dataset.family = 'mono'
      document.documentElement.dataset.palette = 'neutral'
    }, theme)

    await page.mouse.move(startBox!.x + startBox!.width / 2, startBox!.y + 12)
    await page.mouse.down()
    // 显式经过中间日期，避免单步鼠标跳跃在 CI 里偶发地只触发起点点击。
    await page.mouse.move(endBox!.x + endBox!.width / 2, endBox!.y + 12, { steps: 5 })
    await page.mouse.up()

    await expect(monday!).toHaveClass(/range-start/)
    await expect(wednesday!).toHaveClass(/range-end/)

    const alpha = async (element: ReturnType<typeof page.locator>) => element.locator('.cell-num').evaluate((node) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1
      canvas.height = 1
      const context = canvas.getContext('2d')
      if (!context) throw new Error('无法创建颜色验证画布')
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = getComputedStyle(node).backgroundColor
      context.fillRect(0, 0, 1, 1)
      return context.getImageData(0, 0, 1, 1).data[3]
    })

    const startAlpha = await alpha(monday!)
    const middleAlpha = await alpha(tuesday!)
    const endAlpha = await alpha(wednesday!)
    expect(startAlpha, `${theme} 模式的起始日期需强于中段`).toBeGreaterThan(middleAlpha)
    expect(endAlpha, `${theme} 模式的结束日期需强于中段`).toBeGreaterThan(middleAlpha)
  }
})

test('浮动活动编辑窗内选择日期不会被 Teleport 弹层误关', async ({ page }) => {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  const initialDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const title = `E2E 活动 ${Date.now()}`
  await page.goto('/calendar')
  const created = await page.evaluate(async ({ title: eventTitle, date }) => {
    const csrfToken = decodeURIComponent(document.cookie.split('; ').find(item => item.startsWith('gugu_user_csrf_token='))?.split('=').slice(1).join('=') ?? '')
    const response = await fetch('/api/v1/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ title: eventTitle, date, type: 'event' }),
    })
    return { ok: response.ok, body: await response.json() }
  }, { title, date: initialDate })
  expect(created.ok).toBeTruthy()

  try {
    await page.reload()
    await expect(page.locator('.month-body')).toBeVisible()

    // 月格会按可用高度把活动收进「更多」弹层，不能用月格中的即时 DOM
    // 数量判断入口。侧栏在活动数据加载后始终展示当天活动，作为稳定入口。
    const sidebarEvent = page.locator('.sidebar-ev').filter({ hasText: title })
    await expect(sidebarEvent).toBeVisible({ timeout: 15000 })
    await sidebarEvent.click()

    const editModal = page.locator('.eem-popup')
    await expect(editModal).toBeVisible()
    await editModal.locator('.dp-input').click()
    await expect(page.locator('.dp-popup')).toBeVisible()

    const nextDay = page.locator('.dp-popup .dp-day:not(.other):not(.disabled):not(.selected)').first()
    const nextDayNumber = await nextDay.innerText()
    await nextDay.click()

    await expect(editModal).toBeVisible()
    await expect(editModal.locator('.dp-input')).toContainText(`${now.getMonth() + 1}/${Number(nextDayNumber)}`)
  } finally {
    await page.evaluate(async (eventId) => {
      const csrfToken = decodeURIComponent(document.cookie.split('; ').find(item => item.startsWith('gugu_user_csrf_token='))?.split('=').slice(1).join('=') ?? '')
      await fetch(`/api/v1/events/${eventId}`, {
        method: 'DELETE',
        headers: { 'X-CSRF-Token': csrfToken },
      })
    }, created.body.id)
  }
})
