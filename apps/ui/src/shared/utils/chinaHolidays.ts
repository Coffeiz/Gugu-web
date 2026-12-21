type ChinaHolidaySchedule = {
  holidays: readonly (readonly [start: string, end: string])[]
  workdays: readonly string[]
}

// 国务院办公厅公布的全国放假及补班安排。日期为 MM-DD，区间包含首尾。
const schedules: Readonly<Partial<Record<string, ChinaHolidaySchedule>>> = {
  // https://app.www.gov.cn/govdata/gov/202310/25/508678/article.html
  '2024': {
    holidays: [
      ['01-01', '01-01'], ['02-10', '02-17'], ['04-04', '04-06'], ['05-01', '05-05'],
      ['06-08', '06-10'], ['09-15', '09-17'], ['10-01', '10-07'],
    ],
    workdays: ['02-04', '02-18', '04-07', '04-28', '05-11', '09-14', '09-29', '10-12'],
  },
  // https://www.forestry.gov.cn/c/www/szxx/594663.jhtml
  '2025': {
    holidays: [
      ['01-01', '01-01'], ['01-28', '02-04'], ['04-04', '04-06'],
      ['05-01', '05-05'], ['05-31', '06-02'], ['10-01', '10-08'],
    ],
    workdays: ['01-26', '02-08', '04-27', '09-28', '10-11'],
  },
  // https://www.beijing.gov.cn/zhengce/zhengcefagui/202511/t20251104_4258873.html
  '2026': {
    holidays: [
      ['01-01', '01-03'], ['02-15', '02-23'], ['04-04', '04-06'], ['05-01', '05-05'],
      ['06-19', '06-21'], ['09-25', '09-27'], ['10-01', '10-07'],
    ],
    workdays: ['01-04', '02-14', '02-28', '05-09', '09-20', '10-10'],
  },
  // https://www.dxh.gov.cn/ZWGK/zc_zwgk/ZFWJ/TZGG/202611/t20261106_2875104.shtml
  '2027': {
    holidays: [
      ['01-01', '01-03'], ['02-05', '02-13'], ['04-03', '04-05'], ['05-01', '05-05'],
      ['06-09', '06-09'], ['09-15', '09-15'], ['10-01', '10-07'],
    ],
    workdays: ['01-31', '02-14', '05-08', '09-26', '10-09'],
  },
}

export function chinaHolidayType(isoDate: string, locale: string): 'holiday' | 'workday' | null {
  if (locale !== 'zh-CN') return null
  const schedule = schedules[isoDate.slice(0, 4)]
  if (!schedule) return null
  const day = isoDate.slice(5)
  if (schedule.workdays.includes(day)) return 'workday'
  return schedule.holidays.some(([start, end]) => start <= day && day <= end) ? 'holiday' : null
}
