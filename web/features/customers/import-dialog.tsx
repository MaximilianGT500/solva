import { count, t } from '#shared/text.ts'
import { useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheet } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { Select } from '@/components/ui/select.tsx'
import { DropZone } from '@/features/ticket/composer/uploads.tsx'
import { api, errorText } from '@/lib/api.ts'

type Target = 'email' | 'name' | 'phone' | 'title' | 'notes' | 'organization'

const targets: { value: Target | null; label: string }[] = [
  { value: null, label: t('Nicht übernehmen') },
  { value: 'email', label: 'E-Mail' },
  { value: 'name', label: t('Name') },
  { value: 'phone', label: t('Telefon') },
  { value: 'title', label: t('Funktion') },
  { value: 'organization', label: t('Organisation') },
  { value: 'notes', label: t('Notizen') },
]

const guesses: [Target, RegExp][] = [
  ['email', /e-?mail|adresse$/i],
  ['phone', /tel|phone|mobil|handy/i],
  ['organization', /firma|org|unternehmen|company/i],
  ['title', /funktion|position|titel|rolle/i],
  ['notes', /notiz|bemerk|note|kommentar/i],
  ['name', /name|kontakt|person/i],
]

function parseCsv(text: string) {
  const clean = text.replace(/^\ufeff/, '')
  const first = clean.slice(0, clean.search(/\r?\n|$/))
  const separator = [';', '\t', ',']
    .map((char) => [char, first.split(char).length] as const)
    .sort((left, right) => right[1] - left[1])[0]![0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < clean.length; index++) {
    const char = clean[index]!
    if (quoted) {
      if (char !== '"') cell += char
      else if (clean[index + 1] === '"') {
        cell += '"'
        index++
      } else quoted = false
    } else if (char === '"' && !cell) quoted = true
    else if (char === separator) {
      row.push(cell.trim())
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && clean[index + 1] === '\n') index++
      row.push(cell.trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      cell = ''
    } else cell += char
  }
  row.push(cell.trim())
  if (row.some(Boolean)) rows.push(row)
  return rows
}

async function readText(file: File) {
  const data = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data)
  }
}

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const client = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [table, setTable] = useState<string[][]>([])
  const [headed, setHeaded] = useState(true)
  const [mapping, setMapping] = useState<(Target | null)[]>([])
  const [busy, setBusy] = useState(false)
  const body = headed ? table.slice(1) : table
  const mail = mapping.indexOf('email')
  const usable = mail >= 0 ? body.filter((row) => row[mail]?.includes('@')) : []

  const load = async (files: File[]) => {
    const file = files[0]
    if (!file) return
    const rows = parseCsv(await readText(file)).slice(0, 10_001)
    if (!rows.length) return void toast.error(t('Die Datei ist leer.'))
    const header = rows[0]!
    const hasHeader = !header.some((cell) => cell.includes('@'))
    const taken = new Set<Target>()
    const width = Math.max(...rows.slice(0, 20).map((row) => row.length))
    setTable(rows)
    setHeaded(hasHeader)
    setMapping(
      Array.from({ length: width }, (_, column) => {
        const sample = rows.slice(hasHeader ? 1 : 0, 12).map((row) => row[column] ?? '')
        const byContent: Target | undefined = sample.some((cell) => /^\S+@\S+\.\S+$/.test(cell)) ? 'email' : undefined
        const found =
          byContent ??
          (hasHeader ? guesses.find(([target, pattern]) => !taken.has(target) && pattern.test(header[column] ?? ''))?.[0] : undefined)
        if (!found || taken.has(found)) return null
        taken.add(found)
        return found
      }),
    )
  }

  const close = (next: boolean) => {
    onOpenChange(next)
    if (!next) setTable([])
  }

  const submit = async () => {
    setBusy(true)
    try {
      const rows = usable.map((row) =>
        Object.fromEntries(mapping.flatMap((target, column) => (target && row[column] ? [[target, row[column]]] : []))),
      )
      const result = await api.post<{ created: number; updated: number; skipped: number }>('/contacts/import', { rows })
      await client.invalidateQueries({ queryKey: ['contacts'] })
      await client.invalidateQueries({ queryKey: ['organizations'] })
      toast(t('Kunden importiert'), {
        description: t('{created} neu, {updated} aktualisiert, {value} übersprungen', {
          created: result.created,
          updated: result.updated,
          value: result.skipped + body.length - usable.length,
        }),
      })
      close(false)
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      size="lg"
      title={t('Kunden importieren')}
      description={t(
        'Eine CSV-Datei mit mindestens einer Spalte für E-Mail-Adressen. Vorhandene Kunden werden ergänzt, nicht überschrieben.',
      )}
      onSubmit={() => void submit()}
      footer={
        table.length > 0 && (
          <>
            <Button variant="ghost" className="mr-auto" onClick={() => input.current?.click()}>
              {t('Andere Datei')}
            </Button>
            <Button onClick={() => close(false)}>{t('Abbrechen')}</Button>
            <Button type="submit" variant="primary" disabled={!usable.length} loading={busy}>
              {count(usable.length, 'Kunde importieren', 'Kunden importieren')}
            </Button>
          </>
        )
      }
    >
      <input
        ref={input}
        type="file"
        accept=".csv,.txt,text/csv"
        hidden
        onChange={(event) => {
          void load([...(event.target.files ?? [])])
          event.target.value = ''
        }}
      />
      {table.length ? (
        <>
          <p className="mb-3 text-sm text-dim">{t('Ordne die Spalten zu. Gezeigt werden die ersten Zeilen.')}</p>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  {mapping.map((target, column) => (
                    <th key={column} className="min-w-40 border-b p-2 text-left font-normal">
                      <Select
                        size="sm"
                        label={t('Spalte {value}', { value: table[0]?.[column] ?? column + 1 })}
                        value={target}
                        options={targets}
                        onChange={(next) =>
                          setMapping(
                            mapping.map((current, index) => (index === column ? next : next !== null && current === next ? null : current)),
                          )
                        }
                      />
                      {headed && <span className="mt-1.5 block truncate px-1 text-xs text-faint">{table[0]?.[column]}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.slice(0, 5).map((row, index) => (
                  <tr key={index} className="border-b last:border-0">
                    {mapping.map((target, column) => (
                      <td key={column} className={target ? 'max-w-60 truncate px-3 py-2' : 'max-w-60 truncate px-3 py-2 text-faint'}>
                        {row[column]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {mail < 0 && <p className="mt-3 text-sm text-amber">{t('Wähle die Spalte mit den E-Mail-Adressen, ohne sie geht es nicht.')}</p>}
        </>
      ) : (
        <DropZone onFiles={(files) => void load(files)}>
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="flex w-full flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong px-6 py-14 text-center hover:border-faint hover:bg-hover"
          >
            <FileSpreadsheet className="size-6 text-faint" />
            <span className="text-sm">{t('CSV-Datei auswählen oder hierher ziehen')}</span>
          </button>
        </DropZone>
      )}
    </Dialog>
  )
}
