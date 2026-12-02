import { liveQuery } from "dexie";

/** Reactive Dexie query for Svelte 5. Call during component initialisation. */
export function live<T>(querier: () => T | Promise<T>, initial: T) {
  let value = $state.raw<T>(initial);
  let loaded = $state(false);
  $effect(() => {
    const sub = liveQuery(querier).subscribe({
      next: (v) => {
        value = v;
        loaded = true;
      },
      error: (e) => console.error("liveQuery failed", e),
    });
    return () => sub.unsubscribe();
  });
  return {
    get value() { return value; },
    get loaded() { return loaded; },
  };
}
