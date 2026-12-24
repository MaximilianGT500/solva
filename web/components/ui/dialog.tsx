import { t } from '#shared/text.ts'
import { AlertDialog } from '@base-ui/react/alert-dialog'
import { Dialog as Base } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import { useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { cn } from '@/lib/cn.ts'
import { rich } from '@/lib/rich.tsx'
import { createStore, useStore } from '@/lib/store.ts'
import { Button, IconButton } from './button.tsx'
import { Input } from './field.tsx'

const widths = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' } as const

const backdrop = 'fixed inset-0 z-40 bg-black/70 transition-opacity duration-150 data-starting-style:opacity-0 data-ending-style:opacity-0'

const surface =
  'fixed z-50 flex max-h-[min(92dvh,52rem)] w-full flex-col bg-raised shadow-popup outline-none transition-[opacity,transform] duration-180 ease-out inset-x-0 bottom-0 rounded-t-xl pb-[env(safe-area-inset-bottom)] max-sm:data-starting-style:translate-y-full max-sm:data-ending-style:translate-y-full sm:inset-x-auto sm:bottom-auto sm:top-[max(6vh,calc(50%-26rem))] sm:left-1/2 sm:-translate-x-1/2 sm:rounded-xl sm:pb-0 sm:data-starting-style:scale-[0.98] sm:data-starting-style:opacity-0 sm:data-ending-style:scale-[0.98] sm:data-ending-style:opacity-0'

interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  size?: keyof typeof widths
  footer?: ReactNode
  onSubmit?: () => void
  initialFocus?: RefObject<HTMLElement | null>
  dismissable?: boolean
  bodyClass?: string
  children?: ReactNode
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  footer,
  onSubmit,
  initialFocus,
  dismissable = true,
  bodyClass,
  children,
}: DialogProps) {
  const popup = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const firstField = () =>
    body.current?.querySelector<HTMLElement>('[data-autofocus], input:not([type="hidden"]), textarea, [contenteditable="true"]') ??
    popup.current
  const submit = (event: FormEvent) => {
    event.preventDefault()
    event.stopPropagation()
    onSubmit?.()
  }
  const inner = (
    <>
      <header className="flex items-start justify-between gap-4 px-5 pt-5 pb-1 sm:px-6">
        <div className="min-w-0">
          <Base.Title className="text-lg font-semibold tracking-tight">{title}</Base.Title>
          {description && <Base.Description className="mt-1 text-sm text-pretty text-dim">{description}</Base.Description>}
        </div>
        <Base.Close
          render={
            <IconButton label={t('Schließen')} size="sm" className="-mt-1 -mr-2">
              <X />
            </IconButton>
          }
        />
      </header>
      {children && (
        <div ref={body} className={cn('scroll-area min-h-0 flex-1 px-5 py-4 sm:px-6', bodyClass)}>
          {children}
        </div>
      )}
      {footer && (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t bg-bg/50 px-5 py-3 sm:rounded-b-xl sm:px-6">
          {footer}
        </footer>
      )}
    </>
  )
  return (
    <Base.Root open={open} onOpenChange={onOpenChange} disablePointerDismissal={!dismissable}>
      <Base.Portal>
        <Base.Backdrop className={backdrop} />
        <Base.Popup ref={popup} className={cn(surface, widths[size])} initialFocus={initialFocus ?? firstField}>
          {onSubmit ? (
            <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
              {inner}
            </form>
          ) : (
            inner
          )}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  )
}

interface SheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  side?: 'left' | 'right'
  className?: string
  children: ReactNode
}

export function Sheet({ open, onOpenChange, title, side = 'right', className, children }: SheetProps) {
  return (
    <Base.Root open={open} onOpenChange={onOpenChange}>
      <Base.Portal>
        <Base.Backdrop className={backdrop} />
        <Base.Popup
          className={cn(
            'fixed inset-y-0 z-50 flex w-[min(22rem,88vw)] flex-col bg-bg outline-none transition-transform duration-200 ease-out',
            side === 'right'
              ? 'right-0 border-l data-starting-style:translate-x-full data-ending-style:translate-x-full'
              : 'left-0 border-r data-starting-style:-translate-x-full data-ending-style:-translate-x-full',
            className,
          )}
        >
          <Base.Title className="sr-only">{title}</Base.Title>
          {children}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  )
}

interface ConfirmRequest {
  title: string
  body?: ReactNode
  action: string
  danger?: boolean
  typed?: string
}

const pending = createStore<(ConfirmRequest & { answer: (ok: boolean) => void }) | null>(null)

export const confirm = (request: ConfirmRequest) =>
  new Promise<boolean>((answer) => {
    pending.get()?.answer(false)
    pending.set({ ...request, answer })
  })

export function ConfirmHost() {
  const request = useStore(pending)
  const [shown, setShown] = useState(request)
  const [typed, setTyped] = useState('')
  if (request && request !== shown) {
    setShown(request)
    setTyped('')
  }
  const finish = (ok: boolean) => {
    request?.answer(ok)
    pending.set(null)
  }
  const locked = Boolean(shown?.typed) && typed.trim().toLowerCase() !== shown?.typed?.toLowerCase()
  return (
    <AlertDialog.Root open={request !== null} onOpenChange={(open) => !open && finish(false)}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={cn(backdrop, 'z-60')} />
        <AlertDialog.Popup className={cn(surface, widths.sm, 'z-60')}>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              event.stopPropagation()
              if (!locked) finish(true)
            }}
          >
            <div className="px-5 pt-5 pb-5 sm:px-6">
              <AlertDialog.Title className="text-lg font-semibold tracking-tight">{shown?.title}</AlertDialog.Title>
              {shown?.body && (
                <AlertDialog.Description render={<div />} className="mt-2 text-sm text-pretty text-dim">
                  {shown.body}
                </AlertDialog.Description>
              )}
              {shown?.typed && (
                <label className="mt-4 flex flex-col gap-2 text-sm text-dim">
                  <span>
                    {rich('Gib zur Bestätigung {word} ein.', { word: <strong className="font-medium text-fg">{shown.typed}</strong> })}
                  </span>
                  <Input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
                </label>
              )}
            </div>
            <footer className="flex justify-end gap-2 border-t bg-bg/50 px-5 py-3 sm:rounded-b-xl sm:px-6">
              <AlertDialog.Close render={<Button />}>{t('Abbrechen')}</AlertDialog.Close>
              <Button type="submit" variant={shown?.danger ? 'danger' : 'primary'} disabled={locked}>
                {shown?.action}
              </Button>
            </footer>
          </form>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
