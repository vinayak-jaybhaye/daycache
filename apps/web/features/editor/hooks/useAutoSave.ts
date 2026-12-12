"use client";

import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { useJournalStore } from "@/store/useJournalStore";

import { prepareContentForSave, extractMediaIds } from "../utils/content";

/**
 * useAutoSave — debounced auto-save for the editor.
 *
 * Handles both new entry creation and existing entry updates.
 * Compares title + content JSON against last-saved values to avoid no-op saves.
 * Sends media_ids extracted from the document for backend reconciliation.
 * The document JSON is always clean — no upload state leaks into saved content.
 */
export function useAutoSave(editor: Editor | null, title: string, activeEntryId: string | null) {
  const [isSaving, setIsSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const lastSavedRef = useRef<{ title: string; content: string }>({
    title: "",
    content: "",
  });

  const isSavingRef = useRef(false);
  const pendingSaveRef = useRef(false);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;

    let cancelled = false;
    const triggerSave = async () => {
      if (cancelled || useJournalStore.getState().activeEntryId !== activeEntryId) return;
      const contentJSON = prepareContentForSave(editor.getJSON());
      const contentText = editor.getText();
      const contentStr = JSON.stringify(contentJSON);

      // Don't auto-save completely empty new entries
      if (!title && !contentText && activeEntryId === "new") return;

      // Check if anything actually changed
      if (title === lastSavedRef.current.title && contentStr === lastSavedRef.current.content) {
        return;
      }

      if (isSavingRef.current) {
        pendingSaveRef.current = true;
        return;
      }

      setIsSaving(true);
      setSaveFailed(false);
      isSavingRef.current = true;
      pendingSaveRef.current = false;
      const { ensureEntry, updateEntry, entries } = useJournalStore.getState();

      // Extract media_ids from the document for backend reconciliation
      const mediaIds = extractMediaIds(contentJSON);

      try {
        if (activeEntryId === "new") {
          await ensureEntry({
            title,
            content: contentJSON, // Send as JSON object
          });
          lastSavedRef.current = { title, content: contentStr };
        } else if (activeEntryId) {
          const existingEntry = entries[activeEntryId];
          if (existingEntry) {
            await updateEntry(activeEntryId, {
              title,
              content: contentJSON, // Send as JSON object
              media_ids: mediaIds,
            });
            lastSavedRef.current = { title, content: contentStr };
          }
        }
      } catch (err) {
        setSaveFailed(true);
        console.error("Auto-save failed:", err);
      } finally {
        setIsSaving(false);
        isSavingRef.current = false;

        // If another save was queued while we were saving, trigger it now
        if (pendingSaveRef.current) {
          debouncedSave();
        }
      }
    };

    let handler: NodeJS.Timeout;

    const debouncedSave = () => {
      clearTimeout(handler);
      handler = setTimeout(triggerSave, 1000);
    };

    // Trigger on title or activeEntryId change
    debouncedSave();

    // Trigger on editor content update
    editor.on("update", debouncedSave);

    return () => {
      cancelled = true;
      clearTimeout(handler);
      editor.off("update", debouncedSave);
    };
  }, [editor, title, activeEntryId]);

  // Reset last-saved state when entry changes
  useEffect(() => {
    if (activeEntryId && activeEntryId !== "new") {
      const entry = useJournalStore.getState().entries[activeEntryId];
      if (entry) {
        lastSavedRef.current = {
          title: entry.title || "",
          content: JSON.stringify(entry.content || {}),
        };
      }
    } else {
      lastSavedRef.current = { title: "", content: "" };
    }
  }, [activeEntryId]);

  return { isSaving, saveFailed };
}
