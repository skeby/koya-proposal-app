"use client"

import { Heading } from "@tiptap/extension-heading"
import { BulletList, ListItem } from "@tiptap/extension-list"
import { Slice, Node as DocNode } from "@tiptap/pm/model"
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import { BoldIcon, HeadingIcon, ListIcon, Redo2Icon, Undo2Icon } from "lucide-react"
import { useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { fromEditor, tidy, toEditor, type Node } from "@/lib/proposal/rich"
import { cn } from "@/lib/utils"

/**
 * Only what the page and the PDF can draw: subheadings, lists and bold. Anything else in pasted text loses its look and
 * keeps its words. A numbered list becomes a list with dots, as it does in the proposal.
 */
const EXTENSIONS = [
  StarterKit.configure({
    heading: false, bulletList: false, listItem: false, orderedList: false, italic: false, underline: false, strike: false,
    code: false, codeBlock: false, blockquote: false, horizontalRule: false, hardBreak: false, link: false,
  }),
  Heading.extend({ marks: "", parseHTML: () => [1, 2, 3, 4, 5, 6].map((n) => ({ tag: `h${n}`, attrs: { level: 3 } })) }).configure({ levels: [3] }),
  // No lists inside lists: the proposal has one level.
  ListItem.extend({ content: "paragraph" }),
  BulletList.extend({ parseHTML: () => [{ tag: "ul" }, { tag: "ol" }] }),
]

type Props = { id: string; label: string; value: string; disabled: boolean; onChange: (text: string) => void }

export function SectionText({ id, label, value, disabled, onChange }: Props) {
  // The editor keeps the first functions it was given, so it finds the newest ones here.
  const now = useRef({ value, onChange })
  const written = useRef(value)
  useEffect(() => { now.current = { value, onChange } })
  const editor = useEditor({
    extensions: EXTENSIONS,
    content: toEditor(value),
    editable: !disabled,
    immediatelyRender: false,
    textDirection: "auto",
    editorProps: {
      attributes: { id, role: "textbox", "aria-multiline": "true", "aria-label": label },
      // Plain text may carry our marks, for example from another proposal's history.
      clipboardTextParser: (text, _around, _plain, view) => Slice.maxOpen(DocNode.fromJSON(view.state.schema, toEditor(text.replace(/\r?\n/g, "\n\n"))).content),
    },
    onUpdate: ({ editor }) => {
      written.current = fromEditor(editor.getJSON() as Node)
      now.current.onChange(written.current)
    },
  })
  // A new text from outside, such as a rewrite, a restored version or a discard, replaces what is shown. Its own does not.
  useEffect(() => {
    if (!editor || value === written.current) return
    written.current = value
    if (tidy(value) !== fromEditor(editor.getJSON() as Node)) editor.commands.setContent(toEditor(value), { emitUpdate: false })
  }, [editor, value])
  useEffect(() => { editor?.setEditable(!disabled, false) }, [editor, disabled])

  return (
    <div className={cn("border-input dark:bg-input/30 focus-within:border-ring focus-within:ring-ring/50 overflow-hidden rounded-md border transition-[color,box-shadow] focus-within:ring-[3px]", disabled && "opacity-50")}>
      <Toolbar editor={editor} disabled={disabled} />
      <EditorContent editor={editor} className="section-text max-h-[50svh] min-h-32 overflow-auto text-base md:text-sm" />
    </div>
  )
}

function Toolbar({ editor, disabled }: { editor: Editor | null; disabled: boolean }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => e && {
      bold: e.isActive("bold"), heading: e.isActive("heading"), list: e.isActive("bulletList"),
      canBold: e.can().toggleBold(), undo: e.can().undo(), redo: e.can().redo(),
    },
  })
  const run = () => editor!.chain().focus()
  const tools = [
    { label: "Bold", Icon: BoldIcon, active: on?.bold, able: on?.canBold, act: () => run().toggleBold().run() },
    { label: "Subheading", Icon: HeadingIcon, active: on?.heading, able: true, act: () => run().toggleHeading({ level: 3 }).run() },
    { label: "List", Icon: ListIcon, active: on?.list, able: true, act: () => run().toggleBulletList().run() },
    { label: "Undo", Icon: Undo2Icon, able: on?.undo, act: () => run().undo().run() },
    { label: "Redo", Icon: Redo2Icon, able: on?.redo, act: () => run().redo().run() },
  ]
  return (
    <div role="toolbar" aria-label="Formatting" className="flex items-center gap-0.5 border-b px-1.5 py-1">
      {tools.map(({ label, Icon, active, able, act }) => (
        // Pressing a button must not take the cursor out of the text.
        <Button key={label} type="button" size="icon-sm" variant="ghost" title={label} aria-label={label} aria-pressed={active} disabled={disabled || !editor || !able}
          onMouseDown={(e) => e.preventDefault()} onClick={act} className={cn("aria-pressed:bg-accent aria-pressed:text-accent-foreground text-muted-foreground", label === "Undo" && "ml-auto")}><Icon /></Button>
      ))}
    </div>
  )
}
