import type { JSONContent } from "@tiptap/core";
import type { JournalEntryResponse } from "@/lib/api/entries";

export interface DocumentSnapshot {
  title: string;
  content: JSONContent;
}

export interface StoredDraft {
  value: DocumentSnapshot;
  base: Pick<JournalEntryResponse, "title" | "content"> | null;
  updatedAt: number;
}

function entryPrefix(userId: string, entryId: string) {
  return `daycache:draft:${userId}:${entryId}:`;
}

export function draftKey(userId: string, entryId: string, token: string) {
  return entryPrefix(userId, entryId) + token;
}

export function findDraft(userId: string, entryId: string) {
  const prefix = entryPrefix(userId, entryId);
  let newest: { key: string; draft: StoredDraft } | null = null;
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const draft = JSON.parse(localStorage.getItem(key) ?? "null") as StoredDraft | null;
      if (draft?.value?.content?.type !== "doc" || typeof draft.value.title !== "string") {
        continue;
      }
      if (!newest || draft.updatedAt > newest.draft.updatedAt) newest = { key, draft };
    }
  } catch {
    // Autosave still works when the browser disables local storage.
  }
  return newest;
}

export function writeDraft(key: string, draft: StoredDraft | null): boolean {
  try {
    if (draft) localStorage.setItem(key, JSON.stringify(draft));
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
