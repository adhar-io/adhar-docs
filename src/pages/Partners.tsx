import { Link } from "@tanstack/react-router";
import {
  ArrowRight, ArrowUpRight, Blocks, BookOpenCheck, Check, Cloud, GraduationCap, Handshake, Mail, MessagesSquare, Rocket, Wrench,
} from "lucide-react";
import Navigation from "@/components/landing/Navigation";
import Footer from "@/components/landing/Footer";
import { btnPrimary, btnSecondary, focusRing, textLink } from "@/components/landing/styles";
import { cn } from "@/lib/utils";

const EMAIL = "support@adhar.io";

const applyMail = (kind = "") =>
  `mailto:${EMAIL}?subject=${encodeURIComponent(`Partner application${kind ? ` — ${kind}` : ""}`)}&body=${encodeURIComponent(
    "Company:\nWebsite:\nPartnership type (technology, services, cloud, training):\nWhat you would like to build or offer with Adhar:\nRegions you work in:\nContact name and role:\n",
  )}`;

/** The kinds of partnership on offer. What each partner does, and what they get. */
const programs = [
  {
    icon: Blocks,
    title: "Technology partners",
    who: "Open-source projects and vendors whose tool belongs in the platform.",
    gives: [
      "Ship your tool as an Adhar package, wired into sign-on, GitOps and telemetry",
      "A listing in the integrations catalogue and the Console marketplace",
      "Help from the maintainers to get the package right",
    ],
  },
  {
    icon: Wrench,
    title: "Services partners",
    who: "Consultancies that help teams adopt and run an internal developer platform.",
    gives: [
      "Early access to the roadmap and design discussions",
      "Technical enablement on Adhar's architecture and operations",
      "A listing on this page once you have delivered with Adhar",
    ],
  },
  {
    icon: Cloud,
    title: "Cloud and hosting partners",
    who: "Clouds and hosting providers that want Adhar to run well on their platform.",
    gives: [
      "A first-class provider, with the same `adhar up` experience as the other clouds",
      "Joint testing of bring-up, scaling, upgrades and teardown",
      "A provider page in the docs",
    ],
  },
  {
    icon: GraduationCap,
    title: "Training partners",
    who: "Educators who teach platform engineering, Kubernetes and GitOps.",
    gives: [
      "A free, open platform your learners can run on a laptop",
      "Course material built on the public docs and guides",
      "A listing on this page for your courses",
    ],
  },
];

const steps = [
  { icon: Mail, title: "Tell us about you", body: "Email us what you would like to build or offer. The template asks for everything we need." },
  { icon: MessagesSquare, title: "Talk it through", body: "We reply to every application and set up a call to agree what the partnership looks like." },
  { icon: Rocket, title: "Build and launch", body: "We work together on the integration, enablement or course, then announce it." },
];

/** Projects Adhar is built on: shown to explain the ecosystem, not as partnerships. */
const builtOn = [
  { name: "Kubernetes", icon: "https://cdn.jsdelivr.net/gh/cncf/artwork@main/projects/kubernetes/icon/color/kubernetes-icon-color.svg" },
  { name: "Argo", icon: "https://cdn.jsdelivr.net/gh/cncf/artwork@main/projects/argo/icon/color/argo-icon-color.svg" },
  { name: "Crossplane", icon: "https://cdn.jsdelivr.net/gh/cncf/artwork@main/projects/crossplane/icon/color/crossplane-icon-color.svg" },
  { name: "Cilium", icon: "https://cdn.jsdelivr.net/gh/cncf/artwork@main/projects/cilium/icon/color/cilium_icon-color.svg" },
  { name: "Keycloak", icon: "https://cdn.jsdelivr.net/gh/cncf/artwork/projects/keycloak/icon/color/keycloak-icon-color.svg" },
  { name: "Kyverno", icon: "https://cdn.jsdelivr.net/gh/cncf/artwork@main/projects/kyverno/icon/color/kyverno-icon-color.svg" },
  { name: "Prometheus", icon: "https://cdn.jsdelivr.net/gh/devicons/devicon/icons/prometheus/prometheus-original.svg" },
  { name: "Gitea", icon: "https://cdn.jsdelivr.net/gh/devicons/devicon/icons/gitea/gitea-original.svg" },
];

const runsOn = [
  { name: "AWS", icon: "https://upload.wikimedia.org/wikipedia/commons/9/93/Amazon_Web_Services_Logo.svg" },
  { name: "Google Cloud", icon: "https://cdn.jsdelivr.net/gh/devicons/devicon/icons/googlecloud/googlecloud-original.svg" },
  { name: "Azure", icon: "https://cdn.jsdelivr.net/gh/devicons/devicon/icons/azure/azure-original.svg" },
  { name: "DigitalOcean", icon: "https://cdn.jsdelivr.net/gh/devicons/devicon/icons/digitalocean/digitalocean-original.svg" },
  { name: "Civo", icon: "https://cdn.simpleicons.org/civo" },
  { name: "On-prem", icon: "https://cdn.jsdelivr.net/gh/devicons/devicon/icons/linux/linux-original.svg" },
];

const LogoTile = ({ name, icon }: { name: string; icon: string }) => (
  <li className="flex flex-col items-center justify-center gap-2 bg-card px-3 py-5">
    <img src={icon} alt="" loading="lazy" decoding="async" className="h-8 w-8 object-contain" />
    <span className="text-xs font-medium text-muted-foreground text-center">{name}</span>
  </li>
);

const Partners = () => (
  <div className="min-h-screen bg-background">
    <Navigation />

    <main className="pt-16">
      {/* Hero */}
      <section className="relative section-padding container-padding overflow-hidden">
        <div className="absolute inset-0 bg-mesh opacity-80 pointer-events-none" />
        <div className="absolute inset-0 bg-grid bg-grid-fade opacity-40 dark:opacity-25 pointer-events-none" />
        <div className="max-width-content relative text-center">
          <span className="eyebrow mb-5"><Handshake className="w-3 h-3 mr-1" />Partners</span>
          <h1 className="section-heading mt-5 text-foreground">
            Build the open platform
            {" "}
            <br className="hidden sm:block" />
            <span className="text-muted-foreground">with us.</span>
          </h1>
          <p className="section-subheading mt-6">
            Adhar is open source and built from the best of the cloud-native ecosystem. Partner with us to bring your
            tool, your services or your cloud to the teams that run it.
          </p>
          <div className="mt-9 flex flex-col sm:flex-row gap-3 justify-center">
            <a href={applyMail()} className={btnPrimary}>
              <span>Apply to partner</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </a>
            <a href="#programs" className={btnSecondary}>
              <span>See the programmes</span>
            </a>
          </div>
        </div>
      </section>

      {/* Programmes */}
      <section id="programs" className="container-padding pb-16 scroll-mt-24">
        <div className="max-width-content">
          <div className="mb-8 max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">Ways to partner</h2>
            <p className="mt-2 text-muted-foreground">Pick the one that fits. Many partners start with one and grow into another.</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/60">
            {programs.map(({ icon: Icon, title, who, gives }) => (
              <article key={title} className="flex flex-col bg-card p-6 sm:p-8">
                <div className="flex items-center gap-3">
                  <div className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-background text-primary shadow-[var(--shadow-xs)]">
                    <Icon className="h-5 w-5" aria-hidden />
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight text-foreground">{title}</h3>
                </div>
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{who}</p>
                <ul className="mt-5 space-y-2.5 border-t border-border/60 pt-5">
                  {gives.map((g) => (
                    <li key={g} className="flex items-start gap-2.5 text-sm text-foreground/85">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary/80" strokeWidth={2.5} aria-hidden />
                      <span>{g.split("`").map((part, i) => (i % 2 ? <code key={i} className="font-mono text-[13px]">{part}</code> : part))}</span>
                    </li>
                  ))}
                </ul>
                <a href={applyMail(title)} className={cn(textLink, "mt-6 self-start")}>
                  Apply as a {title.toLowerCase().replace(/s$/, "")}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </a>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Technology partners: how a tool joins the platform */}
      <section className="container-padding pb-16">
        <div className="max-width-content rounded-2xl border border-border/70 bg-card p-6 sm:p-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center">
          <div>
            <span className="eyebrow mb-4"><Blocks className="w-3 h-3 mr-1" />For technology partners</span>
            <h2 className="mt-4 text-2xl font-semibold tracking-tight text-foreground">Your tool, one switch away.</h2>
            <p className="mt-3 text-sm sm:text-base leading-relaxed text-muted-foreground">
              Every tool in Adhar is a package: a folder of manifests plus a small contract file that says what it
              needs and what it provides. Once your tool is a package, teams turn it on with one line in Git, and it
              arrives already wired into sign-on, GitOps delivery and telemetry.
            </p>
            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-3">
              <Link to="/docs/$" params={{ _splat: "operations/customization" }} hash="add-your-own-package" className={textLink}>
                How to add a package
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
              <Link to="/integrations" className={textLink}>
                Browse the integrations
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </div>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-border/60 bg-[hsl(222_47%_5%)] p-5 text-[13px] leading-relaxed text-slate-200"><code>{`# Turning a package on, in the platform's stack
- name: "your-tool"
  enabled: "true"          # one line to switch it on
  namespace: "adhar-system"

# Argo CD installs it; sign-on, routing and
# dashboards are wired by the platform.`}</code></pre>
        </div>
      </section>

      {/* How it works */}
      <section className="container-padding pb-16">
        <div className="max-width-content">
          <h2 className="mb-8 text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">How it works</h2>
          <ol className="grid gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/60 md:grid-cols-3">
            {steps.map(({ icon: Icon, title, body }, i) => (
              <li key={title} className="flex gap-4 bg-card p-6 sm:p-7">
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

      {/* Ecosystem: built on and runs on (not partnerships) */}
      <section className="relative section-padding container-padding bg-muted/30">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
        <div className="max-width-content grid gap-12 lg:grid-cols-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">Built on open source</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Adhar assembles proven open-source projects. We contribute back and follow their releases.
            </p>
            <ul className="mt-6 grid grid-cols-4 gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/60">
              {builtOn.map((t) => <LogoTile key={t.name} {...t} />)}
            </ul>
            <Link to="/integrations" className={cn(textLink, "mt-5")}>
              See every project Adhar uses
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">Runs where you do</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              The same platform on your laptop, five public clouds or machines you own.
            </p>
            <ul className="mt-6 grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/60">
              {runsOn.map((t) => <LogoTile key={t.name} {...t} />)}
            </ul>
            <Link to="/docs/$" params={{ _splat: "providers/overview" }} className={cn(textLink, "mt-5")}>
              Supported clouds
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </div>
        </div>
        <p className="max-width-content mt-8 text-xs text-muted-foreground">
          Project and cloud names and logos belong to their owners and are shown to describe what Adhar works with. They
          do not imply a partnership or endorsement.
        </p>
      </section>

      {/* CTA */}
      <section className="section-padding container-padding">
        <div className="max-width-content">
          <div className="relative isolate overflow-hidden rounded-3xl border border-border/70 bg-card">
            <div className="absolute inset-0 bg-mesh opacity-90 pointer-events-none" />
            <div className="absolute inset-0 bg-grid opacity-40 dark:opacity-25 pointer-events-none" />
            <div className="relative px-6 py-14 sm:px-12 sm:py-16 text-center">
              <span className="eyebrow mb-6">Join us</span>
              <h2 className="section-heading mt-4 text-foreground">Let's build it together.</h2>
              <p className="section-subheading mt-5">
                Tell us what you would like to build or offer with Adhar. We reply to every application.
              </p>
              <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
                <a href={applyMail()} className={btnPrimary}>
                  <span>Apply to partner</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </a>
                <a href="https://github.com/adhar-io/adhar" target="_blank" rel="noopener noreferrer" className={btnSecondary}>
                  <BookOpenCheck className="h-4 w-4 text-muted-foreground" aria-hidden />
                  <span>Contribute on GitHub</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                </a>
              </div>
              <p className="mt-6 text-sm text-muted-foreground">
                Or email{" "}
                <a href={`mailto:${EMAIL}`} className={cn("rounded-sm text-foreground underline underline-offset-4", focusRing)}>{EMAIL}</a>.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>

    <Footer />
  </div>
);

export default Partners;
