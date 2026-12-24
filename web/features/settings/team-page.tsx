import { ROLE_HINTS, ROLE_LABELS, type Role } from '#shared/domain.ts'
import { count, t } from '#shared/text.ts'
import type { Team, TeamMember } from '#shared/types.ts'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  Check,
  ChevronsUpDown,
  Copy,
  Ellipsis,
  KeyRound,
  MailPlus,
  Pencil,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserPlus,
  UserRoundCheck,
  UserRoundX,
  UsersRound,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Page } from '@/components/shell/page.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { RadioCards } from '@/components/ui/controls.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Avatar, Badge, Empty, Notice } from '@/components/ui/misc.tsx'
import { Picker } from '@/components/ui/picker.tsx'
import { Tip } from '@/components/ui/tooltip.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { number, relative } from '@/lib/format.ts'
import { useNow } from '@/lib/hooks.ts'
import { bootstrapQuery, useBootstrap, useMe } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'

interface Invitation {
  name: string
  email: string
  link: string
  mailed: boolean
  reset: boolean
}

function useChange() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ run }: { run: () => Promise<unknown>; done?: string }) => {
      await run()
      await client.invalidateQueries(bootstrapQuery)
    },
    onSuccess: (_, { done }) => done && toast(done),
    onError: (error) => toast.error(errorText(error)),
  })
}

export function TeamPage() {
  usePageTitle(t('Team'))
  const { users, teams } = useBootstrap()
  const [inviting, setInviting] = useState(false)
  const [invitation, setInvitation] = useState<Invitation | null>(null)
  const [editing, setEditing] = useState<TeamMember | null>(null)
  const [team, setTeam] = useState<Team | 'new' | null>(null)
  return (
    <Page
      title={t('Team')}
      description={t('Wer hier mitarbeitet und wer was darf.')}
      actions={
        <Button variant="primary" icon={<UserPlus />} onClick={() => setInviting(true)}>
          {t('Person einladen')}
        </Button>
      }
    >
      <section aria-label={t('Personen')}>
        <div className="hidden h-9 items-center gap-4 border-b text-xs text-faint lg:flex">
          <span className="flex-1">{count(users.length, 'Person', 'Personen')}</span>
          <span className="w-32">{t('Rolle')}</span>
          <span className="w-44">{t('Teams')}</span>
          <span className="w-20 text-right">{t('Offen')}</span>
          <span className="w-32 text-right">{t('Zuletzt hier')}</span>
          <span className="w-8" />
        </div>
        <ul className="max-lg:border-t">
          {users.map((member) => (
            <MemberRow key={member.id} member={member} teams={teams} onEdit={() => setEditing(member)} onInvitation={setInvitation} />
          ))}
        </ul>
      </section>

      <section className="mt-14" aria-label={t('Teams')}>
        <div className="mb-3 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">{t('Teams')}</h2>
            <p className="mt-0.5 text-sm text-dim">{t('Tickets lassen sich einem Team zuweisen, wenn noch keine Person feststeht.')}</p>
          </div>
          <Button icon={<UsersRound />} onClick={() => setTeam('new')}>
            {t('Team anlegen')}
          </Button>
        </div>
        {teams.length ? (
          <ul className="border-t">
            {teams.map((entry) => (
              <TeamRow key={entry.id} team={entry} users={users} onEdit={() => setTeam(entry)} />
            ))}
          </ul>
        ) : (
          <Empty
            className="border-y"
            icon={<UsersRound />}
            title={t('Noch keine Teams')}
            body={t('Zum Beispiel Technik und Buchhaltung. Für kleine Gruppen geht es auch ohne.')}
          />
        )}
      </section>

      {inviting && <InviteDialog onClose={() => setInviting(false)} onDone={setInvitation} />}
      {invitation && <LinkDialog invitation={invitation} onClose={() => setInvitation(null)} />}
      {editing && <MemberDialog member={editing} onClose={() => setEditing(null)} />}
      {team && <TeamDialog team={team === 'new' ? null : team} onClose={() => setTeam(null)} />}
    </Page>
  )
}

function MemberRow({
  member,
  teams,
  onEdit,
  onInvitation,
}: {
  member: TeamMember
  teams: Team[]
  onEdit: () => void
  onInvitation: (invitation: Invitation) => void
}) {
  const me = useMe()
  const now = useNow()
  const change = useChange()
  const self = member.id === me.id
  const owner = member.role === 'owner'
  const patch = (body: object, done: string) => change.mutate({ run: () => api.patch(`/team/${member.id}`, body), done })

  const invite = () =>
    change.mutate({
      run: async () => {
        const result = await api.post<{ link: string; mailed: boolean }>(`/team/${member.id}/invite`)
        onInvitation({ ...result, name: member.name, email: member.email, reset: !member.pending })
      },
    })

  const disable = async () => {
    const open = member.openTickets ? ` ${count(member.openTickets, 'offenes Ticket bleibt', 'offene Tickets bleiben')} zugewiesen.` : ''
    if (
      await confirm({
        title: t('{name} deaktivieren?', { name: member.name }),
        body: t('Die Person wird sofort abgemeldet und kann sich nicht mehr anmelden.{open}', { open }),
        action: t('Deaktivieren'),
        danger: true,
      })
    )
      patch({ disabled: true }, t('Person deaktiviert'))
  }

  const reset = async () => {
    if (
      await confirm({
        title: t('Zweiten Faktor zurücksetzen?'),
        body: t(
          '{name} meldet sich danach nur mit dem Passwort an und kann ihn neu einrichten. Vergewissere dich vorher, dass die Bitte wirklich von dieser Person kommt.',
          { name: member.name },
        ),
        action: t('Zurücksetzen'),
        danger: true,
      })
    )
      patch({ twoFactor: false }, t('Zweiter Faktor zurückgesetzt'))
  }

  const remove = async () => {
    const body = [
      t('{name} verschwindet aus dem Team. Nachrichten und Tickets bleiben erhalten.', { name: member.name }),
      member.openTickets
        ? count(member.openTickets, 'offenes Ticket ist danach niemandem zugewiesen.', 'offene Tickets sind danach niemandem zugewiesen.')
        : '',
    ].join(' ')
    if (await confirm({ title: t('Person entfernen?'), body, action: t('Entfernen'), danger: true }))
      change.mutate({ run: () => api.delete(`/team/${member.id}`), done: t('Person entfernt') })
  }

  const names = teams.filter((team) => member.teams.includes(team.id)).map((team) => team.name)
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b py-3 lg:flex-nowrap">
      <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
        <Avatar name={member.name} size="md" className={member.disabled ? 'opacity-45' : undefined} />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
            <span className={member.disabled ? 'truncate text-dim' : 'truncate'}>{member.name}</span>
            {self && <Badge>{t('Du')}</Badge>}
            {member.pending && !member.disabled && <Badge tone="amber">{t('Eingeladen')}</Badge>}
            {member.disabled && <Badge tone="red">{t('Deaktiviert')}</Badge>}
            {member.away && !member.disabled && <Badge>{t('Abwesend')}</Badge>}
            {member.twoFactor && (
              <Tip label={t('Zweiter Faktor aktiv')}>
                <ShieldCheck className="size-3.5 text-green" aria-label={t('Zweiter Faktor aktiv')} />
              </Tip>
            )}
          </p>
          <p className="truncate text-xs text-dim">{member.email}</p>
        </div>
      </div>
      <div className="lg:order-last">
        <Menu
          align="end"
          trigger={
            <IconButton label={t('Aktionen für {name}', { name: member.name })}>
              <Ellipsis />
            </IconButton>
          }
          items={[
            { label: t('Bearbeiten'), icon: <Pencil />, onSelect: onEdit },
            !member.disabled && member.pending && { label: t('Neuer Einladungslink'), icon: <MailPlus />, onSelect: invite },
            !member.disabled && !member.pending && !owner && { label: t('Passwort zurücksetzen'), icon: <KeyRound />, onSelect: invite },
            member.twoFactor &&
              !self &&
              !owner && { label: t('Zweiten Faktor zurücksetzen'), icon: <ShieldOff />, onSelect: () => void reset() },
            !self && !owner && 'separator',
            !self &&
              !owner &&
              member.disabled && {
                label: t('Aktivieren'),
                icon: <UserRoundCheck />,
                onSelect: () => patch({ disabled: false }, t('Person aktiviert')),
              },
            !self && !owner && !member.disabled && { label: t('Deaktivieren'), icon: <UserRoundX />, onSelect: () => void disable() },
            !self && !owner && { label: t('Entfernen'), icon: <Trash2 />, danger: true, onSelect: () => void remove() },
          ]}
        />
      </div>
      <div className="flex w-full items-center gap-4 text-sm text-dim max-lg:pl-11 max-lg:text-xs lg:contents">
        <span className="lg:w-32">
          {owner || self ? (
            <Tip label={ROLE_HINTS[member.role]}>
              <span className="text-fg">{ROLE_LABELS[member.role]}</span>
            </Tip>
          ) : (
            <Menu
              trigger={
                <button
                  type="button"
                  className="-ml-2 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-fg hover:bg-active max-lg:text-xs touch:h-10"
                >
                  {ROLE_LABELS[member.role]}
                  <ChevronsUpDown className="size-3.5 text-faint" />
                </button>
              }
              items={(['admin', 'agent'] as const).map((role) => ({
                label: ROLE_LABELS[role],
                hint: ROLE_HINTS[role],
                checked: member.role === role,
                onSelect: () => member.role !== role && patch({ role }, t('Rolle geändert')),
              }))}
            />
          )}
        </span>
        <span className="truncate lg:w-44">{names.join(', ') || <span className="text-faint max-lg:hidden">{t('Keine')}</span>}</span>
        <span className="tabular-nums lg:w-20 lg:text-right">
          {member.openTickets > 0 ? (
            <Link to="/tickets" search={{ view: 'open', assignee: String(member.id) }} className="tap rounded text-fg hover:underline">
              {number(member.openTickets)}
              <span className="lg:hidden"> {t('offen')}</span>
            </Link>
          ) : (
            <span className="text-faint max-lg:hidden">0</span>
          )}
        </span>
        <span className="text-xs text-faint max-lg:ml-auto lg:w-32 lg:text-right">
          {member.lastSeenAt ? relative(member.lastSeenAt, now) : member.pending ? t('Noch nie') : t('Unbekannt')}
        </span>
      </div>
    </li>
  )
}

function TeamRow({ team, users, onEdit }: { team: Team; users: TeamMember[]; onEdit: () => void }) {
  const change = useChange()
  const members = users.filter((user) => team.members.includes(user.id))
  const remove = async () => {
    const body = team.openTickets
      ? `${count(team.openTickets, 'offenes Ticket gehört danach zu keinem Team mehr.', 'offene Tickets gehören danach zu keinem Team mehr.')} ${t('Die Personen bleiben.')}`
      : t('Die Personen bleiben, nur die Gruppe verschwindet.')
    if (await confirm({ title: t('Team {name} löschen?', { name: team.name }), body, action: t('Löschen'), danger: true }))
      change.mutate({ run: () => api.delete(`/teams/${team.id}`), done: t('Team gelöscht') })
  }
  return (
    <li className="flex min-h-15 items-center gap-4 border-b py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{team.name}</p>
        <p className="truncate text-xs text-dim">{members.map((member) => member.name).join(', ') || t('Noch niemand dabei')}</p>
      </div>
      <span className="flex gap-1 max-sm:hidden" aria-hidden="true">
        {members.slice(0, 5).map((member) => (
          <Avatar key={member.id} name={member.name} />
        ))}
      </span>
      <Link
        to="/tickets"
        search={{ view: 'open', team: String(team.id) }}
        className="tap w-20 shrink-0 rounded text-right text-sm text-dim tabular-nums hover:text-fg hover:underline"
      >
        {t('{n} offen', { n: number(team.openTickets) })}
      </Link>
      <Menu
        align="end"
        trigger={
          <IconButton label={t('Aktionen für {name}', { name: team.name })}>
            <Ellipsis />
          </IconButton>
        }
        items={[
          { label: t('Bearbeiten'), icon: <Pencil />, onSelect: onEdit },
          { label: t('Löschen'), icon: <Trash2 />, danger: true, onSelect: () => void remove() },
        ]}
      />
    </li>
  )
}

interface FormDialogProps {
  title: string
  description?: string
  action: string
  ready: boolean
  done?: string
  onClose: () => void
  run: () => Promise<unknown>
  children: (errors: Record<string, string>) => ReactNode
}

function FormDialog({ title, description, action, ready, done, onClose, run, children }: FormDialogProps) {
  const client = useQueryClient()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    setErrors({})
    try {
      await run()
      await client.invalidateQueries(bootstrapQuery)
      if (done) toast(done)
      onClose()
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length) setErrors(error.fields)
      else toast.error(errorText(error))
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={title}
      description={description}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={onClose}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!ready}>
            {action}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">{children(errors)}</div>
    </Dialog>
  )
}

function InviteDialog({ onClose, onDone }: { onClose: () => void; onDone: (invitation: Invitation) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Exclude<Role, 'owner'>>('agent')
  return (
    <FormDialog
      title={t('Person einladen')}
      description={t('Sie bekommt einen Link, legt ihr Passwort selbst fest und kann danach loslegen.')}
      action={t('Einladen')}
      ready={Boolean(name.trim() && email.includes('@'))}
      onClose={onClose}
      run={async () => {
        const result = await api.post<{ link: string; mailed: boolean }>('/team', { name: name.trim(), email: email.trim(), role })
        onDone({ ...result, name: name.trim(), email: email.trim(), reset: false })
      }}
    >
      {(errors) => (
        <>
          <Field label={t('Name')} error={errors.name}>
            <Input autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label={t('E-Mail')} error={errors.email}>
            <Input type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <RadioCards
            label={t('Rolle')}
            value={role}
            onChange={setRole}
            options={(['agent', 'admin'] as const).map((value) => ({ value, label: ROLE_LABELS[value], hint: ROLE_HINTS[value] }))}
          />
        </>
      )}
    </FormDialog>
  )
}

function LinkDialog({ invitation, onClose }: { invitation: Invitation; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const { name, email, link, mailed, reset } = invitation
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={reset ? t('Link für ein neues Passwort') : t('Einladung erstellt')}
      description={
        mailed
          ? t('Der Link ist per Mail an {email} unterwegs. Du kannst ihn auch selbst weitergeben.', { email })
          : t('Schick diesen Link an {name}. Er ging nicht per Mail raus.', { name })
      }
      onSubmit={onClose}
      footer={
        <Button type="submit" variant="primary">
          {t('Fertig')}
        </Button>
      }
    >
      <div className="flex gap-2">
        <Input readOnly mono value={link} aria-label={t('Link')} onFocus={(event) => event.target.select()} />
        <Button
          square
          aria-label={t('Link kopieren')}
          className="size-10 shrink-0"
          onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}
        >
          {copied ? <Check className="text-green" /> : <Copy />}
        </Button>
      </div>
      <p className="mt-3 text-sm text-dim">
        {reset
          ? t('Gilt eine Stunde und funktioniert einmal. Wer ihn hat, kann das Passwort festlegen.')
          : t('Gilt sieben Tage und funktioniert einmal. Wer ihn hat, kann das Passwort festlegen.')}
      </p>
    </Dialog>
  )
}

function MemberDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const me = useMe()
  const { teams } = useBootstrap()
  const [name, setName] = useState(member.name)
  const [email, setEmail] = useState(member.email)
  const [chosen, setChosen] = useState(member.teams)
  const [away, setAway] = useState(member.away)
  const locked = member.role === 'owner' && member.id !== me.id
  const dirty =
    name !== member.name || email !== member.email || away !== member.away || JSON.stringify(chosen) !== JSON.stringify(member.teams)
  return (
    <FormDialog
      title={t('{name} bearbeiten', { name: member.name })}
      action={t('Speichern')}
      done={t('Person gespeichert')}
      ready={dirty && Boolean(name.trim() && email.includes('@'))}
      onClose={onClose}
      run={() => api.patch(`/team/${member.id}`, { name: name.trim(), ...(locked ? {} : { email: email.trim() }), away, teams: chosen })}
    >
      {(errors) => (
        <>
          <Field label={t('Name')} error={errors.name}>
            <Input autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field
            label={t('E-Mail')}
            hint={locked ? t('Kann nur der Inhaber selbst ändern.') : t('Damit meldet sich die Person an.')}
            error={errors.email}
          >
            <Input type="email" autoComplete="off" readOnly={locked} value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          {teams.length > 0 && (
            <Field label={t('Teams')} optional>
              <PeoplePicker
                label={t('Teams')}
                empty={t('Keine')}
                items={teams.map((team) => ({ value: team.id, label: team.name }))}
                value={chosen}
                onChange={setChosen}
              />
            </Field>
          )}
          <RadioCards
            label={t('Anwesenheit')}
            value={away ? 'away' : 'here'}
            onChange={(value) => setAway(value === 'away')}
            options={[
              { value: 'here', label: t('Da'), hint: t('Bekommt neue Tickets zugewiesen') },
              { value: 'away', label: t('Abwesend'), hint: t('Automatische Zuweisungen lassen die Person aus') },
            ]}
          />
        </>
      )}
    </FormDialog>
  )
}

function TeamDialog({ team, onClose }: { team: Team | null; onClose: () => void }) {
  const { users } = useBootstrap()
  const [name, setName] = useState(team?.name ?? '')
  const [members, setMembers] = useState(team?.members ?? [])
  const dirty = name !== (team?.name ?? '') || JSON.stringify(members) !== JSON.stringify(team?.members ?? [])
  return (
    <FormDialog
      title={team ? t('Team bearbeiten') : t('Team anlegen')}
      action={team ? t('Speichern') : t('Anlegen')}
      done={team ? t('Team gespeichert') : t('Team angelegt')}
      ready={dirty && Boolean(name.trim())}
      onClose={onClose}
      run={() =>
        team ? api.patch(`/teams/${team.id}`, { name: name.trim(), members }) : api.post('/teams', { name: name.trim(), members })
      }
    >
      {(errors) => (
        <>
          <Field label={t('Name')} error={errors.name}>
            <Input maxLength={60} placeholder={t('Technik')} value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label={t('Personen')} optional>
            <PeoplePicker
              label={t('Personen')}
              empty={t('Niemand ausgewählt')}
              items={users
                .filter((user) => !user.disabled)
                .map((user) => ({ value: user.id, label: user.name, hint: user.email, icon: <Avatar name={user.name} size="xs" /> }))}
              value={members}
              onChange={setMembers}
            />
          </Field>
          {!team && <Notice>{t('Neue Tickets landen über eine Regel oder über die Einstellungen des Postfachs beim Team.')}</Notice>}
        </>
      )}
    </FormDialog>
  )
}

interface PeoplePickerProps {
  label: string
  empty: string
  items: { value: number; label: string; hint?: string; icon?: ReactNode }[]
  value: number[]
  onChange: (value: number[]) => void
}

function PeoplePicker({ label, empty, items, value, onChange }: PeoplePickerProps) {
  const names = items.filter((item) => value.includes(item.value)).map((item) => item.label)
  return (
    <Picker
      multiple
      searchable={items.length > 7}
      items={items}
      value={value}
      onChange={onChange}
      trigger={
        <button type="button" aria-label={label} className="field flex h-10 items-center justify-between gap-2 px-3 text-left">
          <span className={names.length ? 'truncate' : 'truncate text-faint'}>{names.join(', ') || empty}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-faint" />
        </button>
      }
    />
  )
}
