import { TAG_COLORS, type TagColor } from '#shared/domain.ts'
import { count, plural, t } from '#shared/text.ts'
import type { TagWithCount } from '#shared/types.ts'
import { Link } from '@tanstack/react-router'
import { Check, Ellipsis, Merge, SquarePen, Tag, Trash2 } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import { Page } from '@/components/shell/page.tsx'
import { TAG_DOTS, TagDot } from '@/components/status.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Input, SearchInput } from '@/components/ui/field.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Empty } from '@/components/ui/misc.tsx'
import { Picker } from '@/components/ui/picker.tsx'
import { Popover } from '@/components/ui/popover.tsx'
import { api } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { bootstrapQuery, useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { useAction } from './tool-shared.tsx'

const COLOR_LABELS: Record<TagColor, string> = {
  gray: t('Grau'),
  blue: t('Blau'),
  purple: t('Violett'),
  pink: t('Pink'),
  red: t('Rot'),
  amber: t('Gelb'),
  green: t('Grün'),
  teal: t('Türkis'),
}
const SEARCH_FROM = 12

function ColorPicker({ value, onChange, trigger }: { value: TagColor; onChange: (color: TagColor) => void; trigger: ReactElement }) {
  return (
    <Popover trigger={trigger} className="w-auto p-2">
      {(close) => (
        <div role="group" aria-label={t('Farbe')} className="grid grid-cols-4 gap-1">
          {TAG_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={COLOR_LABELS[color]}
              aria-pressed={color === value}
              title={COLOR_LABELS[color]}
              onClick={() => {
                if (color !== value) onChange(color)
                close()
              }}
              className="flex size-8 items-center justify-center rounded-md hover:bg-active touch:size-11"
            >
              <span className={cn('flex size-4 items-center justify-center rounded-full text-black', TAG_DOTS[color])}>
                {color === value && <Check className="size-3" strokeWidth={3} />}
              </span>
            </button>
          ))}
        </div>
      )}
    </Popover>
  )
}

const colorButton = (color: TagColor, label: string) => (
  <button
    type="button"
    aria-label={label}
    className="flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-active data-popup-open:bg-active touch:size-10"
  >
    <TagDot color={color} className="size-2.5" />
  </button>
)

function CreateRow() {
  const { tags } = useBootstrap()
  const act = useAction()
  const [name, setName] = useState('')
  const [color, setColor] = useState<TagColor>('blue')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const wanted = name.trim()
  const taken = tags.some((tag) => tag.name.toLowerCase() === wanted.toLowerCase())
  const create = async () => {
    if (!wanted || taken) return
    setBusy(true)
    if (await act(() => api.post('/tags', { name: wanted, color }), t('Tag angelegt'))) {
      setName('')
      setColor(TAG_COLORS[(TAG_COLORS.indexOf(color) + 1) % TAG_COLORS.length]!)
    }
    setBusy(false)
    input.current?.focus()
  }
  return (
    <form
      noValidate
      className="mb-8"
      onSubmit={(event) => {
        event.preventDefault()
        void create()
      }}
    >
      <div className="flex items-center gap-2">
        <div className="field flex h-10 min-w-0 flex-1 items-center gap-1 pl-1">
          <ColorPicker
            value={color}
            onChange={setColor}
            trigger={colorButton(color, t('Farbe wählen, jetzt {color}', { color: COLOR_LABELS[color] }))}
          />
          <input
            ref={input}
            value={name}
            maxLength={40}
            aria-label={t('Name des neuen Tags')}
            aria-invalid={taken || undefined}
            placeholder={t('Neues Tag')}
            onChange={(event) => setName(event.target.value)}
            className="h-full min-w-0 flex-1 bg-transparent pr-3 outline-none"
          />
        </div>
        <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!wanted || taken}>
          {t('Anlegen')}
        </Button>
      </div>
      {taken && (
        <p role="alert" className="mt-2 text-xs text-red">
          {t('„{name}“ gibt es schon.', { name: wanted })}
        </p>
      )}
    </form>
  )
}

function NameInput({ tag, close }: { tag: TagWithCount; close: () => void }) {
  const act = useAction([bootstrapQuery.queryKey, ['tickets'], ['ticket']])
  const [name, setName] = useState(tag.name)
  const done = useRef(false)
  const save = async () => {
    if (done.current) return
    done.current = true
    const next = name.trim()
    if (next && next !== tag.name && !(await act(() => api.patch(`/tags/${tag.id}`, { name: next }), t('Tag umbenannt')))) {
      done.current = false
      return
    }
    close()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') void save()
    if (event.key !== 'Escape') return
    done.current = true
    close()
  }
  return (
    <Input
      autoFocus
      size="sm"
      maxLength={40}
      aria-label={t('Neuer Name für {name}', { name: tag.name })}
      value={name}
      onChange={(event) => setName(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={() => void save()}
      onKeyDown={onKeyDown}
      className="-ml-2.5 max-w-xs"
    />
  )
}

function MergeDialog({ tag, open, close }: { tag: TagWithCount; open: boolean; close: () => void }) {
  const { tags } = useBootstrap()
  const act = useAction([bootstrapQuery.queryKey, ['tickets'], ['ticket']])
  const [into, setInto] = useState<number>()
  const [busy, setBusy] = useState(false)
  const target = tags.find((entry) => entry.id === into)
  const submit = async () => {
    if (!target) return
    setBusy(true)
    if (await act(() => api.post(`/tags/${tag.id}/merge`, { into: target.id }), t('Tags zusammengeführt'))) close()
    setBusy(false)
  }
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      size="sm"
      title={t('„{name}“ zusammenführen', { name: tag.name })}
      description={t('Wähle das Tag, das bestehen bleibt.')}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={close}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" disabled={!target} loading={busy}>
            {t('Zusammenführen')}
          </Button>
        </>
      }
    >
      <Picker
        searchable
        items={tags
          .filter((entry) => entry.id !== tag.id)
          .map((entry) => ({ value: entry.id, label: entry.name, icon: <TagDot color={entry.color} /> }))}
        value={into}
        onChange={setInto}
        placeholder={t('Tag suchen')}
        trigger={
          <button type="button" data-autofocus="" className="field flex h-10 items-center gap-2 px-3 text-left">
            {target ? <TagDot color={target.color} /> : null}
            <span className={cn('truncate', !target && 'text-faint')}>{target?.name ?? t('Tag auswählen')}</span>
          </button>
        }
      />
      {target && (
        <p className="mt-4 text-sm text-pretty text-dim">
          {tag.tickets > 0 &&
            `${count(tag.tickets, 'Ticket bekommt stattdessen „{name}“.', 'Tickets bekommen stattdessen „{name}“.', { name: target.name })} `}
          {t('Regeln, Ansichten und Textbausteine ziehen mit um. „{name}“ gibt es danach nicht mehr.', { name: tag.name })}
        </p>
      )}
    </Dialog>
  )
}

function TagRow({ tag }: { tag: TagWithCount }) {
  const act = useAction([bootstrapQuery.queryKey, ['tickets'], ['ticket']])
  const [renaming, setRenaming] = useState(false)
  const [merging, setMerging] = useState(false)
  const remove = async () => {
    const sure = await confirm({
      title: t('„{name}“ löschen?', { name: tag.name }),
      body: tag.tickets
        ? plural(
            tag.tickets,
            'Das Tag verschwindet von {n} Ticket. Das Ticket selbst bleibt.',
            'Das Tag verschwindet von {n} Tickets. Die Tickets selbst bleiben.',
          )
        : t('Kein Ticket benutzt dieses Tag.'),
      action: t('Löschen'),
      danger: true,
    })
    if (sure) await act(() => api.delete(`/tags/${tag.id}`), t('Tag gelöscht'))
  }
  return (
    <li className="flex h-12 items-center gap-2 border-b touch:h-14">
      <ColorPicker
        value={tag.color}
        onChange={(color) => void act(() => api.patch(`/tags/${tag.id}`, { color }))}
        trigger={colorButton(tag.color, t('Farbe von {name} ändern, jetzt {value}', { name: tag.name, value: COLOR_LABELS[tag.color] }))}
      />
      <div className="min-w-0 flex-1">
        {renaming ? (
          <NameInput tag={tag} close={() => setRenaming(false)} />
        ) : (
          <button
            type="button"
            title={t('Umbenennen')}
            onClick={() => setRenaming(true)}
            className="tap block max-w-full rounded text-left text-sm font-medium hover:underline hover:decoration-line-strong hover:underline-offset-4"
          >
            <span className="block truncate">{tag.name}</span>
          </button>
        )}
      </div>
      {tag.tickets ? (
        <Link
          to="/tickets"
          search={{ view: 'all', tag: String(tag.id) }}
          className="tap rounded text-sm text-dim tabular-nums hover:text-fg hover:underline hover:underline-offset-4"
        >
          {count(tag.tickets, 'Ticket', 'Tickets')}
        </Link>
      ) : (
        <span className="text-sm text-faint">{t('Unbenutzt')}</span>
      )}
      <Menu
        align="end"
        trigger={
          <IconButton label={t('Aktionen für {name}', { name: tag.name })}>
            <Ellipsis />
          </IconButton>
        }
        items={[
          { label: t('Umbenennen'), icon: <SquarePen />, onSelect: () => setRenaming(true) },
          { label: t('Zusammenführen'), icon: <Merge />, onSelect: () => setMerging(true) },
          'separator',
          { label: t('Löschen'), icon: <Trash2 />, danger: true, onSelect: () => void remove() },
        ]}
      />
      <MergeDialog tag={tag} open={merging} close={() => setMerging(false)} />
    </li>
  )
}

export function TagsPage() {
  usePageTitle(t('Tags'))
  const { tags } = useBootstrap()
  const [text, setText] = useState('')
  const shown = tags.filter((tag) => tag.name.toLowerCase().includes(text.trim().toLowerCase()))
  return (
    <Page
      narrow
      title={t('Tags')}
      description={t('Schlagworte für Themen, die sich durch viele Tickets ziehen. Du kannst danach filtern, Regeln bauen und auswerten.')}
    >
      <CreateRow />
      {tags.length >= SEARCH_FROM && (
        <SearchInput
          value={text}
          onChange={setText}
          placeholder={t('Tag suchen')}
          aria-label={t('Tags durchsuchen')}
          className="mb-3 w-full sm:w-72"
        />
      )}
      {shown.length ? (
        <ul className="border-t">
          {shown.map((tag) => (
            <TagRow key={tag.id} tag={tag} />
          ))}
        </ul>
      ) : (
        <Empty
          className="border-t"
          icon={<Tag />}
          title={text ? t('Nichts gefunden') : t('Noch keine Tags')}
          body={text ? t('So heißt keines deiner Tags.') : t('Leg oben das erste an, zum Beispiel „Rechnung“ oder „Rückgabe“.')}
        />
      )}
    </Page>
  )
}
