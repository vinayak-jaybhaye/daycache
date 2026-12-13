"use client";

import React, { useEffect } from "react";
import { useParams } from "next/navigation";
import { EditorView } from "@/features/editor/EditorView";
import { useJournalStore } from "@/store/useJournalStore";

export default function JournalPage() {
  const params = useParams();
  const id = params?.id as string;
  const { setActiveEntry, fetchEntry } = useJournalStore();

  useEffect(() => {
    if (id) {
      const currentEntries = useJournalStore.getState().entries;
      if (id !== "new" && !currentEntries[id]) {
        fetchEntry(id);
      }
      setActiveEntry(id);
    }
    return () => setActiveEntry(null);
  }, [id, setActiveEntry, fetchEntry]);

  return <EditorView />;
}
