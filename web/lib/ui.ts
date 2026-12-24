import { useQuery } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import type { Address } from '#shared/types.ts'
import { useTitle } from './hooks.ts'
import { countsQuery, useAppState } from './queries.ts'
import { createStore, persisted } from './store.ts'

export interface NewTicketState {
  open: boolean
  to?: Address
  subject?: string
  mailboxId?: number
}

export const newTicket = createStore<NewTicketState>({ open: false })
export const openNewTicket = (preset: Omit<NewTicketState, 'open'> = {}) => newTicket.set({ ...preset, open: true })

export const palette = createStore(false)
export const help = createStore(false)
export const drawer = createStore(false)
export const sidebarHidden = persisted('sidebar-hidden', false)

export interface Command {
  id: string
  label: string
  icon?: ReactNode
  keywords?: string
  keys?: string
  run: () => void
}

export const pageCommands = createStore<{ heading: string; commands: Command[] } | null>(null)

export function usePageCommands(heading: string, commands: Command[]) {
  useEffect(() => {
    pageCommands.set({ heading, commands })
  })
  useEffect(() => () => pageCommands.set(null), [])
}

export function usePageTitle(title: string) {
  const { workspace } = useAppState()
  const { data } = useQuery(countsQuery)
  useTitle(`${data?.unread ? `(${data.unread}) ` : ''}${title} – ${workspace}`)
}
