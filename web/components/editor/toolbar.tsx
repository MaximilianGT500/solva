import { PLACEHOLDERS } from '#shared/placeholders.ts'
import { t } from '#shared/text.ts'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import {
  Bold,
  Braces,
  Code,
  Heading2,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Quote,
  SquareCode,
  Strikethrough,
  Underline,
} from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { Button, IconButton } from '../ui/button.tsx'
import { Input } from '../ui/field.tsx'
import { Menu } from '../ui/menu.tsx'
import { Popover } from '../ui/popover.tsx'

interface ToolProps {
  label: string
  keys?: string
  active?: boolean
  onClick: () => void
  children: ReactNode
}

const Tool = ({ label, keys, active, onClick, children }: ToolProps) => (
  <IconButton
    label={label}
    keys={keys}
    size="sm"
    aria-pressed={active}
    onMouseDown={(event) => event.preventDefault()}
    onClick={onClick}
    className={cn('[&_svg]:size-4', active && 'bg-active text-fg')}
  >
    {children}
  </IconButton>
)

const Gap = () => <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" />

function LinkTool({ editor, active }: { editor: Editor; active: boolean }) {
  const [open, setOpen] = useState(false)
  const [address, setAddress] = useState('')
  const change = (next: boolean) => {
    setOpen(next)
    if (next) setAddress((editor.getAttributes('link').href as string | undefined) ?? '')
  }
  const save = () => {
    const value = address.trim()
    const href = !value || /^(https?:|mailto:|tel:)/i.test(value) ? value : value.includes('@') ? `mailto:${value}` : `https://${value}`
    const chain = editor.chain().focus().extendMarkRange('link')
    if (!href) chain.unsetLink().run()
    else if (editor.state.selection.empty && !active)
      chain.insertContent({ type: 'text', text: value, marks: [{ type: 'link', attrs: { href } }] }).run()
    else chain.setLink({ href }).run()
    setOpen(false)
  }
  return (
    <Popover
      open={open}
      onOpenChange={change}
      side="top"
      className="w-80 p-2"
      trigger={
        <Button
          square
          variant="ghost"
          size="sm"
          aria-label={t('Link')}
          aria-pressed={active}
          className={cn('[&_svg]:size-4', active && 'bg-active text-fg')}
        >
          <LinkIcon />
        </Button>
      }
    >
      <form
        className="flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          event.stopPropagation()
          save()
        }}
      >
        <Input
          size="sm"
          autoFocus
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="https://example.com"
          aria-label={t('Adresse')}
        />
        <Button type="submit" variant="primary">
          {address.trim() || !active ? t('Setzen') : t('Entfernen')}
        </Button>
      </form>
    </Popover>
  )
}

interface ToolbarProps {
  editor: Editor
  compact: boolean
  placeholders: boolean
  onImages: (files: File[]) => void
}

export function Toolbar({ editor, compact, placeholders, onImages }: ToolbarProps) {
  const input = useRef<HTMLInputElement>(null)
  const on = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      underline: current.isActive('underline'),
      strike: current.isActive('strike'),
      heading: current.isActive('heading'),
      bullet: current.isActive('bulletList'),
      ordered: current.isActive('orderedList'),
      quote: current.isActive('blockquote'),
      code: current.isActive('code'),
      block: current.isActive('codeBlock'),
      link: current.isActive('link'),
    }),
  })
  const run = (work: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => () => void work(editor.chain().focus()).run()
  return (
    <div role="toolbar" aria-label={t('Formatierung')} className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto">
      <Tool label={t('Fett')} keys="mod+b" active={on.bold} onClick={run((chain) => chain.toggleBold())}>
        <Bold />
      </Tool>
      <Tool label={t('Kursiv')} keys="mod+i" active={on.italic} onClick={run((chain) => chain.toggleItalic())}>
        <Italic />
      </Tool>
      {!compact && (
        <>
          <Tool label={t('Unterstrichen')} keys="mod+u" active={on.underline} onClick={run((chain) => chain.toggleUnderline())}>
            <Underline />
          </Tool>
          <Tool label={t('Durchgestrichen')} keys="mod+shift+s" active={on.strike} onClick={run((chain) => chain.toggleStrike())}>
            <Strikethrough />
          </Tool>
        </>
      )}
      <LinkTool editor={editor} active={on.link} />
      <Gap />
      <Tool label={t('Liste')} keys="mod+shift+8" active={on.bullet} onClick={run((chain) => chain.toggleBulletList())}>
        <List />
      </Tool>
      <Tool label={t('Nummerierte Liste')} keys="mod+shift+7" active={on.ordered} onClick={run((chain) => chain.toggleOrderedList())}>
        <ListOrdered />
      </Tool>
      {!compact && (
        <>
          <Tool label={t('Zitat')} keys="mod+shift+b" active={on.quote} onClick={run((chain) => chain.toggleBlockquote())}>
            <Quote />
          </Tool>
          <Tool label={t('Überschrift')} keys="mod+alt+2" active={on.heading} onClick={run((chain) => chain.toggleHeading({ level: 2 }))}>
            <Heading2 />
          </Tool>
          <Gap />
          <Tool label={t('Code')} keys="mod+e" active={on.code} onClick={run((chain) => chain.toggleCode())}>
            <Code />
          </Tool>
          <Tool label={t('Codeblock')} keys="mod+alt+c" active={on.block} onClick={run((chain) => chain.toggleCodeBlock())}>
            <SquareCode />
          </Tool>
          <Tool label={t('Trennlinie')} onClick={run((chain) => chain.setHorizontalRule())}>
            <Minus />
          </Tool>
        </>
      )}
      <Tool label={t('Bild einfügen')} onClick={() => input.current?.click()}>
        <ImagePlus />
      </Tool>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple
        hidden
        onChange={(event) => {
          onImages([...(event.target.files ?? [])])
          event.target.value = ''
        }}
      />
      {placeholders && (
        <Menu
          side="top"
          trigger={
            <Button variant="ghost" size="sm" icon={<Braces />} className="ml-1">
              {t('Platzhalter')}
            </Button>
          }
          items={PLACEHOLDERS.map((entry) => ({
            label: entry.label,
            hint: entry.example,
            onSelect: () => editor.chain().focus().insertContent(`{{${entry.key}}}`).run(),
          }))}
        />
      )}
    </div>
  )
}
