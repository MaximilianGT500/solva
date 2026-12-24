import { t } from '#shared/text.ts'
import type { Macro } from '#shared/types.ts'
import type { Editor, Range } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { api, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { Avatar } from '../ui/misc.tsx'
import { createExtensions, tidyPaste, type SuggestState } from './extensions.ts'
import { Toolbar } from './toolbar.tsx'

export interface RichEditorHandle {
  focus(): void
  insertHtml(html: string): void
  setHtml(html: string): void
  isEmpty(): boolean
}

export interface RichEditorProps {
  value: string
  onChange: (html: string) => void
  label: string
  placeholder?: string
  autoFocus?: boolean
  minHeight?: number
  maxHeight?: number
  toolbar?: 'full' | 'compact' | 'none'
  placeholders?: boolean
  mentions?: { id: number; name: string }[]
  macros?: Macro[]
  onMacro?: (macro: Macro) => void
  onFiles?: (files: File[]) => void
  onSubmit?: (solve: boolean) => void
  tone?: 'default' | 'note'
  framed?: boolean
  footer?: ReactNode
  ref?: Ref<RichEditorHandle>
}

const toHtml = (editor: Editor) => {
  if (editor.isEmpty) return ''
  return editor
    .getHTML()
    .replace(/(<p><\/p>)+$/, '')
    .replace(/<p><\/p>/g, '<p><br></p>')
}

const isImage = (file: File) => /^image\/(png|jpeg|gif|webp)$/.test(file.type)

function SuggestMenu({ state, onHover }: { state: SuggestState; onHover: (index: number) => void }) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.children[state.index]?.scrollIntoView({ block: 'nearest' })
  }, [state.index])
  if (!state.rect || !state.items.length) return null
  const above = innerHeight - state.rect.bottom < 280
  const width = state.kind === 'macro' ? 360 : 240
  return createPortal(
    <div
      ref={list}
      role="listbox"
      aria-label={state.kind === 'macro' ? t('Textbausteine') : t('Personen')}
      className="popup fixed z-70 max-h-64 overflow-y-auto p-1"
      style={{
        width: Math.min(width, innerWidth - 16),
        left: Math.max(8, Math.min(state.rect.left, innerWidth - width - 8)),
        ...(above ? { bottom: innerHeight - state.rect.top + 6 } : { top: state.rect.bottom + 6 }),
      }}
    >
      {state.items.map((item, index) => (
        <div
          key={item.key}
          role="option"
          aria-selected={index === state.index}
          data-selected={index === state.index}
          className="row-item"
          onMouseMove={() => index !== state.index && onHover(index)}
          onMouseDown={(event) => {
            event.preventDefault()
            state.pick(item)
          }}
        >
          {state.kind === 'mention' && <Avatar name={item.label} size="xs" />}
          <span className="min-w-0 flex-1">
            <span className="block truncate">{item.label}</span>
            {item.preview && <span className="block truncate text-xs text-dim">{item.preview}</span>}
          </span>
        </div>
      ))}
    </div>,
    document.body,
  )
}

export function RichEditor({
  value,
  onChange,
  label,
  placeholder = '',
  autoFocus = false,
  minHeight = 120,
  maxHeight,
  toolbar = 'full',
  placeholders = false,
  mentions = [],
  macros = [],
  onMacro,
  onFiles,
  onSubmit,
  tone = 'default',
  framed = true,
  footer,
  ref,
}: RichEditorProps) {
  const [suggest, setSuggest] = useState<SuggestState | null>(null)
  const live = useRef({ onChange, mentions, macros, onMacro, onFiles, onSubmit, placeholder, suggest })
  live.current = { onChange, mentions, macros, onMacro, onFiles, onSubmit, placeholder, suggest }
  const last = useRef(value)
  const current = useRef<Editor | null>(null)

  const insertImages = async (target: Editor, files: File[]) => {
    if (!files.length) return
    try {
      const uploaded = await api.upload(files)
      for (const file of uploaded) {
        target
          .chain()
          .focus()
          .setImage({ src: `/api/attachments/${file.id}`, alt: file.name })
          .run()
      }
    } catch (error) {
      toast.error(errorText(error))
    }
  }

  const receive = (target: Editor, files: File[]) => {
    const images = files.filter(isImage)
    const others = files.filter((file) => !isImage(file))
    if (others.length && live.current.onFiles) live.current.onFiles(others)
    void insertImages(target, images)
    return images.length > 0 || others.length > 0
  }

  const [extensions] = useState(() =>
    createExtensions(
      {
        macros: () => live.current.macros,
        mentions: () => live.current.mentions,
        onMacro: (macro: Macro, target: Editor, range: Range) => {
          target.chain().focus().deleteRange(range).run()
          if (live.current.onMacro) live.current.onMacro(macro)
          else target.chain().focus().insertContent(macro.html).run()
        },
        onSubmit: (solve) => {
          if (!live.current.onSubmit) return false
          live.current.onSubmit(solve)
          return true
        },
        suggest: () => live.current.suggest,
        setSuggest: (state) => {
          live.current.suggest = state
          setSuggest(state)
        },
      },
      () => live.current.placeholder,
    ),
  )

  const editor = useEditor({
    extensions,
    content: value,
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
        class: 'prose-mail min-h-[inherit] px-3.5 py-3 outline-none',
      },
      transformPastedHTML: tidyPaste,
      handlePaste: (_view, event) => {
        const files = [...(event.clipboardData?.files ?? [])]
        if (!files.length || !current.current || event.clipboardData?.getData('text/html')) return false
        return receive(current.current, files)
      },
      handleDrop: (_view, event) => {
        const files = [...(event.dataTransfer?.files ?? [])]
        if (!files.length || !current.current) return false
        event.preventDefault()
        event.stopPropagation()
        return receive(current.current, files)
      },
    },
    onUpdate: ({ editor: target }) => {
      const html = toHtml(target)
      last.current = html
      live.current.onChange(html)
    },
  })
  current.current = editor

  useEffect(() => {
    if (!editor || value === last.current) return
    last.current = value
    editor.commands.setContent(value, { emitUpdate: false })
  }, [editor, value])

  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        if (!editor || editor.isDestroyed) return
        editor.view.focus()
        editor.commands.focus('end')
      },
      insertHtml: (html) => void editor?.chain().focus().insertContent(html).run(),
      setHtml: (html) => {
        editor?.commands.setContent(html, { emitUpdate: true })
      },
      isEmpty: () => editor?.isEmpty ?? true,
    }),
    [editor],
  )

  const bar = toolbar !== 'none' && editor && (
    <Toolbar
      editor={editor}
      compact={toolbar === 'compact'}
      placeholders={placeholders}
      onImages={(files) => void insertImages(editor, files)}
    />
  )

  return (
    <div
      className={cn('flex min-w-0 flex-col', framed && 'field overflow-hidden rounded-lg', framed && tone === 'note' && 'border-amber/40')}
    >
      {framed && bar && <div className="flex items-center border-b bg-raised px-1.5 py-1">{bar}</div>}
      <div
        className="scroll-area min-h-0 flex-1 cursor-text"
        style={{ minHeight, maxHeight }}
        onClick={(event) => event.target === event.currentTarget && editor?.commands.focus('end')}
      >
        <EditorContent
          editor={editor}
          className="min-h-[inherit] [&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-editor-empty:first-child]:before:float-left [&_.is-editor-empty:first-child]:before:h-0 [&_.is-editor-empty:first-child]:before:text-faint [&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]"
        />
      </div>
      {!framed && (bar || footer) ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 py-2">
          <div className="min-w-0 flex-1">{bar}</div>
          {footer}
        </div>
      ) : (
        footer && <div className="border-t px-2 py-2">{footer}</div>
      )}
      {suggest && <SuggestMenu state={suggest} onHover={(index) => setSuggest((current) => (current ? { ...current, index } : current))} />}
    </div>
  )
}
