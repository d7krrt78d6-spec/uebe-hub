import { db } from "../db/db";

/** Loads a page thumbnail as object URL once `active` becomes true. Cleans up on destroy. */
export function thumbUrl(getPageId: () => string, getActive: () => boolean) {
  let url = $state<string>();
  let loaded = $state(false);
  $effect(() => {
    const pageId = getPageId();
    if (!getActive()) return;
    let cancelled = false;
    let made: string | undefined;
    void db.pageThumbs.where("pageId").equals(pageId).first().then((t) => {
      if (cancelled) return;
      loaded = true;
      if (!t) return;
      made = URL.createObjectURL(t.blob);
      url = made;
    });
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
      url = undefined;
      loaded = false;
    };
  });
  return { get url() { return url; }, get loaded() { return loaded; } };
}
