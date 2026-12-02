import { defaultFilters, type Filters, type SortKey } from "./exerciseQuery";

/** List state lives at module level so it survives navigating to a detail page and back. */
export const exFilters = $state<{ f: Filters; sort: SortKey }>({ f: defaultFilters(), sort: "title" });

export function resetFilters(): void {
  exFilters.f = defaultFilters();
}
