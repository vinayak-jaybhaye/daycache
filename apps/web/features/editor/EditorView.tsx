"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { Trash2, MoreVertical, Cloud, Loader2 } from "lucide-react";
import { useJournalStore } from "@/store/useJournalStore";
import { useUserStore } from "@/store/useUserStore";
import { EditorContent } from "@tiptap/react";
import { entriesApi, type MediaResponse } from "@/lib/api/entries";
import { EditorProperties } from "./components/EditorProperties";
import type { MediaResolver, MediaMetadata } from "./types";
import { BubbleToolbar } from "./components/BubbleToolbar";
import { FloatingToolbar } from "./components/toolbars/FloatingToolbar";
import { useMediaUpload } from "./hooks/useMediaUpload";
import { useAutoSave } from "./hooks/useAutoSave";
import { useEditorCore } from "./hooks/useEditorCore";
import { useEditorShortcuts } from "./hooks/useEditorShortcuts";

import { useOnClickOutside } from "@/hooks/useOnClickOutside";

/**
 * Maps a backend MediaStatusResponse to our internal MediaMetadata.
 */
function toMediaMetadata(m: MediaResponse): MediaMetadata {
  let status: MediaMetadata["status"] = "completed";
  if (m.processing_status === "pending") status = "pending";
  else if (m.processing_status === "processing") status = "processing";
  else if (m.processing_status === "failed") status = "failed";
  else if (m.upload_status === "pending") status = "pending";

  return {
    readUrl: m.read_url ?? null,
    thumbnailUrl: m.thumbnail_url ?? null,
    blurhash: m.blurhash ?? null,
    width: m.width ?? null,
    height: m.height ?? null,
    altText: m.alt_text ?? null,
    status,
  };
}

export const EditorView = () => {
  const { entries, activeEntryId, deleteEntry } = useJournalStore();
  const router = useRouter();
  const [trashError, setTrashError] = useState(false);
  const [isMovingToTrash, setIsMovingToTrash] = useState(false);
  const { settings } = useUserStore();

  const entry = activeEntryId && activeEntryId !== "new" ? entries[activeEntryId] : null;
  const entryDate = entry?.date ? new Date(entry.date + "T12:00:00Z") : new Date();

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useOnClickOutside(menuRef, () => {
    if (isMenuOpen) setIsMenuOpen(false);
  });

  // Font class from user settings
  const fontClass = useMemo(() => {
    const f = (settings as { editor_font?: string })?.editor_font;
    if (f === "Inter") return "font-sans";
    if (f === "Caveat") return "font-hand";
    return "font-serif";
  }, [settings]);

  // Media resolver — backed by entry.media[] cache
  const mediaCacheRef = useRef(new Map<string, MediaMetadata>());

  useEffect(() => {
    mediaCacheRef.current.clear();
  }, [activeEntryId]);

  useEffect(() => {
    for (const m of entry?.media ?? []) {
      mediaCacheRef.current.set(m.id, toMediaMetadata(m));
    }
  }, [entry?.media]);

  const resolver: MediaResolver = useMemo(
    () => ({
      resolve: (mediaId: string) => mediaCacheRef.current.get(mediaId) ?? null,

      refresh: async (mediaId: string) => {
        if (!activeEntryId || activeEntryId === "new") return null;
        try {
          const freshEntry = await entriesApi.get(activeEntryId);
          const m = freshEntry.media?.find((m: MediaResponse) => m.id === mediaId);
          if (!m) return null;
          const meta = toMediaMetadata(m);
          mediaCacheRef.current.set(mediaId, meta);
          return meta;
        } catch {
          return null;
        }
      },

      updateCache: (mediaId: string, meta: MediaMetadata) => {
        mediaCacheRef.current.set(mediaId, meta);
      },
    }),
    [activeEntryId],
  );

  // Ref for media upload hook
  const mediaUploadRef = useRef<ReturnType<typeof useMediaUpload> | null>(null);

  const editor = useEditorCore({
    fontClass,
    placeholder: "Start writing... Type '/' for commands",
    mediaResolver: resolver,
    onImageUpload: () => mediaUploadRef.current?.triggerFilePicker(),
    handlePaste: (view: unknown, event: ClipboardEvent) =>
      mediaUploadRef.current?.handlePaste(view, event) ?? false,
    handleDrop: (view: unknown, event: DragEvent, slice: unknown, moved: boolean) =>
      mediaUploadRef.current?.handleDrop(view, event, slice, moved) ?? false,
  });

  // Register keyboard shortcuts
  useEditorShortcuts(editor, {
    enableMarkdownShortcuts: false,
    enableCommandShortcuts: true,
    onImageUploadShortcut: () => mediaUploadRef.current?.triggerFilePicker(),
  });

  // Create media upload hook
  const mediaUpload = useMediaUpload(editor);
  useEffect(() => {
    mediaUploadRef.current = mediaUpload;
  }, [mediaUpload]);

  const { title, changeTitle, status, flush, retry, recovery, resolveRecovery, ready } =
    useAutoSave(editor, activeEntryId);

  useEffect(() => {
    editor?.setEditable(ready && !recovery, false);
  }, [editor, ready, recovery]);

  // Listen for retry events from MediaImageView
  useEffect(() => {
    const handleRetryEvent = (e: Event) => {
      const uploadId = (e as CustomEvent).detail?.uploadId;
      if (uploadId) {
        mediaUpload.retryUpload(uploadId);
      }
    };
    window.addEventListener("media-retry-upload", handleRetryEvent);
    return () => window.removeEventListener("media-retry-upload", handleRetryEvent);
  }, [mediaUpload]);

  const moveToTrash = useCallback(async () => {
    if (!entry || isMovingToTrash || !confirm("Move this entry to Trash?")) return;
    setTrashError(false);
    setIsMovingToTrash(true);
    try {
      if (!(await flush())) {
        setTrashError(true);
        setIsMovingToTrash(false);
        return;
      }
      await deleteEntry(entry.id);
      router.replace("/trash");
    } catch {
      setTrashError(true);
      setIsMovingToTrash(false);
    }
  }, [entry, isMovingToTrash, deleteEntry, flush, router]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
      className="hide-scrollbar absolute inset-0 z-50 min-h-screen w-full overflow-y-auto bg-[var(--bg-color)] px-4 pt-20 pb-24 sm:px-6 sm:pt-24 sm:pb-32 md:px-12"
    >
      {/* Header */}
      <div className="pointer-events-none fixed top-4 right-4 left-4 z-50 flex items-center justify-between sm:top-8 sm:right-8 sm:left-8"></div>

      {/* Content */}
      <div className="mx-auto w-full max-w-3xl">
        {trashError && (
          <p role="alert" className="mb-4 text-sm text-red-600">
            Could not move the entry to Trash. Save your changes and try again.
          </p>
        )}
        <div className="mb-8 flex flex-wrap items-center gap-2 font-sans text-xs tracking-widest text-[var(--text-muted)] uppercase sm:mb-12 sm:gap-4">
          <span className="flex items-center gap-2">
            {new Intl.DateTimeFormat("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric",
            }).format(entryDate)}
          </span>
          <div className="flex flex-1 items-center justify-end gap-1">
            {ready && !recovery && (
              <div
                className="flex h-8 items-center gap-2 text-[var(--text-muted)]"
                aria-live="polite"
              >
                {status === "saving" && <Loader2 size={16} className="animate-spin" />}
                {status === "saved" && <Cloud size={16} aria-hidden="true" />}
                <span>
                  {
                    {
                      saved: "Saved",
                      unsaved: "Unsaved",
                      saving: "Saving…",
                      failed: "Save failed",
                      conflict: "Changed elsewhere",
                    }[status]
                  }
                </span>
                {(status === "failed" || status === "conflict") && (
                  <button
                    type="button"
                    className="px-2 py-1 text-[var(--ink-color)] underline"
                    onClick={() => void retry()}
                  >
                    {status === "conflict" ? "Review save" : "Retry"}
                  </button>
                )}
              </div>
            )}

            {entry && (
              <div className="relative" ref={menuRef}>
                <button
                  aria-label="Entry actions"
                  aria-expanded={isMenuOpen}
                  onClick={() => setIsMenuOpen(!isMenuOpen)}
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-color)] transition-colors hover:bg-[var(--border-soft)] ${isMenuOpen ? "bg-[var(--border-soft)]" : ""}`}
                >
                  <MoreVertical size={16} />
                </button>

                {isMenuOpen && (
                  <div className="absolute top-full right-0 z-50 mt-2 w-64 rounded-xl border border-[var(--border-soft)] bg-[var(--card-bg)] p-2 shadow-xl backdrop-blur-md">
                    <div className="mb-2 border-b border-[var(--border-soft)] px-3 pt-2 pb-2">
                      <p className="font-sans text-[10px] tracking-widest text-[var(--text-muted)] uppercase">
                        Entry Details
                      </p>
                      <div className="mt-2 space-y-1 font-serif text-sm text-[var(--ink-color)] lowercase normal-case">
                        <p className="flex justify-between">
                          <span className="text-[var(--text-muted)]">Words:</span>
                          <span>{entry.word_count || 0}</span>
                        </p>
                        <p className="flex justify-between">
                          <span className="text-[var(--text-muted)]">Created:</span>
                          <span>
                            {new Intl.DateTimeFormat("en-US", {
                              dateStyle: "short",
                              timeStyle: "short",
                            }).format(new Date(entry.created_at))}
                          </span>
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setIsMenuOpen(false);
                        void moveToTrash();
                      }}
                      disabled={isMovingToTrash}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left font-serif text-sm text-red-500 normal-case transition-colors hover:bg-red-500/10 dark:text-red-400"
                    >
                      <Trash2 size={16} /> Move to Trash
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Title Input */}
        <input
          type="text"
          value={title}
          onChange={(e) => changeTitle(e.target.value)}
          disabled={!ready || Boolean(recovery)}
          placeholder="Entry title"
          className={`mb-4 w-full border-none bg-transparent font-serif text-3xl text-[var(--ink-color)] outline-none placeholder:text-[var(--text-muted)] placeholder:opacity-50 sm:mb-6 sm:text-4xl md:text-5xl`}
        />

        {recovery && (
          <div className="mb-6 rounded-lg border border-[var(--border-soft)] bg-[var(--card-bg)] p-4 text-sm">
            <p>
              {recovery.conflicted
                ? "This entry changed since the draft was saved. Review the current entry before replacing it."
                : "You have a draft with edits that weren’t saved."}
            </p>
            <div className="mt-2 flex gap-4">
              <button type="button" className="underline" onClick={() => resolveRecovery(true)}>
                Recover draft
              </button>
              <button type="button" className="underline" onClick={() => resolveRecovery(false)}>
                Discard draft
              </button>
            </div>
          </div>
        )}

        {/* Notion-style Properties */}
        {entry && activeEntryId && activeEntryId !== "new" && (
          <EditorProperties entryId={activeEntryId} />
        )}

        {/* Editor Context Provider */}
        <EditorContent editor={editor} />

        {editor && ready && !recovery && <BubbleToolbar editor={editor} />}
      </div>

      {editor && ready && !recovery && (
        <FloatingToolbar editor={editor} onImageUpload={mediaUpload.triggerFilePicker} />
      )}
    </motion.div>
  );
};
