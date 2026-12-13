let beforeLeaving: (() => Promise<boolean>) | null = null;

export function registerEditorSave(save: () => Promise<boolean>) {
  beforeLeaving = save;
  return () => {
    if (beforeLeaving === save) beforeLeaving = null;
  };
}

export async function saveBeforeLeaving(): Promise<boolean> {
  if (!beforeLeaving || (await beforeLeaving())) return true;
  return window.confirm("Your latest edits could not be saved. Leave this page anyway?");
}
