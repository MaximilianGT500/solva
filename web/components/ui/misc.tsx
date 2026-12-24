import { t } from '#shared/text.ts'
import { CircleAlert } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { errorText } from '@/lib/api.ts'
import { initials } from '@/lib/format.ts'
import { Button } from './button.tsx'

const tones = {
  gray: 'bg-active text-dim',
  blue: 'bg-blue-soft text-blue',
  purple: 'bg-purple-soft text-purple',
  pink: 'bg-pink-soft text-pink',
  red: 'bg-red-soft text-red',
  amber: 'bg-amber-soft text-amber',
  green: 'bg-green-soft text-green',
  teal: 'bg-teal-soft text-teal',
} as const

export type Tone = keyof typeof tones

export function Badge({
  tone = 'gray',
  icon,
  className,
  children,
}: {
  tone?: Tone
  icon?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex h-5 max-w-full items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap [&_svg]:size-3',
        tones[tone],
        className,
      )}
    >
      {icon}
      <span className="truncate">{children}</span>
    </span>
  )
}

const sizes = {
  xs: 'size-5 text-3xs',
  sm: 'size-6 text-2xs',
  md: 'size-8 text-xs',
  lg: 'size-12 text-lg',
} as const

export function Avatar({
  name,
  size = 'sm',
  status,
  className,
}: {
  name: string
  size?: keyof typeof sizes
  status?: 'online' | 'away'
  className?: string
}) {
  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex items-center justify-center rounded-full bg-[#1f1f1f] font-medium text-dim ring-1 ring-line-strong ring-inset',
          sizes[size],
        )}
      >
        {initials(name)}
      </span>
      {status && (
        <span
          className={cn(
            'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-bg',
            status === 'online' ? 'bg-green' : 'bg-amber',
          )}
        />
      )}
    </span>
  )
}

export const Skeleton = ({ className }: { className?: string }) => (
  <span aria-hidden="true" className={cn('block animate-pulse rounded bg-active', className)} />
)

interface EmptyProps {
  title: string
  body?: ReactNode
  icon?: ReactNode
  action?: ReactNode
  heading?: 'h1' | 'h2'
  className?: string
}

export function Empty({ title, body, icon, action, heading: Heading = 'h2', className }: EmptyProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-16 text-center', className)}>
      {icon && <div className="mb-5 text-faint [&>svg]:size-6">{icon}</div>}
      <Heading className="text-lg font-medium tracking-tight">{title}</Heading>
      {body && <p className="mt-1.5 max-w-sm text-sm text-pretty text-dim">{body}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}

export function LoadError({ error, retry, className }: { error: unknown; retry?: () => void; className?: string }) {
  return (
    <Empty
      className={className}
      icon={<CircleAlert />}
      title={t('Das konnte nicht geladen werden')}
      body={errorText(error)}
      action={retry && <Button onClick={retry}>{t('Erneut versuchen')}</Button>}
    />
  )
}

const notices = {
  info: 'border-line-strong bg-raised text-dim',
  warning: 'border-amber/30 bg-amber-soft text-amber',
  error: 'border-red/30 bg-red-soft text-red',
  success: 'border-green/30 bg-green-soft text-green',
} as const

interface NoticeProps {
  tone?: keyof typeof notices
  icon?: ReactNode
  title?: ReactNode
  action?: ReactNode
  className?: string
  children?: ReactNode
}

export function Notice({ tone = 'info', icon, title, action, className, children }: NoticeProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cn('flex items-start gap-3 rounded-lg border px-3.5 py-3 text-sm', notices[tone], className)}
    >
      {icon && <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon}</span>}
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cn('text-pretty', title && 'mt-0.5 opacity-85')}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section className={cn('rounded-lg border bg-raised', className)} {...props} />
}

interface SettingsCardProps {
  title: string
  description?: ReactNode
  footer?: ReactNode
  actions?: ReactNode
  onSubmit?: () => void
  tone?: 'default' | 'danger'
  className?: string
  children?: ReactNode
}

export function SettingsCard({ title, description, footer, actions, onSubmit, tone = 'default', className, children }: SettingsCardProps) {
  const content = (
    <>
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
            {description && <div className="mt-1 max-w-[65ch] text-sm text-pretty text-dim">{description}</div>}
          </div>
          {actions}
        </div>
        {children && <div className="mt-5">{children}</div>}
      </div>
      {footer && (
        <footer
          className={cn(
            'flex min-h-14 flex-wrap items-center justify-between gap-3 rounded-b-lg border-t px-5 py-3 text-sm text-dim sm:px-6',
            tone === 'danger' ? 'border-red/25 bg-red-soft' : 'bg-bg/60',
          )}
        >
          {footer}
        </footer>
      )}
    </>
  )
  const look = cn('block rounded-lg border bg-raised', tone === 'danger' && 'border-red/35', className)
  if (!onSubmit) return <section className={look}>{content}</section>
  return (
    <form
      noValidate
      className={look}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      {content}
    </form>
  )
}

interface PageHeaderProps {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  lead?: ReactNode
  className?: string
  children?: ReactNode
}

export function PageHeader({ title, description, actions, lead, className, children }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-4', className)}>
      <div className="min-w-0">
        {lead}
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description && <p className="mt-1 max-w-[65ch] text-base text-pretty text-dim">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      {children}
    </header>
  )
}
