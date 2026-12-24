import { count, t } from '#shared/text.ts'
import type { Macro } from '#shared/types.ts'
import { Copy, Ellipsis, Eye, Lock, Plus, SquarePen, Text, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Page } from '@/components/shell/page.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { Segmented } from '@/components/ui/controls.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { SearchInput } from '@/components/ui/field.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Empty } from '@/components/ui/misc.tsx'
import { Tip } from '@/components/ui/tooltip.tsx'
import { describeActions } from '@/features/ticket/composer/macro-picker.tsx'
import { api } from '@/lib/api.ts'
import { number } from '@/lib/format.ts'
import { useBootstrap, useIsAdmin } from '@/lib/queries.ts'
import { usePageCommands, usePageTitle } from '@/lib/ui.ts'
import { blankMacro, copyOf, MacroDialog, type MacroValues } from './macro-dialog.tsx'
import { fillExample, plainText, useAction } from './tool-shared.tsx'

type Scope = 'all' | 'mine' | 'shared'

interface Opened {
  key: number
  macro: Macro | null
  start: MacroValues
}

const inScope: Record<Scope, (macro: Macro) => boolean> = { all: () => true, mine: (macro) => macro.mine, shared: (macro) => macro.shared }

export function MacrosPage() {
  usePageTitle(t('Textbausteine'))
  const data = useBootstrap()
  const isAdmin = useIsAdmin()
  const act = useAction()
  const [text, setText] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState<Opened>({ key: 0, macro: null, start: blankMacro })
  const editable = (macro: Macro) => macro.mine || isAdmin
  const show = (macro: Macro | null, start: MacroValues) => {
    setOpened({ key: opened.key + 1, macro, start })
    setOpen(true)
  }
  const edit = (macro: Macro) => show(macro, { title: macro.title, html: macro.html, actions: macro.actions, shared: macro.shared })
  const duplicate = (macro: Macro) => show(null, copyOf(macro))
  const create = () => show(null, blankMacro)
  const remove = async (macro: Macro) => {
    const sure = await confirm({
      title: t('„{title}“ löschen?', { title: macro.title }),
      body: t('Bereits verschickte Antworten bleiben unverändert.'),
      action: t('Löschen'),
      danger: true,
    })
    if (sure) await act(() => api.delete(`/macros/${macro.id}`), t('Textbaustein gelöscht'))
  }
  usePageCommands(t('Textbausteine'), [{ id: 'macro-new', label: t('Textbaustein anlegen'), icon: <Plus />, run: create }])

  const wanted = text.trim().toLowerCase()
  const list = data.macros
    .map((macro) => ({ macro, body: plainText(fillExample(macro.html)) }))
    .filter(({ macro, body }) => inScope[scope](macro) && `${macro.title} ${body}`.toLowerCase().includes(wanted))
  const filtered = wanted !== '' || scope !== 'all'

  return (
    <Page
      title={t('Textbausteine')}
      description={t('Fertige Antworten für wiederkehrende Fragen. Beim Schreiben fügst du sie mit / ein.')}
      actions={
        <Button variant="primary" icon={<Plus />} onClick={create}>
          {t('Textbaustein anlegen')}
        </Button>
      }
    >
      {data.macros.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <SearchInput
            value={text}
            onChange={setText}
            placeholder={t('Titel oder Text')}
            aria-label={t('Textbausteine durchsuchen')}
            className="w-full sm:w-72"
          />
          <Segmented
            label={t('Eingrenzen')}
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: t('Alle') },
              { value: 'mine', label: t('Eigene') },
              { value: 'shared', label: t('Geteilte') },
            ]}
          />
        </div>
      )}
      {list.length ? (
        <>
          <div className="hidden h-9 items-center gap-6 border-b text-xs text-faint md:flex">
            <span className="flex-1">{count(list.length, 'Textbaustein', 'Textbausteine')}</span>
            <span className="w-64">{t('Beim Einsetzen')}</span>
            <span className="w-20 text-right">{t('Eingesetzt')}</span>
            <span className="w-8" />
          </div>
          <ul className="max-md:border-t">
            {list.map(({ macro, body }) => {
              const steps = describeActions(macro.actions, data)
                .map((step) => step.text)
                .join(', ')
              return (
                <li
                  key={macro.id}
                  className="relative -mx-2 flex min-h-15 items-center gap-6 rounded-md px-2 py-2.5 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-line hover:bg-hover"
                >
                  <div className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => edit(macro)}
                        className="min-w-0 truncate rounded text-left text-sm font-medium before:absolute before:inset-0 before:rounded-md"
                      >
                        {macro.title}
                      </button>
                      {!macro.shared && (
                        <Tip label={t('Nur für dich sichtbar')}>
                          <Lock aria-label={t('Nur für dich sichtbar')} className="relative size-3.5 shrink-0 text-faint" />
                        </Tip>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-dim">{body}</span>
                    {steps && <span className="mt-0.5 block truncate text-xs text-faint md:hidden">{steps}</span>}
                  </div>
                  <span className="w-64 truncate text-xs text-dim max-md:hidden">{steps}</span>
                  <span className="w-20 text-right text-sm text-dim tabular-nums max-md:hidden">{number(macro.uses)}</span>
                  <Menu
                    align="end"
                    trigger={
                      <IconButton label={t('Weitere Aktionen')} className="relative">
                        <Ellipsis />
                      </IconButton>
                    }
                    items={[
                      {
                        label: editable(macro) ? t('Bearbeiten') : t('Ansehen'),
                        icon: editable(macro) ? <SquarePen /> : <Eye />,
                        onSelect: () => edit(macro),
                      },
                      { label: t('Duplizieren'), icon: <Copy />, onSelect: () => duplicate(macro) },
                      editable(macro) && 'separator',
                      editable(macro) && { label: t('Löschen'), icon: <Trash2 />, danger: true, onSelect: () => void remove(macro) },
                    ]}
                  />
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <Empty
          className="border-t"
          icon={<Text />}
          title={filtered ? t('Nichts gefunden') : t('Noch keine Textbausteine')}
          body={
            filtered
              ? t('Versuch es mit einem anderen Wort oder unter „Alle“.')
              : t('Schreib eine Antwort einmal und setz sie danach mit zwei Tasten ein, samt Namen und Ticketnummer.')
          }
          action={
            filtered ? (
              <Button
                onClick={() => {
                  setText('')
                  setScope('all')
                }}
              >
                {t('Alle anzeigen')}
              </Button>
            ) : (
              <Button onClick={create}>{t('Textbaustein anlegen')}</Button>
            )
          }
        />
      )}
      <MacroDialog
        key={opened.key}
        open={open}
        close={() => setOpen(false)}
        macro={opened.macro}
        start={opened.start}
        editable={!opened.macro || editable(opened.macro)}
        onDuplicate={duplicate}
      />
    </Page>
  )
}
