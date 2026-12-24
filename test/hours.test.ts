import { describe, expect, it } from 'vitest'
import {
  addWorkingMinutes,
  DEFAULT_HOURS,
  germanHolidays,
  isWorkingTime,
  nextOpening,
  workingMinutesBetween,
  zonedTime,
  type BusinessHours,
} from '../shared/hours.ts'

const berlin = (month: number, day: number, hour: number, minute = 0) => zonedTime(2026, month, day, hour, minute, 'Europe/Berlin')
const utc = (time: number) => new Date(time).toISOString().slice(0, 16)
const hours = (patch: Partial<BusinessHours> = {}): BusinessHours => ({ ...DEFAULT_HOURS, ...patch })

describe('Geschäftszeiten', () => {
  it('rechnet innerhalb eines Tages und über Nacht', () => {
    expect(addWorkingMinutes(berlin(6, 9, 10), 90, hours())).toBe(berlin(6, 9, 11, 30))
    expect(addWorkingMinutes(berlin(6, 9, 16), 90, hours())).toBe(berlin(6, 10, 9, 30))
    expect(addWorkingMinutes(berlin(6, 9, 6), 30, hours())).toBe(berlin(6, 9, 9, 30))
    expect(addWorkingMinutes(berlin(6, 9, 9), 480, hours())).toBe(berlin(6, 9, 17))
  })

  it('überspringt das Wochenende', () => {
    expect(addWorkingMinutes(berlin(6, 12, 16, 30), 60, hours())).toBe(berlin(6, 15, 9, 30))
    expect(workingMinutesBetween(berlin(6, 12, 16), berlin(6, 15, 10), hours())).toBe(120)
    expect(workingMinutesBetween(berlin(6, 13, 8), berlin(6, 14, 20), hours())).toBe(0)
  })

  it('überspringt Feiertage', () => {
    const closed = hours({ holidays: ['2026-12-24', '2026-12-25'] })
    expect(addWorkingMinutes(berlin(12, 23, 16, 30), 60, closed)).toBe(berlin(12, 28, 9, 30))
    expect(isWorkingTime(berlin(12, 24, 10), closed)).toBe(false)
    expect(nextOpening(berlin(12, 23, 18), closed)).toBe(berlin(12, 28, 9))
  })

  it('bleibt beim Wechsel auf Sommer- und Winterzeit bei der Ortszeit', () => {
    expect(utc(addWorkingMinutes(berlin(3, 27, 16), 120, hours()))).toBe('2026-03-30T08:00')
    expect(utc(addWorkingMinutes(berlin(10, 23, 16), 120, hours()))).toBe('2026-10-26T09:00')
    const always = hours({ days: DEFAULT_HOURS.days.map(() => ({ open: true, from: '00:00', to: '23:59' })) })
    expect(workingMinutesBetween(berlin(3, 29, 0), berlin(3, 29, 23, 59), always)).toBe(1439 - 60)
    expect(workingMinutesBetween(berlin(10, 25, 0), berlin(10, 25, 23, 59), always)).toBe(1439 + 60)
  })

  it('rechnet ohne Geschäftszeiten rund um die Uhr', () => {
    const from = berlin(6, 13, 20)
    for (const open of [hours({ enabled: false }), hours({ days: DEFAULT_HOURS.days.map((day) => ({ ...day, open: false })) })]) {
      expect(addWorkingMinutes(from, 90, open)).toBe(from + 90 * 60_000)
      expect(workingMinutesBetween(from, from + 90 * 60_000, open)).toBe(90)
      expect(isWorkingTime(from, open)).toBe(true)
    }
  })

  it('kennt die bundesweiten Feiertage', () => {
    const dates = Object.fromEntries(germanHolidays(2026).map(({ name, date }) => [name, date]))
    expect(dates).toMatchObject({
      Karfreitag: '2026-04-03',
      Ostermontag: '2026-04-06',
      'Christi Himmelfahrt': '2026-05-14',
      Pfingstmontag: '2026-05-25',
    })
    expect(germanHolidays(2027).find(({ name }) => name === 'Ostermontag')?.date).toBe('2027-03-29')
  })
})
