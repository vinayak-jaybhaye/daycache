"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { RotateCcw, Trash2 } from "lucide-react";
import { entriesApi, type TrashedEntry } from "@/lib/api/entries";
import { useJournalStore } from "@/store/useJournalStore";

const journalDate = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeZone: "UTC" });
const deletedDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const buttonClass =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--border-soft)] px-4 py-2 text-sm font-medium text-[var(--ink-color)] transition-colors hover:bg-[var(--surface-sunken)] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50";

export default function TrashPage() {
  const [entries, setEntries] = useState<TrashedEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<{ id: string; action: "restore" | "delete" } | null>(null);
  const [notice, setNotice] = useState<{ message: string; restoredId?: string } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    entriesApi
      .listTrashed(undefined, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setEntries(page.items);
        setNextCursor(page.next_cursor);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not load Trash. Please try again.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reload]);

  async function loadMore() {
    if (!nextCursor || loading) return;
    setLoading(true);
    setError("");
    try {
      const page = await entriesApi.listTrashed(nextCursor);
      setEntries((current) => [...current, ...page.items]);
      setNextCursor(page.next_cursor);
    } catch {
      setError("Could not load more entries. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function actOnEntry(entry: TrashedEntry, action: "restore" | "delete") {
    if (pending) return;
    if (
      action === "delete" &&
      !window.confirm(
        `Permanently delete “${entry.title?.trim() || "Untitled entry"}” and its private attachments? This cannot be undone.`,
      )
    )
      return;

    setPending({ id: entry.id, action });
    setError("");
    setNotice(null);
    try {
      if (action === "restore") {
        await entriesApi.restore(entry.id);
        setNotice({ message: "Entry restored.", restoredId: entry.id });
        void useJournalStore.getState().fetchEntries(true);
      } else {
        await entriesApi.deletePermanently(entry.id);
        setNotice({
          message: "Entry permanently deleted. Private attachments are removed in the background.",
        });
      }
      setEntries((current) => current.filter((item) => item.id !== entry.id));
    } catch {
      setError(
        action === "restore"
          ? "Could not restore the entry. Please try again."
          : "Could not permanently delete the entry. Please try again.",
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-5 pt-20 pb-20 sm:px-10 sm:pt-24">
      <header className="mb-8">
        <h1 className="font-serif text-4xl tracking-tight text-[var(--ink-color)] sm:text-5xl">
          Trash
        </h1>
        <p className="mt-3 text-sm text-[var(--text-muted)]">
          Entries in Trash are eligible for permanent deletion after 30 days.
        </p>
      </header>

      {notice && (
        <div
          role="status"
          className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--card-bg)] px-4 py-3 text-sm text-[var(--ink-color)]"
        >
          <span>{notice.message}</span>
          {notice.restoredId && (
            <Link
              className="font-medium underline underline-offset-4"
              href={`/journal/${notice.restoredId}`}
            >
              Open entry
            </Link>
          )}
        </div>
      )}
      {error && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
          <p role="alert" className="text-red-600 dark:text-red-400">
            {error}
          </p>
          {entries.length === 0 && !nextCursor && (
            <button
              type="button"
              className={buttonClass}
              onClick={() => {
                setError("");
                setLoading(true);
                setReload((count) => count + 1);
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {entries.length === 0 && !loading && !error && !nextCursor && (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-[var(--border-soft)] p-6 text-sm text-[var(--text-muted)]">
          <Trash2 size={18} aria-hidden="true" />
          Trash is empty.
        </div>
      )}
      {entries.length > 0 && (
        <ul className="divide-y divide-[var(--border-soft)] rounded-xl border border-[var(--border-soft)] bg-[var(--card-bg)]">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-4 px-5 py-5 sm:flex-nowrap"
            >
              <div className="min-w-0">
                <h2 className="font-serif text-xl break-words text-[var(--ink-color)]">
                  {entry.title?.trim() || "Untitled entry"}
                </h2>
                <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-[var(--text-muted)]">
                  <time dateTime={entry.date}>{journalDate.format(new Date(entry.date))}</time>
                  <time dateTime={entry.deleted_at}>
                    Trashed {deletedDate.format(new Date(entry.deleted_at))}
                  </time>
                </p>
                {entry.preview && (
                  <p className="mt-2 line-clamp-2 text-sm break-words text-[var(--ink-color)]">
                    {entry.preview}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonClass}
                  disabled={pending !== null}
                  onClick={() => void actOnEntry(entry, "restore")}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  {pending?.id === entry.id && pending.action === "restore"
                    ? "Restoring…"
                    : "Restore"}
                </button>
                <button
                  type="button"
                  className={`${buttonClass} text-red-700 hover:bg-red-500/10 dark:text-red-400`}
                  disabled={pending !== null}
                  onClick={() => void actOnEntry(entry, "delete")}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  {pending?.id === entry.id && pending.action === "delete"
                    ? "Deleting…"
                    : "Delete permanently"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {loading && (
        <p role="status" className="mt-4 text-sm text-[var(--text-muted)]">
          Loading Trash…
        </p>
      )}
      {nextCursor && !loading && (
        <button type="button" className={`${buttonClass} mt-5`} onClick={() => void loadMore()}>
          Load more
        </button>
      )}
    </main>
  );
}
