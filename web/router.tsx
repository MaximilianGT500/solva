import { t } from '#shared/text.ts'
import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
  type ErrorComponentProps,
} from '@tanstack/react-router'
import { Compass } from 'lucide-react'
import { Toaster } from 'sonner'
import { PageLoading } from '@/components/shell/loading.tsx'
import { ButtonLink } from '@/components/ui/button.tsx'
import { ConfirmHost } from '@/components/ui/dialog.tsx'
import { Empty, LoadError } from '@/components/ui/misc.tsx'
import { TipProvider } from '@/components/ui/tooltip.tsx'
import { LoginPage } from '@/features/auth/login-page.tsx'
import { SetupPage } from '@/features/auth/setup-page.tsx'
import { TokenPage } from '@/features/auth/token-page.tsx'
import { bootstrapQuery, queryClient, stateQuery } from '@/lib/queries.ts'
import { cleanSearch, type BoardSearch } from '@/lib/ticket-search.ts'

const Root = () => (
  <TipProvider>
    <Outlet />
    <ConfirmHost />
    <Toaster
      theme="dark"
      position="bottom-right"
      offset={16}
      mobileOffset={12}
      gap={8}
      toastOptions={{
        classNames: {
          toast: '!rounded-lg !border-line-strong !bg-raised !font-sans !text-sm !text-fg !shadow-popup !gap-3',
          description: '!text-dim',
          actionButton: '!h-7 touch:h-10! !rounded-md !bg-fg !px-2.5 !text-xs !font-medium !text-black',
          cancelButton: '!h-7 touch:h-10! !rounded-md !bg-active !px-2.5 !text-xs !font-medium !text-fg',
          error: '!text-red',
        },
      }}
    />
  </TipProvider>
)

const Missing = () => (
  <Empty
    heading="h1"
    className="flex-1"
    icon={<Compass />}
    title={t('Diese Seite gibt es nicht')}
    body={t('Der Link ist veraltet oder hat einen Tippfehler.')}
    action={<ButtonLink to="/tickets">{t('Zu den Tickets')}</ButtonLink>}
  />
)

const Broken = ({ error, reset }: ErrorComponentProps) => <LoadError className="flex-1" error={error} retry={reset} />

const rootRoute = createRootRouteWithContext<{ client: QueryClient }>()({
  component: Root,
  notFoundComponent: Missing,
  errorComponent: Broken,
})

const loadState = (client: QueryClient) => client.ensureQueryData(stateQuery)

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/anmelden',
  validateSearch: (search: Record<string, unknown>): { weiter?: string } => (search.weiter ? { weiter: String(search.weiter) } : {}),
  beforeLoad: async ({ context }) => {
    const state = await loadState(context.client)
    if (state.setup) throw redirect({ to: '/einrichten' })
    if (state.me) throw redirect({ to: '/tickets' })
  },
  component: LoginPage,
})

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/einrichten',
  beforeLoad: async ({ context }) => {
    const state = await loadState(context.client)
    if (!state.setup) throw redirect({ to: '/tickets' })
  },
  component: SetupPage,
})

const tokenRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/einladung/$token',
  beforeLoad: async ({ context }) => {
    await loadState(context.client)
  },
  component: TokenPage,
})

const publicSurveyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/bewerten/$token',
  validateSearch: (search: Record<string, unknown>): { score?: string } => (search.score ? { score: String(search.score) } : {}),
  component: lazyRouteComponent(() => import('@/features/public/survey-page.tsx'), 'PublicSurveyPage'),
})

const publicFormRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/kontakt',
  component: lazyRouteComponent(() => import('@/features/public/form-page.tsx'), 'PublicFormPage'),
})

const publicHelpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/hilfe',
  validateSearch: (search: Record<string, unknown>): { q?: string } => (search.q ? { q: String(search.q) } : {}),
  component: lazyRouteComponent(() => import('@/features/public/help-page.tsx'), 'PublicHelpPage'),
})

const publicArticleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/hilfe/$slug',
  component: lazyRouteComponent(() => import('@/features/public/help-page.tsx'), 'PublicArticlePage'),
})

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: async ({ context, location }) => {
    const state = await loadState(context.client)
    if (state.setup) throw redirect({ to: '/einrichten' })
    if (!state.me) throw redirect({ to: '/anmelden', search: location.href.length > 1 ? { weiter: location.href } : {} })
    await context.client.ensureQueryData(bootstrapQuery)
    return { me: state.me }
  },
  pendingComponent: PageLoading,
  component: lazyRouteComponent(() => import('@/components/shell/app-shell.tsx'), 'AppShell'),
  notFoundComponent: Missing,
})

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/tickets', replace: true })
  },
})

const ticketsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/tickets',
  validateSearch: cleanSearch,
  component: lazyRouteComponent(() => import('@/features/tickets/list-page.tsx'), 'TicketListPage'),
})

const ticketRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/tickets/$id',
  validateSearch: cleanSearch,
  component: lazyRouteComponent(() => import('@/features/ticket/page.tsx'), 'TicketPage'),
})

const adminOnly = ({ context }: { context: { me: { role: string } } }) => {
  if (context.me.role === 'agent') throw redirect({ to: '/einstellungen/profil' })
}

const customersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/kunden',
  component: lazyRouteComponent(() => import('@/features/customers/customers-page.tsx'), 'CustomersPage'),
})

const customerRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/kunden/$id',
  component: lazyRouteComponent(() => import('@/features/customers/customer-page.tsx'), 'CustomerPage'),
})

const organizationsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/organisationen',
  component: lazyRouteComponent(() => import('@/features/customers/organizations-page.tsx'), 'OrganizationsPage'),
})

const organizationRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/organisationen/$id',
  component: lazyRouteComponent(() => import('@/features/customers/organization-page.tsx'), 'OrganizationPage'),
})

const reportsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/berichte',
  validateSearch: (search: Record<string, unknown>): { zeitraum?: string; postfach?: string; agent?: string; team?: string } =>
    Object.fromEntries(['zeitraum', 'postfach', 'agent', 'team'].filter((key) => search[key]).map((key) => [key, String(search[key])])),
  component: lazyRouteComponent(() => import('@/features/reports/reports-page.tsx'), 'ReportsPage'),
})

const boardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/board',
  validateSearch: (search: Record<string, unknown>): BoardSearch => ({
    ...cleanSearch(search),
    ...(search.gruppe ? { gruppe: String(search.gruppe) } : {}),
  }),
  component: lazyRouteComponent(() => import('@/features/tickets/board-page.tsx'), 'BoardPage'),
})

const articlesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/artikel',
  component: lazyRouteComponent(() => import('@/features/articles/articles-page.tsx'), 'ArticlesPage'),
})

const articleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/artikel/$id',
  component: lazyRouteComponent(() => import('@/features/articles/article-page.tsx'), 'ArticlePage'),
})

const fieldsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/felder',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/fields-page.tsx'), 'FieldsPage'),
})

const helpRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/hilfecenter',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/help-page.tsx'), 'HelpPage'),
})

const settingsIndexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen',
  beforeLoad: () => {
    throw redirect({ to: '/einstellungen/profil', replace: true })
  },
})

const profileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/profil',
  component: lazyRouteComponent(() => import('@/features/settings/profile-page.tsx'), 'ProfilePage'),
})

const securityRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/sicherheit',
  component: lazyRouteComponent(() => import('@/features/settings/security-page.tsx'), 'SecurityPage'),
})

const workspaceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/allgemein',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/workspace-page.tsx'), 'WorkspacePage'),
})

const mailboxesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/postfaecher',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/mailboxes-page.tsx'), 'MailboxesPage'),
})

const mailboxConnectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/postfaecher/neu',
  validateSearch: (search: Record<string, unknown>): { start?: string } => (search.start ? { start: String(search.start) } : {}),
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/mailbox-connect-page.tsx'), 'MailboxConnectPage'),
})

const mailboxRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/postfaecher/$id',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/mailbox-page.tsx'), 'MailboxPage'),
})

const teamRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/team',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/team-page.tsx'), 'TeamPage'),
})

const macrosRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/textbausteine',
  component: lazyRouteComponent(() => import('@/features/settings/macros-page.tsx'), 'MacrosPage'),
})

const tagsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/tags',
  component: lazyRouteComponent(() => import('@/features/settings/tags-page.tsx'), 'TagsPage'),
})

const rulesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/regeln',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/rules-page.tsx'), 'RulesPage'),
})

const ruleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/regeln/$id',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/rule-page.tsx'), 'RulePage'),
})

const slaRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/fristen',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/sla-page.tsx'), 'SlaPage'),
})

const formRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/formular',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/form-page.tsx'), 'FormPage'),
})

const surveyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/umfrage',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/survey-page.tsx'), 'SurveyPage'),
})

const webhooksRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/webhooks',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/webhooks-page.tsx'), 'WebhooksPage'),
})

const keysRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/api',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/keys-page.tsx'), 'KeysPage'),
})

const dataRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/daten',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/data-page.tsx'), 'DataPage'),
})

const auditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/einstellungen/protokoll',
  beforeLoad: adminOnly,
  component: lazyRouteComponent(() => import('@/features/settings/audit-page.tsx'), 'AuditPage'),
})

const routeTree = rootRoute.addChildren([
  loginRoute,
  setupRoute,
  tokenRoute,
  publicSurveyRoute,
  publicFormRoute,
  publicHelpRoute,
  publicArticleRoute,
  appRoute.addChildren([
    indexRoute,
    ticketsRoute,
    ticketRoute,
    customersRoute,
    customerRoute,
    organizationsRoute,
    organizationRoute,
    reportsRoute,
    boardRoute,
    articlesRoute,
    articleRoute,
    settingsIndexRoute,
    profileRoute,
    securityRoute,
    workspaceRoute,
    mailboxesRoute,
    mailboxConnectRoute,
    mailboxRoute,
    teamRoute,
    macrosRoute,
    tagsRoute,
    rulesRoute,
    ruleRoute,
    slaRoute,
    formRoute,
    fieldsRoute,
    helpRoute,
    surveyRoute,
    webhooksRoute,
    keysRoute,
    dataRoute,
    auditRoute,
  ]),
])

export const router = createRouter({
  routeTree,
  context: { client: queryClient },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  defaultPendingMs: 200,
  scrollRestoration: false,
  parseSearch: (text) => Object.fromEntries(new URLSearchParams(text)),
  stringifySearch: (search) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(search)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
    }
    const text = params.toString().replaceAll('%2C', ',')
    return text ? `?${text}` : ''
  },
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
