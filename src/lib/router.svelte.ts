/** Minimal hash router: "#/uebungen" -> path "/uebungen". Works offline and on static hosting. */
function readPath(): string {
  const raw = location.hash.replace(/^#/, "");
  const path = raw.split("?")[0] || "/";
  return path.startsWith("/") ? path : `/${path}`;
}

function readQuery(): URLSearchParams {
  return new URLSearchParams(location.hash.split("?")[1] ?? "");
}

export const router = $state({ path: readPath(), query: readQuery() });

if (typeof window !== "undefined") {
  window.addEventListener("hashchange", () => {
    router.path = readPath();
    router.query = readQuery();
  });
}

export function navigate(path: string): void {
  location.hash = path;
}

/** First path segment, e.g. "/uebungen/abc" -> "uebungen" ("" for the start page). */
export function section(path: string): string {
  return path.split("/")[1] ?? "";
}

/** Path split into segments: "/quellen/abc" -> ["quellen", "abc"]. */
export function segments(path: string): string[] {
  return path.split("/").filter(Boolean);
}
