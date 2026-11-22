import { useEffect, useState } from "react";
import { TEMPLATES_SNAPSHOT } from "@/data/templates.generated";
import { TEMPLATES_BRANCH, TEMPLATES_REPO, sortTemplates, toTemplateInfo, type TemplateInfo } from "@/lib/templateCatalog";

/**
 * The template catalogue, live from GitHub.
 *
 * The page renders the build-time snapshot at once, then asks GitHub for the
 * current templates: one API call lists the template folders, and each
 * template.yaml comes from raw.githubusercontent.com, which does not count
 * against the API's per-visitor limit. The result is cached for the tab, so
 * moving around the site does not fetch it again. Any failure (offline, rate
 * limit, a bad file) leaves the snapshot in place.
 */
const CACHE_KEY = "adhar:templates:v1";
const CACHE_TTL_MS = 60 * 60 * 1000;

export type CatalogSource = "snapshot" | "live";

interface CachedCatalog {
  at: number;
  templates: TemplateInfo[];
}

function readCache(): TemplateInfo[] | null {
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as CachedCatalog;
    return Date.now() - cached.at < CACHE_TTL_MS && Array.isArray(cached.templates) ? cached.templates : null;
  } catch {
    return null;
  }
}

function writeCache(templates: TemplateInfo[]) {
  try {
    window.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), templates } satisfies CachedCatalog));
  } catch {
    /* storage unavailable: the next visit fetches again */
  }
}

async function fetchLive(signal: AbortSignal): Promise<TemplateInfo[]> {
  const tree = await fetch(
    `https://api.github.com/repos/${TEMPLATES_REPO}/git/trees/${TEMPLATES_BRANCH}?recursive=1`,
    { headers: { Accept: "application/vnd.github+json" }, signal },
  );
  if (!tree.ok) throw new Error(`GitHub: HTTP ${tree.status}`);
  const entries = ((await tree.json()) as { tree?: { path: string }[] }).tree ?? [];
  const ids = entries
    .map((e) => /^templates\/([^/]+)\/template\.yaml$/.exec(e.path)?.[1])
    .filter((id): id is string => Boolean(id));
  const { load } = await import("js-yaml");
  const docs = await Promise.all(
    ids.map(async (id) => {
      const res = await fetch(
        `https://raw.githubusercontent.com/${TEMPLATES_REPO}/${TEMPLATES_BRANCH}/templates/${id}/template.yaml`,
        { signal },
      );
      if (!res.ok) throw new Error(`${id}: HTTP ${res.status}`);
      return toTemplateInfo(id, load(await res.text()));
    }),
  );
  const templates = docs.filter((t): t is TemplateInfo => t !== null);
  if (templates.length === 0) throw new Error("no templates found");
  return sortTemplates(templates);
}

export function useTemplateCatalog(): { templates: TemplateInfo[]; source: CatalogSource; refreshing: boolean } {
  const [state, setState] = useState<{ templates: TemplateInfo[]; source: CatalogSource; refreshing: boolean }>(() => {
    const cached = typeof window === "undefined" ? null : readCache();
    return cached
      ? { templates: cached, source: "live", refreshing: false }
      : { templates: TEMPLATES_SNAPSHOT, source: "snapshot", refreshing: typeof window !== "undefined" };
  });

  useEffect(() => {
    if (!state.refreshing) return;
    const controller = new AbortController();
    fetchLive(controller.signal)
      .then((templates) => {
        writeCache(templates);
        setState({ templates, source: "live", refreshing: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState((s) => ({ ...s, refreshing: false }));
      });
    return () => controller.abort();
    // Runs once per mount; `refreshing` only starts true.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return state;
}
