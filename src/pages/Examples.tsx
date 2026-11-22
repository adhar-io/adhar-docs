import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight, ArrowUpRight, Check, Copy, LayoutTemplate, Loader2, MousePointerClick, Rocket, Search, Sparkles, X,
} from "lucide-react";
import Navigation from "@/components/landing/Navigation";
import Footer from "@/components/landing/Footer";
import { Github } from "@/components/brand-icons";
import { btnPrimary, btnSecondary, focusRing, textLink } from "@/components/landing/styles";
import { TEMPLATE_CATEGORIES, TEMPLATES_REPO, TEMPLATES_REPO_URL, type TemplateCategory, type TemplateInfo } from "@/lib/templateCatalog";
import { useTemplateCatalog } from "@/lib/useTemplateCatalog";
import { cn } from "@/lib/utils";

const LANGUAGE_DOT: Record<string, string> = {
  Java: "bg-orange-500",
  Go: "bg-cyan-500",
  Python: "bg-emerald-500",
  TypeScript: "bg-blue-500",
  "TypeScript (Node.js)": "bg-blue-500",
  "TypeScript (Deno)": "bg-blue-500",
};

const steps = [
  {
    icon: MousePointerClick,
    title: "Pick a template",
    body: "Each one is a working app with its tests, its deploy files and the platform wiring already in place.",
  },
  {
    icon: LayoutTemplate,
    title: "Create your app",
    body: "Use Create in the Adhar Console, or one CLI command. You get your own Git repository and an Application.",
  },
  {
    icon: Rocket,
    title: "Ship it",
    body: "Every push is built, scanned and signed, then promoted from dev to test to prod.",
  },
];

const commandFor = (id: string) => `adhar application deploy my-app --template ${id}`;

function CopyCommand({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(commandFor(id));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable: the command stays visible to copy by hand */
    }
  };
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/40 pl-3 pr-1 py-1">
      <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground/80" title={commandFor(id)}>
        --template {id}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Command copied" : `Copy the command for ${id}`}
        className={cn(
          "no-min-tap inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-muted-foreground hover:bg-background hover:text-foreground transition-colors",
          focusRing,
        )}
      >
        {copied ? <Check className="h-3.5 w-3.5 text-primary" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function TemplateCard({ t }: { t: TemplateInfo }) {
  const [open, setOpen] = useState(false);
  const long = t.description.length > 180;
  return (
    <article className="flex flex-col bg-card p-6 transition-colors hover:bg-muted/20">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center rounded-full border border-border/70 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          {t.category}
        </span>
        {t.recommended && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-primary ring-1 ring-inset ring-primary/20">
            <Sparkles className="h-3 w-3" aria-hidden />
            Recommended
          </span>
        )}
      </div>

      <h3 className="mt-3 text-base font-semibold tracking-tight text-foreground">{t.title}</h3>

      <p className={cn("mt-2 text-sm leading-relaxed text-muted-foreground", !open && long && "line-clamp-3")}>
        {t.description}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={cn("no-min-tap mt-1 self-start rounded-sm text-xs font-medium text-primary hover:underline underline-offset-4", focusRing)}
        >
          {open ? "Show less" : "Read more"}
        </button>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={cn("h-2 w-2 rounded-full", LANGUAGE_DOT[t.language] ?? "bg-muted-foreground")} aria-hidden />
          {t.language}
        </span>
        {t.stack.map((s) => (
          <span key={s} className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {s}
          </span>
        ))}
      </div>

      <div className="mt-auto pt-5 space-y-2.5">
        <CopyCommand id={t.id} />
        <a href={t.sourceUrl} target="_blank" rel="noopener noreferrer" className={cn(textLink, "text-xs")}>
          <Github className="h-3.5 w-3.5" aria-hidden />
          View the template source
          <ArrowUpRight className="h-3 w-3" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </div>
    </article>
  );
}

type Filter = "All" | TemplateCategory;

const Examples = () => {
  const { templates, source, refreshing } = useTemplateCatalog();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<Filter>("All");

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: templates.length };
    for (const cat of TEMPLATE_CATEGORIES) c[cat] = templates.filter((t) => t.category === cat).length;
    return c;
  }, [templates]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter(
      (t) =>
        (active === "All" || t.category === active) &&
        (!q ||
          [t.title, t.id, t.description, t.language, t.category, ...t.stack].some((v) => v.toLowerCase().includes(q))),
    );
  }, [templates, query, active]);

  const filters: Filter[] = ["All", ...TEMPLATE_CATEGORIES.filter((c) => counts[c] > 0)];

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="pt-16">
        {/* Hero */}
        <section className="relative section-padding container-padding overflow-hidden">
          <div className="absolute inset-0 bg-mesh opacity-80 pointer-events-none" />
          <div className="absolute inset-0 bg-grid bg-grid-fade opacity-40 dark:opacity-25 pointer-events-none" />
          <div className="max-width-content relative text-center">
            <span className="eyebrow mb-5"><LayoutTemplate className="w-3 h-3 mr-1" />Templates</span>
            <h1 className="section-heading mt-5 text-foreground">
              Start from a template,
              {" "}
              <br className="hidden sm:block" />
              <span className="text-muted-foreground">ship on day one.</span>
            </h1>
            <p className="section-subheading mt-6">
              Every template is a working app, already wired into Adhar's build, security and delivery. Pick one,
              create your app, and push.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 font-medium text-primary ring-1 ring-inset ring-primary/20">
                {templates.length} templates
              </span>
              <a
                href={TEMPLATES_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={cn("inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 font-medium text-muted-foreground hover:text-foreground", focusRing)}
              >
                {refreshing ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                ) : (
                  <span className={cn("h-1.5 w-1.5 rounded-full", source === "live" ? "bg-emerald-500" : "bg-muted-foreground")} aria-hidden />
                )}
                {source === "live" ? "Live from" : "From"} {TEMPLATES_REPO}
              </a>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section className="container-padding pb-12">
          <div className="max-width-content">
            <ol className="grid gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/60 md:grid-cols-3">
              {steps.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="flex gap-4 bg-card p-6">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary tabular" aria-hidden>
                    {i + 1}
                  </span>
                  <div>
                    <p className="flex items-center gap-2 font-semibold tracking-tight text-foreground">
                      <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
                      {title}
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Catalogue */}
        <section className="container-padding pb-16" aria-labelledby="catalogue-heading">
          <div className="max-width-content">
            <h2 id="catalogue-heading" className="sr-only">Templates</h2>

            <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by kind">
                {filters.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setActive(f)}
                    aria-pressed={active === f}
                    className={cn(
                      "no-min-tap inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
                      active === f
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : "border-border/70 bg-card text-muted-foreground hover:text-foreground hover:border-border",
                      focusRing,
                    )}
                  >
                    {f}
                    <span className="text-xs tabular opacity-70">{counts[f]}</span>
                  </button>
                ))}
              </div>
              <div className="relative w-full lg:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search templates"
                  aria-label="Search templates"
                  className={cn(
                    "h-10 w-full rounded-full border border-input bg-card pl-9 pr-9 text-sm placeholder:text-muted-foreground hover:border-primary/40",
                    focusRing,
                  )}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className={cn("no-min-tap absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground", focusRing)}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
            </div>

            <p className="mb-4 text-sm text-muted-foreground" aria-live="polite">
              Showing <span className="font-medium text-foreground">{filtered.length}</span> of {templates.length}
            </p>

            {filtered.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border/70 bg-card px-6 py-14 text-center">
                <p className="font-medium text-foreground">No template matches "{query}".</p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setActive("All");
                  }}
                  className={cn(textLink, "mt-3")}
                >
                  Show all templates
                </button>
              </div>
            ) : (
              <div className="grid gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/60 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((t) => <TemplateCard key={t.id} t={t} />)}
              </div>
            )}

            <p className="mt-6 text-sm text-muted-foreground">
              Replace <code className="font-mono text-foreground">my-app</code> with your app's name. In the Console, the
              same templates are under <span className="font-medium text-foreground">Create</span>.{" "}
              <Link to="/docs/$" params={{ _splat: "getting-started/first-service" }} className={textLink}>
                Your first service, step by step
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </p>
          </div>
        </section>

        {/* Contribute */}
        <section className="section-padding container-padding">
          <div className="max-width-content">
            <div className="relative isolate overflow-hidden rounded-3xl border border-border/70 bg-card">
              <div className="absolute inset-0 bg-mesh opacity-90 pointer-events-none" />
              <div className="absolute inset-0 bg-grid opacity-40 dark:opacity-25 pointer-events-none" />
              <div className="relative px-6 py-14 sm:px-12 sm:py-16 text-center">
                <span className="eyebrow mb-6">Build your own</span>
                <h2 className="section-heading mt-4 text-foreground">Your team's golden path.</h2>
                <p className="section-subheading mt-5">
                  Turn the way your team builds services into a template, so every new app starts right. Add it to your
                  platform, or share it with everyone in the templates repository.
                </p>
                <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
                  <Link
                    to="/docs/$"
                    params={{ _splat: "operations/customization" }}
                    hash="add-a-golden-path"
                    className={btnPrimary}
                  >
                    <span>Add a template</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </Link>
                  <a href={TEMPLATES_REPO_URL} target="_blank" rel="noopener noreferrer" className={btnSecondary}>
                    <Github className="h-4 w-4" aria-hidden />
                    <span>Templates on GitHub</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default Examples;
