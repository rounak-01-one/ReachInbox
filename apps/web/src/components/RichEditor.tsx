import { useState, type ReactNode } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { Bold, Eraser, Italic, Link2, List, ListOrdered, Quote, Redo2, Strikethrough, Underline, Undo2 } from 'lucide-react';

function Tool({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      // mouseDown would blur the editor and lose the selection.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`grid size-8 place-items-center rounded-md transition-colors disabled:opacity-40 ${active ? 'bg-mint text-pine' : 'hover:bg-mint'}`}
    >
      {children}
    </button>
  );
}

const Divider = () => <span aria-hidden className="mx-1 h-5 w-px bg-line" />;

function Toolbar({ editor }: { editor: Editor }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [url, setUrl] = useState('');
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive('heading', { level: 1 }) ? '1' : e.isActive('heading', { level: 2 }) ? '2' : e.isActive('heading', { level: 3 }) ? '3' : 'p',
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      link: e.isActive('link'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();

  function applyLink() {
    const href = url.trim();
    if (!href) run().extendMarkRange('link').unsetLink().run();
    else run().extendMarkRange('link').setLink({ href: /^(https?:|mailto:)/i.test(href) ? href : `https://${href}` }).run();
    setLinkOpen(false);
  }

  return (
    <div className="border-b border-line">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 px-2 py-1.5">
        <Tool label="Undo" disabled={!s.canUndo} onClick={() => run().undo().run()}><Undo2 className="size-4" aria-hidden /></Tool>
        <Tool label="Redo" disabled={!s.canRedo} onClick={() => run().redo().run()}><Redo2 className="size-4" aria-hidden /></Tool>
        <Divider />
        <select
          aria-label="Text style"
          value={s.block}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'p') run().setParagraph().run();
            else run().toggleHeading({ level: Number(v) as 1 | 2 | 3 }).run();
          }}
          className="h-8 rounded-md bg-transparent px-2 text-[13px] hover:bg-mint"
        >
          <option value="p">Paragraph</option>
          <option value="1">Heading 1</option>
          <option value="2">Heading 2</option>
          <option value="3">Heading 3</option>
        </select>
        <Divider />
        <Tool label="Bold" active={s.bold} onClick={() => run().toggleBold().run()}><Bold className="size-4" aria-hidden /></Tool>
        <Tool label="Italic" active={s.italic} onClick={() => run().toggleItalic().run()}><Italic className="size-4" aria-hidden /></Tool>
        <Tool label="Underline" active={s.underline} onClick={() => run().toggleUnderline().run()}><Underline className="size-4" aria-hidden /></Tool>
        <Tool label="Strikethrough" active={s.strike} onClick={() => run().toggleStrike().run()}><Strikethrough className="size-4" aria-hidden /></Tool>
        <Divider />
        <Tool label="Bulleted list" active={s.bullet} onClick={() => run().toggleBulletList().run()}><List className="size-4" aria-hidden /></Tool>
        <Tool label="Numbered list" active={s.ordered} onClick={() => run().toggleOrderedList().run()}><ListOrdered className="size-4" aria-hidden /></Tool>
        <Tool label="Quote" active={s.quote} onClick={() => run().toggleBlockquote().run()}><Quote className="size-4" aria-hidden /></Tool>
        <Tool
          label="Link"
          active={s.link}
          onClick={() => {
            setUrl((editor.getAttributes('link').href as string | undefined) ?? '');
            setLinkOpen((o) => !o);
          }}
        >
          <Link2 className="size-4" aria-hidden />
        </Tool>
        <Divider />
        <Tool label="Clear formatting" onClick={() => run().clearNodes().unsetAllMarks().run()}><Eraser className="size-4" aria-hidden /></Tool>
      </div>
      {linkOpen && (
        <form
          className="flex items-center gap-2 border-t border-line px-3 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
        >
          <label htmlFor="link-url" className="sr-only">Link address</label>
          <input
            id="link-url"
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com"
            className="h-9 flex-1 rounded-input border border-line px-3 text-[14px]"
          />
          <button type="submit" className="h-9 rounded-full bg-pine px-4 text-[13px] font-medium text-surface hover:bg-pine-deep">
            {url.trim() ? 'Apply' : 'Remove link'}
          </button>
        </form>
      )}
    </div>
  );
}

/** TipTap with exactly the formats the server keeps (anything else is stripped by its sanitiser). */
export function RichEditor({ onChange, invalid, labelledBy }: { onChange: (html: string) => void; invalid?: boolean; labelledBy: string }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true } }),
      Placeholder.configure({ placeholder: 'Write your message' }),
    ],
    editorProps: {
      attributes: { class: 'prose-mail min-h-56 px-4 py-3 outline-none', role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': labelledBy },
    },
    // An empty document is `<p></p>`; report it as empty so the form can say so.
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? '' : e.getHTML()),
  });

  return (
    <div className={`overflow-hidden rounded-input border bg-surface transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-pine ${invalid ? 'border-brick' : 'border-line'}`}>
      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}
