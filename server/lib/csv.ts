export type Cell = string | number | null | undefined

function cell(value: Cell) {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'string' && /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : String(value)
  return /[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export const csv = (rows: Cell[][]) => `\ufeff${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`
