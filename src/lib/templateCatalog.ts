/**
 * The Adhar application templates, as the /examples page shows them.
 *
 * Every template is a Backstage scaffolder file at
 * templates/<id>/template.yaml in github.com/adhar-io/adhar-templates. The CLI
 * (`adhar application templates`) and the Console list that folder, so the page
 * does too: a folder with a template.yaml is a template.
 *
 * This module has no imports on purpose: scripts/generate-templates.mjs runs it
 * in Node (type stripping) to write the build-time snapshot, and the page runs
 * it in the browser on the live copy, so both always describe a template the
 * same way.
 */

export const TEMPLATES_REPO = "adhar-io/adhar-templates";
export const TEMPLATES_BRANCH = "main";
export const TEMPLATES_REPO_URL = `https://github.com/${TEMPLATES_REPO}`;

export type TemplateCategory = "Services" | "Frontends" | "Full-stack" | "Functions" | "Batch jobs" | "AI agents";

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  "Services",
  "Frontends",
  "Full-stack",
  "Functions",
  "Batch jobs",
  "AI agents",
];

export interface TemplateInfo {
  /** The folder name, which is also the id `--template` takes. */
  id: string;
  title: string;
  description: string;
  category: TemplateCategory;
  /** The main language, from the template's tags. */
  language: string;
  /** Notable frameworks and integrations, from the template's tags. */
  stack: string[];
  recommended: boolean;
  sourceUrl: string;
}

/** Tags worth showing, with their display names. Anything else is left out. */
const STACK_LABELS: Record<string, string> = {
  springboot: "Spring Boot",
  "spring-batch": "Spring Batch",
  temporal: "Temporal",
  quarkus: "Quarkus",
  webflux: "WebFlux",
  gateway: "API gateway",
  hexagonal: "Hexagonal",
  react: "React",
  angular: "Angular",
  tanstack: "TanStack Start",
  knative: "Knative",
  "adhar-kit": "Adhar Kit",
  "adhar-ui": "Adhar UI",
  postgres: "PostgreSQL",
  kafka: "Kafka",
  agent: "Agent",
};

function languageOf(tags: string[]): string {
  const has = (t: string) => tags.includes(t);
  if (has("java") || has("springboot") || has("quarkus")) return "Java";
  if (has("go")) return "Go";
  if (has("python")) return "Python";
  if (has("deno")) return "TypeScript (Deno)";
  if (has("nodejs")) return "TypeScript (Node.js)";
  if (has("typescript") || has("react") || has("angular")) return "TypeScript";
  return "Other";
}

function categoryOf(type: string, tags: string[], labels: Record<string, string>): TemplateCategory {
  const workload = labels["adhar.io/workload"];
  if (workload === "batch" || tags.includes("batch")) return "Batch jobs";
  if (workload === "function" || type === "function") return "Functions";
  if (tags.includes("agent") || tags.includes("ai")) return "AI agents";
  if (tags.includes("fullstack")) return "Full-stack";
  if (type === "website" || tags.includes("frontend")) return "Frontends";
  return "Services";
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Turns a parsed template.yaml into what the page shows, or null if it is not a template. */
export function toTemplateInfo(id: string, doc: unknown): TemplateInfo | null {
  const d = obj(doc);
  if (str(d.kind) !== "Template") return null;
  const meta = obj(d.metadata);
  const spec = obj(d.spec);
  const tags = (Array.isArray(meta.tags) ? meta.tags : []).map((t) => String(t).toLowerCase());
  const labels = Object.fromEntries(Object.entries(obj(meta.labels)).map(([k, v]) => [k, String(v)]));
  const stack = tags.map((t) => STACK_LABELS[t]).filter((v): v is string => Boolean(v));
  return {
    id,
    title: str(meta.title) || id,
    description: str(meta.description).replace(/\s+/g, " ").trim(),
    category: categoryOf(str(spec.type), tags, labels),
    language: languageOf(tags),
    stack: [...new Set(stack)].slice(0, 5),
    recommended: tags.includes("recommended"),
    sourceUrl: `${TEMPLATES_REPO_URL}/tree/${TEMPLATES_BRANCH}/templates/${id}`,
  };
}

/** Recommended first, then by category order, then by title. */
export function sortTemplates(list: TemplateInfo[]): TemplateInfo[] {
  return [...list].sort(
    (a, b) =>
      Number(b.recommended) - Number(a.recommended) ||
      TEMPLATE_CATEGORIES.indexOf(a.category) - TEMPLATE_CATEGORIES.indexOf(b.category) ||
      a.title.localeCompare(b.title),
  );
}
