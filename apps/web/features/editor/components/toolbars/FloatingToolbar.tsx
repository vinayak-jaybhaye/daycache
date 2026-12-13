/**
 * FloatingToolbar — Floating toolbar with undo/redo and media upload.
 * Positioned in the bottom-right corner of the editor.
 */

import React, { useState, useRef } from "react";
import {
  Undo,
  Redo,
  Image as ImageIcon,
  HelpCircle,
  Bold,
  Italic,
  List,
  Heading2,
} from "lucide-react";
import { useEditorState, type Editor } from "@tiptap/react";
import { ToolbarButton } from "./ToolbarButton";
import { ToolbarDivider } from "./ToolbarDivider";
import { KeyboardHints } from "./KeyboardHints";
import { useOnClickOutside } from "@/hooks/useOnClickOutside";

interface FloatingToolbarProps {
  /** TipTap editor instance */
  editor: Editor;

  /** Callback to trigger image upload */
  onImageUpload: () => void;

  /** CSS classes for custom positioning */
  className?: string;
  inline?: boolean;
}

/**
 * Floating toolbar with essential editor actions.
 * Appears in a fixed position at the bottom-right of the viewport.
 */
export const FloatingToolbar: React.FC<FloatingToolbarProps> = ({
  editor,
  onImageUpload,
  className = "",
  inline = false,
}) => {
  const history = useEditorState({
    editor,
    selector: ({ editor }) => ({
      undo: editor.can().undo(),
      redo: editor.can().redo(),
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      bulletList: editor.isActive("bulletList"),
      heading: editor.isActive("heading", { level: 2 }),
    }),
  });
  const [showHints, setShowHints] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useOnClickOutside(containerRef, () => {
    if (showHints) setShowHints(false);
  });

  return (
    <div ref={containerRef} className={inline ? "journal-tools" : undefined}>
      {/* Floating toolbar */}
      <div
        role="group"
        aria-label="Writing tools"
        className={
          inline
            ? "journal-tool-row"
            : `fixed right-6 bottom-6 z-45 flex gap-1 rounded-lg border border-[var(--border-soft)] bg-[var(--card-bg)] p-1 shadow-lg backdrop-blur-sm ${className}`
        }
      >
        <ToolbarButton
          onClick={() => editor.chain().focus().undo().run()}
          isDisabled={!history.undo}
          title="Undo (Ctrl+Z)"
          size="md"
        >
          <Undo size={18} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().redo().run()}
          isDisabled={!history.redo}
          title="Redo (Ctrl+Shift+Z)"
          size="md"
        >
          <Redo size={18} />
        </ToolbarButton>

        <ToolbarDivider />

        {inline && (
          <>
            <ToolbarButton
              title="Bold text"
              isActive={history.bold}
              onClick={() => editor.chain().focus().toggleBold().run()}
            >
              <Bold size={16} />
            </ToolbarButton>
            <ToolbarButton
              title="Italic text"
              isActive={history.italic}
              onClick={() => editor.chain().focus().toggleItalic().run()}
            >
              <Italic size={16} />
            </ToolbarButton>
            <ToolbarButton
              title="Section heading"
              isActive={history.heading}
              onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            >
              <Heading2 size={17} />
            </ToolbarButton>
            <ToolbarButton
              title="Bulleted list"
              isActive={history.bulletList}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
            >
              <List size={17} />
            </ToolbarButton>
            <ToolbarDivider />
          </>
        )}
        <ToolbarButton onClick={onImageUpload} title="Upload image (Ctrl+Shift+I)" size="md">
          <ImageIcon size={17} />
          {inline && <span className="hidden sm:inline">Image</span>}
        </ToolbarButton>

        {!inline && <ToolbarDivider />}
        {inline && (
          <span className="journal-slash-hint">
            <kbd>/</kbd> for blocks
          </span>
        )}

        <ToolbarButton
          onClick={() => setShowHints(!showHints)}
          isActive={showHints}
          title="Keyboard shortcuts"
          size="md"
        >
          <HelpCircle size={18} />
        </ToolbarButton>
      </div>

      {/* Keyboard hints popover */}
      <div className={inline ? "journal-keyboard-popover" : "fixed right-6 bottom-20 z-50"}>
        <KeyboardHints isOpen={showHints} onClose={() => setShowHints(false)} mode="popover" />
      </div>
    </div>
  );
};
