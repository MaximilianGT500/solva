import { t } from '#shared/text.ts'
import { useStore } from '@/lib/store.ts'
import { help } from '@/lib/ui.ts'
import { Dialog } from '../ui/dialog.tsx'
import { Keys } from '../ui/kbd.tsx'

const groups = [
  {
    title: t('Überall'),
    entries: [
      ['mod+k', t('Suche und Befehle')],
      ['/', t('In Tickets suchen')],
      ['c', t('Neues Ticket')],
      ['b', t('Benachrichtigungen')],
      ['[', t('Seitenleiste ein- und ausblenden')],
      ['?', t('Diese Übersicht')],
    ],
  },
  {
    title: t('Gehe zu'),
    entries: [
      ['g m', t('Meine Tickets')],
      ['g u', t('Nicht zugewiesen')],
      ['g o', t('Offen')],
      ['g w', t('Wartend')],
      ['g k', t('Kunden')],
      ['g b', t('Berichte')],
      ['g e', t('Einstellungen')],
    ],
  },
  {
    title: t('Ticketliste'),
    entries: [
      ['j', t('Nächstes Ticket')],
      ['k', t('Vorheriges Ticket')],
      ['enter', t('Ticket öffnen')],
      ['x', t('Auswählen')],
      ['mod+a', t('Alle auswählen')],
      ['escape', t('Auswahl aufheben')],
    ],
  },
  {
    title: t('Im Ticket'),
    entries: [
      ['r', t('Antworten')],
      ['n', t('Interne Notiz')],
      ['f', t('Weiterleiten')],
      ['mod+enter', t('Senden')],
      ['mod+shift+enter', t('Senden und lösen')],
      ['m', t('Textbaustein einfügen')],
      ['j', t('Nächstes Ticket der Liste')],
      ['k', t('Vorheriges Ticket der Liste')],
      ['escape', t('Zurück zur Liste')],
    ],
  },
  {
    title: t('Ticket bearbeiten'),
    entries: [
      ['e', t('Lösen')],
      ['i', t('Mir zuweisen')],
      ['a', t('Zuweisen an')],
      ['s', t('Status')],
      ['p', t('Priorität')],
      ['t', t('Tags')],
      ['z', t('Zurückstellen')],
      ['u', t('Als ungelesen markieren')],
      ['!', t('Spam')],
      ['#', t('In den Papierkorb')],
    ],
  },
] as const

export function ShortcutsDialog() {
  const open = useStore(help)
  return (
    <Dialog open={open} onOpenChange={help.set} title={t('Tastenkürzel')} size="lg">
      <div className="columns-1 gap-10 sm:columns-2">
        {groups.map((group) => (
          <section key={group.title} className="mb-6 break-inside-avoid">
            <h3 className="mb-1 text-sm font-medium">{group.title}</h3>
            <dl>
              {group.entries.map(([combo, label]) => (
                <div key={combo + label} className="flex h-8 items-center justify-between gap-4 border-b text-sm last:border-0">
                  <dt className="truncate text-dim">{label}</dt>
                  <dd>
                    <Keys combo={combo} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
