import { Button as Base } from '@base-ui/react/button'
import { Link, type LinkProps } from '@tanstack/react-router'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { Tip } from './tooltip.tsx'

const variants = {
  primary: 'bg-fg text-black hover:bg-white active:bg-dim',
  secondary: 'border border-line-strong bg-raised text-fg hover:bg-hover hover:border-[#4d4d4d] active:bg-active',
  ghost: 'text-dim hover:bg-hover hover:text-fg active:bg-active data-popup-open:bg-active data-popup-open:text-fg',
  danger: 'bg-red-solid text-white hover:bg-[#e5484d] active:bg-red-solid',
  quiet: 'text-red hover:bg-red-soft',
} as const

const sizes = {
  xs: 'h-6 gap-1 rounded-[5px] px-2 text-xs [&_svg]:size-3.5',
  sm: 'h-7 gap-1.5 px-2.5 text-xs [&_svg]:size-3.5',
  md: 'h-8 gap-2 px-3 text-sm [&_svg]:size-4',
  lg: 'h-10 gap-2 px-4 text-base [&_svg]:size-4',
} as const

export interface ButtonLook {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
  square?: boolean
}

export const buttonClass = ({ variant = 'secondary', size = 'md', square = false }: ButtonLook = {}) =>
  cn(
    'inline-flex shrink-0 select-none items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors duration-100',
    'disabled:pointer-events-none disabled:opacity-45 data-disabled:pointer-events-none data-disabled:opacity-45 [&_svg]:shrink-0',
    'touch:min-h-10',
    variants[variant],
    sizes[size],
    square && { xs: 'w-6 px-0', sm: 'w-7 px-0', md: 'w-8 px-0', lg: 'w-10 px-0' }[size],
    square && 'touch:min-w-10',
  )

export interface ButtonProps extends Omit<ComponentProps<typeof Base>, 'className'>, ButtonLook {
  className?: string
  icon?: ReactNode
  loading?: boolean
}

export function Button({ variant, size, square, icon, loading, className, children, disabled, type = 'button', ...props }: ButtonProps) {
  return (
    <Base
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(buttonClass({ variant, size, square }), className)}
      {...props}
    >
      {loading ? <Spinner /> : icon}
      {children}
    </Base>
  )
}

export interface IconButtonProps extends Omit<ButtonProps, 'square' | 'children' | 'icon'> {
  label: string
  keys?: string
  children: ReactNode
  side?: 'top' | 'bottom' | 'left' | 'right'
}

export function IconButton({ label, keys, side, children, variant = 'ghost', loading, ...props }: IconButtonProps) {
  return (
    <Tip label={label} keys={keys} side={side}>
      <Button square variant={variant} aria-label={label} loading={loading} {...props}>
        {loading ? null : children}
      </Button>
    </Tip>
  )
}

export function ButtonLink({
  variant,
  size,
  square,
  icon,
  className,
  children,
  ...props
}: Omit<LinkProps, 'children'> & ButtonLook & { className?: string; icon?: ReactNode; children?: ReactNode; 'aria-label'?: string }) {
  return (
    <Link className={cn(buttonClass({ variant, size, square }), className)} {...props}>
      {icon}
      {children}
    </Link>
  )
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn('size-4 animate-spin', className)} aria-hidden="true">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
