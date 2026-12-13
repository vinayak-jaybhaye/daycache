"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { isAxiosError } from "axios";
import equal from "fast-deep-equal";
import { entriesApi, type JournalEntryResponse } from "@/lib/api/entries";
import { useJournalStore } from "@/store/useJournalStore";
import { useUserStore } from "@/store/useUserStore";
import {
  EMPTY_DOCUMENT,
  extractMediaIds,
  normalizeEditorContent,
  prepareContentForSave,
} from "../utils/content";
import { draftKey, findDraft, writeDraft, type DocumentSnapshot } from "../utils/drafts";
import { registerEditorSave } from "../utils/editorNavigation";

type SaveStatus = "saved" | "unsaved" | "saving" | "failed" | "conflict";
type Recovery = NonNullable<ReturnType<typeof findDraft>> & { conflicted: boolean };

interface EditingSession {
  editor: Editor;
  userId: string;
  id: string;
  token: string;
  current: DocumentSnapshot;
  saved: DocumentSnapshot;
  server: JournalEntryResponse | null;
  recovery: Recovery | null;
  timer?: ReturnType<typeof setTimeout>;
  saving?: Promise<boolean>;
  hasLocalCopy: boolean;
  conflicted: boolean;
}

function persist(session: EditingSession) {
  const key = draftKey(session.userId, session.id, session.token);
  const base = session.server && { title: session.server.title, content: session.server.content };
  session.hasLocalCopy = writeDraft(
    key,
    equal(session.current, session.saved)
      ? null
      : { value: session.current, base, updatedAt: Date.now() },
  );
}

function promoteNewEntry(session: EditingSession, entry: JournalEntryResponse) {
  if (session.id !== "new") return;
  const oldKey = draftKey(session.userId, session.id, session.token);
  session.id = entry.id;
  session.server = entry;
  session.saved = {
    title: entry.title ?? "",
    content: entry.content.type === "doc" ? prepareContentForSave(entry.content) : EMPTY_DOCUMENT,
  };
  persist(session);
  if (session.hasLocalCopy) writeDraft(oldKey, null);
  if (location.pathname === "/journal/new") {
    window.history.replaceState(null, "", `/journal/${entry.id}`);
  }
}

export function useAutoSave(editor: Editor | null, activeEntryId: string | null) {
  const userId = useUserStore((state) => state.profile?.id);
  const entry = useJournalStore((state) =>
    activeEntryId ? state.entries[activeEntryId] : undefined,
  );
  const live = useRef<EditingSession | null>(null);
  const [title, setTitle] = useState("");
  const [readyId, setReadyId] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [recovery, setRecovery] = useState<Recovery | null>(null);

  const flush = useCallback(async (): Promise<boolean> => {
    const session = live.current;
    if (!session) return true;
    clearTimeout(session.timer);
    if (session.recovery || session.conflicted) return false;
    if (session.saving) return session.saving;
    if (equal(session.current, session.saved)) return true;

    const updateStatus = (value: SaveStatus) => {
      if (live.current === session) setStatus(value);
    };
    updateStatus("saving");
    session.saving = (async () => {
      try {
        while (live.current === session && !equal(session.current, session.saved)) {
          const snapshot = session.current;
          const store = useJournalStore.getState();
          if (session.id === "new") {
            const id = await store.ensureEntry(snapshot);
            const created = useJournalStore.getState().entries[id];
            if (!created) throw new Error("The created entry could not be loaded.");
            promoteNewEntry(session, created);
            continue;
          }
          const updated = await store.updateEntry(
            session.id,
            { ...snapshot, media_ids: extractMediaIds(snapshot.content) },
            session.server ?? undefined,
          );
          session.server = updated;
          session.saved = snapshot;
          persist(session);
        }
        updateStatus("saved");
        return true;
      } catch (error) {
        session.conflicted = isAxiosError(error) && error.response?.status === 409;
        persist(session);
        updateStatus(session.conflicted ? "conflict" : "failed");
        return false;
      } finally {
        session.saving = undefined;
      }
    })();
    return session.saving;
  }, []);

  const capture = useCallback(
    (session: EditingSession, snapshot: DocumentSnapshot) => {
      session.current = snapshot;
      if (session.recovery) return;
      persist(session);
      clearTimeout(session.timer);
      if (session.conflicted) return;
      const needsSave = !equal(session.current, session.saved);
      if (!session.saving) setStatus(needsSave ? "unsaved" : "saved");
      if (needsSave) session.timer = setTimeout(() => void flush(), 1000);
    },
    [flush],
  );

  useEffect(() => {
    if (!editor || !userId || !activeEntryId || (activeEntryId !== "new" && !entry)) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || editor.isDestroyed) return;
      const previous = live.current;
      if (previous?.editor === editor && previous.userId === userId) {
        if (previous.id === activeEntryId) {
          setReadyId(activeEntryId);
          return;
        }
        if (previous.id === "new" && entry && location.pathname === "/journal/new") {
          promoteNewEntry(previous, entry);
          setReadyId(entry.id);
          return;
        }
      }

      clearTimeout(previous?.timer);
      editor.commands.setContent(normalizeEditorContent(entry?.content, entry?.content_text), {
        emitUpdate: false,
      });
      const saved = { title: entry?.title ?? "", content: prepareContentForSave(editor.getJSON()) };
      const candidate = findDraft(userId, activeEntryId);
      const restore =
        candidate && !equal(candidate.draft.value, saved)
          ? {
              ...candidate,
              conflicted: !equal(
                candidate.draft.base,
                entry ? { title: entry.title, content: entry.content } : null,
              ),
            }
          : null;
      if (candidate && !restore) writeDraft(candidate.key, null);
      live.current = {
        editor,
        userId,
        id: activeEntryId,
        token: crypto.randomUUID(),
        current: saved,
        saved,
        server: entry ?? null,
        recovery: restore,
        hasLocalCopy: true,
        conflicted: false,
      };
      setTitle(saved.title);
      setRecovery(restore);
      setStatus("saved");
      setReadyId(activeEntryId);
    });
    return () => {
      cancelled = true;
    };
  }, [editor, userId, activeEntryId, entry]);

  useEffect(() => {
    if (!editor) return;
    const onUpdate = () => {
      const session = live.current;
      if (session?.editor === editor) {
        capture(session, { ...session.current, content: prepareContentForSave(editor.getJSON()) });
      }
    };
    editor.on("update", onUpdate);
    const unregister = registerEditorSave(flush);
    const warnIfDraftUnavailable = (event: BeforeUnloadEvent) => {
      const session = live.current;
      if (session && !session.hasLocalCopy && !equal(session.current, session.saved)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warnIfDraftUnavailable);
    return () => {
      unregister();
      editor.off("update", onUpdate);
      window.removeEventListener("beforeunload", warnIfDraftUnavailable);
      clearTimeout(live.current?.timer);
      live.current = null;
    };
  }, [editor, capture, flush]);

  const changeTitle = useCallback(
    (value: string) => {
      const session = live.current;
      if (!session) return;
      setTitle(value);
      capture(session, { ...session.current, title: value });
    },
    [capture],
  );

  const resolveRecovery = (restore: boolean) => {
    const session = live.current;
    if (!session?.recovery) return;
    const { draft, key, conflicted } = session.recovery;
    if (restore && conflicted && !confirm("Replace the current saved entry with this draft?"))
      return;
    session.recovery = null;
    setRecovery(null);
    if (restore) {
      session.editor.commands.setContent(draft.value.content, { emitUpdate: false });
      setTitle(draft.value.title);
      capture(session, draft.value);
    }
    if (!restore || session.hasLocalCopy) writeDraft(key, null);
  };

  const retry = async () => {
    const session = live.current;
    if (!session?.conflicted) return flush();
    try {
      const server = await entriesApi.get(session.id);
      if (live.current !== session || !confirm("Replace the current saved entry with your edits?"))
        return false;
      session.server = server;
      session.conflicted = false;
      persist(session);
      return flush();
    } catch {
      return false;
    }
  };

  return {
    title,
    changeTitle,
    status,
    flush,
    retry,
    recovery,
    resolveRecovery,
    ready: Boolean(readyId && readyId === activeEntryId),
  };
}
