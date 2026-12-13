"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, Check, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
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
import { saveBeforeLeaving } from "./utils/editorNavigation";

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
    placeholder: "Start writing…",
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
    <main className="journal-workspace min-h-screen">
      <header className="journal-topbar">
        <Link
          href="/"
          className="journal-back"
          onNavigate={(event) => {
            event.preventDefault();
            void saveBeforeLeaving().then((canLeave) => {
              if (canLeave) router.push("/");
            });
          }}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Journal
        </Link>
        <div className="flex min-w-0 items-center gap-3">
          {ready && !recovery && (
            <div className="journal-save-status" data-status={status} aria-live="polite">
              {status === "saving" && <Loader2 size={14} className="animate-spin" />}
              {status === "saved" && <Check size={14} aria-hidden="true" />}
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
                <button type="button" className="journal-text-action" onClick={() => void retry()}>
                  {status === "conflict" ? "Review save" : "Retry"}
                </button>
              )}
            </div>
          )}
          {entry && (
            <div
              className="relative"
              ref={menuRef}
              onKeyDown={(event) => {
                if (event.key === "Escape") setIsMenuOpen(false);
              }}
            >
              <button
                type="button"
                aria-label="Entry actions"
                aria-expanded={isMenuOpen}
                onClick={() => setIsMenuOpen((open) => !open)}
                className="journal-menu-trigger"
              >
                <MoreHorizontal size={20} />
              </button>
              {isMenuOpen && (
                <div className="journal-entry-menu">
                  <div className="journal-entry-menu-meta">
                    <span>Words</span>
                    <span>{entry.word_count ?? 0}</span>
                    <span>Created</span>
                    <span>
                      {new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(
                        new Date(entry.created_at),
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMenuOpen(false);
                      void moveToTrash();
                    }}
                    disabled={isMovingToTrash}
                    className="journal-trash-action"
                  >
                    <Trash2 size={15} aria-hidden="true" /> Move to Trash
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      <article className="journal-sheet" aria-label="Journal editor">
        {trashError && (
          <p role="alert" className="journal-notice mb-6 text-red-700 dark:text-red-400">
            Could not move the entry to Trash. Save your changes and try again.
          </p>
        )}

        <div className="journal-date">
          <CalendarDays size={15} strokeWidth={1.7} aria-hidden="true" />
          <time dateTime={entry?.date}>
            {new Intl.DateTimeFormat("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
              timeZone: entry?.date ? "UTC" : undefined,
            }).format(entryDate)}
          </time>
        </div>

        <textarea
          aria-label="Entry title"
          placeholder="Entry title"
          rows={1}
          value={title}
          onChange={(event) => changeTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              editor?.commands.focus("start");
            }
          }}
          disabled={!ready || Boolean(recovery)}
          className="journal-title"
        />

        {recovery && (
          <div className="journal-notice mb-6" role="status">
            <p>
              {recovery.conflicted
                ? "This entry changed since the draft was saved. Review the current entry before replacing it."
                : "You have a draft with edits that weren’t saved."}
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button
                type="button"
                className="journal-text-action"
                onClick={() => resolveRecovery(true)}
              >
                Recover draft
              </button>
              <button
                type="button"
                className="journal-text-action"
                onClick={() => resolveRecovery(false)}
              >
                Discard draft
              </button>
            </div>
          </div>
        )}

        {entry && <EditorProperties entryId={entry.id} />}

        {editor && ready && !recovery && (
          <FloatingToolbar editor={editor} onImageUpload={mediaUpload.triggerFilePicker} inline />
        )}
        <EditorContent editor={editor} className="journal-content" />
        {editor && ready && !recovery && <BubbleToolbar editor={editor} />}
      </article>
    </main>
  );
};
