"use client";

import React, { useState } from "react";
import { BubbleMenu } from "@tiptap/react/menus";
import type { Editor } from "@tiptap/react";
import {
  Bold,
  Italic,
  Strikethrough,
  Heading1,
  Heading2,
  Quote,
  List,
  ListOrdered,
  Link as LinkIcon,
} from "lucide-react";
import { ToolbarButton } from "./toolbars/ToolbarButton";
import { ToolbarDivider } from "./toolbars/ToolbarDivider";

interface BubbleToolbarProps {
  editor: Editor;
}

/**
 * BubbleToolbar — text selection formatting menu.
 * Uses TipTap v3 BubbleMenu (Floating UI, no tippyOptions).
 */
export const BubbleToolbar: React.FC<BubbleToolbarProps> = ({ editor }) => {
  const [link, setLink] = useState<string | null>(null);
  const [invalidLink, setInvalidLink] = useState(false);

  function closeLinkForm() {
    setLink(null);
    setInvalidLink(false);
    editor.commands.focus();
  }

  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: "top", offset: 8 }}
      className="z-50 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[var(--border-soft)] bg-[var(--card-bg)] p-1.5 shadow-[0_12px_30px_-12px_rgb(0_0_0/0.35)]"
    >
      {link !== null ? (
        <form
          className="w-[min(19rem,calc(100vw-2.5rem))] p-1"
          onSubmit={(event) => {
            event.preventDefault();
            const url = link.trim();
            const href = /^[\w-]+\.[\w.-]+(?:[/?#]|$)/.test(url) ? `https://${url}` : url;
            const command = editor.chain().focus().extendMarkRange("link");
            const applied = href ? command.setLink({ href }).run() : command.unsetLink().run();
            if (applied) closeLinkForm();
            else setInvalidLink(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeLinkForm();
            }
          }}
        >
          <label
            className="mb-1.5 block text-xs font-medium text-[var(--ink-color)]"
            htmlFor="journal-link-url"
          >
            Link URL
          </label>
          <div className="flex gap-1.5">
            <input
              id="journal-link-url"
              autoFocus
              aria-invalid={invalidLink}
              className="min-w-0 flex-1 rounded-md border border-[var(--border-soft)] bg-[var(--bg-color)] px-2 py-1.5 text-sm text-[var(--ink-color)] outline-[var(--accent-color)]"
              placeholder="https://example.com"
              value={link}
              onChange={(event) => {
                setLink(event.target.value);
                setInvalidLink(false);
              }}
            />
            <button
              type="submit"
              className="rounded-md bg-[var(--ink-color)] px-2.5 text-xs font-semibold text-[var(--bg-color)]"
            >
              Apply
            </button>
          </div>
          {invalidLink && (
            <p role="alert" className="mt-1 text-xs text-red-600">
              Enter a valid link.
            </p>
          )}
        </form>
      ) : (
        <div
          role="group"
          aria-label="Selection formatting"
          className="flex flex-wrap items-center gap-0.5"
        >
          <ToolbarButton
            title="Bold"
            onClick={() => editor.chain().focus().toggleBold().run()}
            isActive={editor.isActive("bold")}
          >
            <Bold size={16} />
          </ToolbarButton>
          <ToolbarButton
            title="Italic"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            isActive={editor.isActive("italic")}
          >
            <Italic size={16} />
          </ToolbarButton>
          <ToolbarButton
            title="Strikethrough"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            isActive={editor.isActive("strike")}
          >
            <Strikethrough size={16} />
          </ToolbarButton>
          <ToolbarButton
            title="Link"
            onClick={() => setLink(editor.getAttributes("link").href ?? "")}
            isActive={editor.isActive("link")}
          >
            <LinkIcon size={16} />
          </ToolbarButton>

          <ToolbarDivider />

          <ToolbarButton
            title="Heading 1"
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
            isActive={editor.isActive("heading", { level: 1 })}
          >
            <Heading1 size={16} />
          </ToolbarButton>
          <ToolbarButton
            title="Heading 2"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            isActive={editor.isActive("heading", { level: 2 })}
          >
            <Heading2 size={16} />
          </ToolbarButton>
          <ToolbarButton
            title="Quote"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            isActive={editor.isActive("blockquote")}
          >
            <Quote size={16} />
          </ToolbarButton>

          <ToolbarDivider />

          <ToolbarButton
            title="Bullet list"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            isActive={editor.isActive("bulletList")}
          >
            <List size={16} />
          </ToolbarButton>
          <ToolbarButton
            title="Numbered list"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            isActive={editor.isActive("orderedList")}
          >
            <ListOrdered size={16} />
          </ToolbarButton>
        </div>
      )}
    </BubbleMenu>
  );
};
