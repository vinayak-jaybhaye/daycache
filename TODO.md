# DayCache progress tracker

Mark an item complete after its implementation and verification are finished. Record the commit next to completed work.

## Open work

### Trash and media

- [ ] **Expire Trash entries after 30 days.** Reuse the permanent-delete path so expiration removes the same database records and queues the same media cleanup as manual deletion.

### AI and privacy

- [ ] **Decide how to handle saved Recall answers.** Existing answers and source snippets can contain text from entries later moved to Trash or permanently deleted. Decide what to show in chat history and what to include in future prompts.

### Database

- [ ] **Review database-level ownership constraints.** The API paths reviewed check ownership before linking entries, tags, collections, and media. Assess whether composite foreign keys can enforce the same ownership across database write paths.
- [ ] **Remove redundant indexes after verifying overlap.** `recall_sessions.user_id` has a unique constraint and a separate index on the same column. Verify that the standalone index serves no additional purpose before removing it.

## Completed

- [x] **Stabilize the Tiptap editor** (`e444238`). Formatting and inline links persist across reloads, and photo insertion, upload order, and Undo work through autosave.
- [x] **Invalidate affected summaries on journal changes** (`5ddf291`). The summary API and Reflect reuse saved versions with matching input hashes and regenerate when needed. Invalidation follows the affected daily, weekly, monthly, and yearly periods.
- [x] **Add Trash and Restore** (`ad449e2`). Trashed entries stay out of search and new Recall retrieval. Their attached photos, text chunks, and embeddings remain available for restore.
- [x] **Add manual permanent deletion** (`ad449e2`). Delete the entry, chunks, embeddings, and affected summary data. Queue storage cleanup for private media and preserve files still referenced by other entries or avatars.
- [x] **Clean up orphaned photos after Undo or removal** (`d0d0491`). Confirm uploads separately from attaching them. Keep detached photos for 24 hours, recheck journal and avatar references, then queue unused files for deletion.
- [x] **Protect edits when leaving the editor** (`d0d0491`). Flush autosave before in-app navigation and keep a recoverable local draft until the API acknowledges it. Surface conflicting edits without overwriting the saved version automatically.
