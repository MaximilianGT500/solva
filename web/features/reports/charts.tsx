import { weekdays } from '#shared/hours.ts'
import { count, locale, t } from '#shared/text.ts'
import type { Report } from '#shared/types.ts'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { number } from '@/lib/format.ts'

const SERIES = { created: '#3b8eea', solved: '#0f9f8f' } as const

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

const day = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' })
const longDay = new Intl.DateTimeFormat(locale(), { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' })
const at = (date: string) => new Date(`${date}T00:00:00Z`)

interface Point {
  label: string
  tick: string
  created: number
  solved: number
  backlog: number
}

function toPoints(series: Report['series']): Point[] {
  if (series.length <= 62) {
    return series.map((entry) => ({ ...entry, label: longDay.format(at(entry.date)), tick: day.format(at(entry.date)) }))
  }
  const points: Point[] = []
  for (let index = 0; index < series.length; index += 7) {
    const week = series.slice(index, index + 7)
    const first = day.format(at(week[0]!.date))
    points.push({
      label: t('{first} bis {format}', { first, format: day.format(at(week.at(-1)!.date)) }),
      tick: first,
      created: week.reduce((sum, entry) => sum + entry.created, 0),
      solved: week.reduce((sum, entry) => sum + entry.solved, 0),
      backlog: week.at(-1)!.backlog,
    })
  }
  return points
}

function scale(max: number) {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((size) => max / size <= 4) ?? Math.ceil(max / 4)
  const top = Math.max(step, Math.ceil(max / step) * step)
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step) }
}

const HEIGHT = 240
const PAD = { top: 12, right: 12, bottom: 26, left: 34 }

export function Trend({ series, mode }: { series: Report['series']; mode: 'flow' | 'backlog' }) {
  const [ref, width] = useWidth()
  const [active, setActive] = useState<number | null>(null)
  const points = useMemo(() => toPoints(series), [series])
  const lines =
    mode === 'flow'
      ? ([
          { key: 'created', label: t('Neu'), color: SERIES.created },
          { key: 'solved', label: t('Gelöst'), color: SERIES.solved },
        ] as const)
      : ([{ key: 'backlog', label: t('Offen am Tagesende'), color: SERIES.created }] as const)
  const max = Math.max(1, ...points.flatMap((point) => lines.map((line) => point[line.key])))
  const { top, ticks } = scale(max)
  const inner = Math.max(1, width - PAD.left - PAD.right)
  const x = (index: number) => PAD.left + (points.length > 1 ? (index / (points.length - 1)) * inner : inner / 2)
  const y = (value: number) => PAD.top + (1 - value / top) * (HEIGHT - PAD.top - PAD.bottom)
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(inner / 76))))
  const point = active === null ? null : points[active]
  const track = (event: PointerEvent<SVGSVGElement>) => {
    const left = event.clientX - event.currentTarget.getBoundingClientRect().left - PAD.left
    setActive(Math.max(0, Math.min(points.length - 1, Math.round((left / inner) * (points.length - 1)))))
  }
  const step = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const from = active ?? (event.key === 'ArrowLeft' ? points.length : -1)
    setActive(Math.max(0, Math.min(points.length - 1, from + (event.key === 'ArrowLeft' ? -1 : 1))))
  }
  const summary = lines
    .map(
      (line) =>
        `${line.label}: ${number(mode === 'flow' ? points.reduce((sum, entry) => sum + entry[line.key], 0) : (points.at(-1)?.[line.key] ?? 0))}`,
    )
    .join(', ')
  return (
    <div>
      {mode === 'flow' && (
        <ul className="mb-3 flex gap-5 text-sm text-dim">
          {lines.map((line) => (
            <li key={line.key} className="flex items-center gap-2">
              <span className="h-0.5 w-4 rounded-full" style={{ background: line.color }} />
              {line.label}
            </li>
          ))}
        </ul>
      )}
      <div ref={ref} className="relative" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={t('Verlauf. {summary}. Mit den Pfeiltasten durch die Tage gehen.', { summary })}
            tabIndex={0}
            onPointerMove={track}
            onPointerDown={track}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onKeyDown={step}
            className="touch-pan-y rounded-md"
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--color-line)" />
                <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" className="fill-faint text-2xs tabular-nums">
                  {number(tick)}
                </text>
              </g>
            ))}
            {points.map(
              (entry, index) =>
                index % every === 0 &&
                x(index) < width - PAD.right - 14 && (
                  <text key={index} x={x(index)} y={HEIGHT - 6} textAnchor={index ? 'middle' : 'start'} className="fill-faint text-2xs">
                    {entry.tick}
                  </text>
                ),
            )}
            {mode === 'backlog' && (
              <path
                d={`M${x(0)},${y(0)} ${points.map((entry, index) => `L${x(index)},${y(entry.backlog)}`).join(' ')} L${x(points.length - 1)},${y(0)}Z`}
                fill={SERIES.created}
                fillOpacity="0.1"
              />
            )}
            {active !== null && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={y(0)} stroke="var(--color-dim)" />}
            {lines.map((line) => (
              <polyline
                key={line.key}
                points={points.map((entry, index) => `${x(index)},${y(entry[line.key])}`).join(' ')}
                fill="none"
                stroke={line.color}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {(active !== null || points.length === 1) &&
              lines.map((line) => {
                const index = active ?? 0
                return (
                  <circle
                    key={line.key}
                    cx={x(index)}
                    cy={y(points[index]![line.key])}
                    r="4.5"
                    fill={line.color}
                    stroke="var(--color-bg)"
                    strokeWidth="2"
                  />
                )
              })}
          </svg>
        )}
        {point && active !== null && (
          <div
            role="status"
            className="popup pointer-events-none absolute top-2 z-10 min-w-36 px-3 py-2 text-xs"
            style={x(active) > width / 2 ? { right: width - x(active) + 12 } : { left: x(active) + 12 }}
          >
            <p className="mb-1.5 text-dim">{point.label}</p>
            {lines.map((line) => (
              <p key={line.key} className="flex items-center gap-2">
                <span className="size-2 rounded-full" style={{ background: line.color }} />
                <span className="flex-1 text-dim">{line.label}</span>
                <span className="font-medium tabular-nums">{number(point[line.key])}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>{t('Verlauf als Tabelle')}</caption>
        <thead>
          <tr>
            <th>{t('Zeitraum')}</th>
            {lines.map((line) => (
              <th key={line.key}>{line.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((entry) => (
            <tr key={entry.label}>
              <th>{entry.label}</th>
              {lines.map((line) => (
                <td key={line.key}>{entry[line.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const RAMP = ['#0f0f0f', '#0d2137', '#11365c', '#174f87', '#1f6bb5', '#3b8eea', '#7ab4f5']

export function Heatmap({ data }: { data: number[][] }) {
  const [active, setActive] = useState<{ row: number; hour: number } | null>(null)
  const max = Math.max(1, ...data.flat())
  const level = (value: number) => (value === 0 ? 0 : Math.min(RAMP.length - 1, 1 + Math.floor((value / max) * (RAMP.length - 1.01))))
  const value = active ? (data[active.row]?.[active.hour] ?? 0) : 0
  const move = (event: KeyboardEvent) => {
    const moves: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }
    const step = moves[event.key]
    if (!step) return
    event.preventDefault()
    const from = active ?? { row: 0, hour: 8 }
    setActive({ row: (from.row + step[0] + 7) % 7, hour: (from.hour + step[1] + 24) % 24 })
  }
  return (
    <div>
      <div
        role="img"
        tabIndex={0}
        aria-label={t('Eingehende Nachrichten nach Wochentag und Stunde. Mit den Pfeiltasten durch die Felder gehen.')}
        onKeyDown={move}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        className="grid grid-cols-[1.75rem_repeat(24,minmax(0,1fr))] gap-[2px] rounded-md"
      >
        {data.map((hours, row) => [
          <span key={`d${row}`} className="flex items-center text-2xs text-faint">
            {weekdays()[row]!.slice(0, 2)}
          </span>,
          ...hours.map((entry, hour) => (
            <span
              key={`${row}-${hour}`}
              onPointerEnter={() => setActive({ row, hour })}
              onPointerDown={() => setActive({ row, hour })}
              className={cn('h-5.5 rounded-[3px]', active?.row === row && active.hour === hour && 'ring-2 ring-fg')}
              style={{ background: RAMP[level(entry)] }}
            />
          )),
        ])}
        <span />
        {Array.from({ length: 24 }, (_, hour) => (
          <span key={hour} className="pt-1 text-center text-2xs text-faint tabular-nums">
            {hour % 6 === 0 ? hour : ''}
          </span>
        ))}
      </div>
      <p className="mt-2 flex min-h-5 items-center justify-between gap-4 text-xs text-dim" role="status">
        <span>
          {active
            ? t('{day}, {from} bis {to} Uhr: {messages}', {
                day: weekdays()[active.row]!,
                from: active.hour,
                to: active.hour + 1,
                messages: count(value, 'Nachricht', 'Nachrichten'),
              })
            : t('Zeig auf ein Feld für die genaue Zahl.')}
        </span>
        <span className="flex items-center gap-1.5" aria-hidden="true">
          {t('wenig')}
          {RAMP.slice(1).map((color) => (
            <span key={color} className="size-2.5 rounded-[2px]" style={{ background: color }} />
          ))}
          {t('viel')}
        </span>
      </p>
    </div>
  )
}

export interface BarRow {
  key: string
  label: ReactNode
  value: number
  hint?: string
  wrap?: (content: ReactNode) => ReactNode
}

export function Bars({ rows, empty }: { rows: BarRow[]; empty: string }) {
  const max = Math.max(1, ...rows.map((row) => row.value))
  if (!rows.some((row) => row.value > 0)) return <p className="py-6 text-sm text-dim">{empty}</p>
  return (
    <ul className="flex flex-col">
      {rows.map((row) => {
        const content = (
          <span
            className="grid min-h-8 w-full touch:min-h-10 grid-cols-[minmax(6rem,38%)_minmax(0,1fr)_auto] items-center gap-3 text-sm"
            title={row.hint}
          >
            <span className="flex min-w-0 items-center gap-2 truncate">{row.label}</span>
            <span className="h-2">
              <span
                className="block h-full rounded-r-[4px]"
                style={{ width: `${(row.value / max) * 100}%`, minWidth: row.value ? 3 : 0, background: SERIES.created }}
              />
            </span>
            <span className="min-w-8 text-right text-dim tabular-nums">{number(row.value)}</span>
          </span>
        )
        return <li key={row.key}>{row.wrap ? row.wrap(content) : content}</li>
      })}
    </ul>
  )
}
