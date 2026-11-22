import type { ComponentType, SVGProps } from 'react';
import { Link } from '@tanstack/react-router';
import {
  ArrowRight, ArrowUpRight, BookOpen, Bug, Building2, Check, Cloud, KeyRound, LifeBuoy, Lock, Mail, MessagesSquare,
  Network, PackageSearch, ServerCrash, ShieldAlert, Users,
} from 'lucide-react';
import Navigation from '@/components/landing/Navigation';
import Footer from '@/components/landing/Footer';
import { Github } from '@/components/brand-icons';
import { btnPrimary, btnSecondary, focusRing, textLink } from '@/components/landing/styles';
import { cn } from '@/lib/utils';

const GITHUB = 'https://github.com/adhar-io/adhar';
const SLACK = 'https://join.slack.com/t/adhar-io/shared_invite/zt-4e93jrspf-HpEo6FRHwi1LA05TEJUCVg';
const EMAIL = 'support@adhar.io';
const SECURITY_EMAIL = 'security@adhar.io';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const iconClass =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-background text-primary shadow-[var(--shadow-xs)]';

/** Where to go, in the order most questions get answered fastest. */
const channels: { icon: Icon; title: string; description: string; cta: string; href?: string; to?: string; splat?: string }[] = [
  {
    icon: LifeBuoy,
    title: 'Troubleshooting guide',
    description: 'Symptoms, causes and fixes for the problems people hit most.',
    cta: 'Find your symptom',
    to: '/docs/$',
    splat: 'reference/troubleshooting',
  },
  {
    icon: MessagesSquare,
    title: 'Ask the community',
    description: 'Chat with other Adhar users and the maintainers on Slack.',
    cta: 'Join Slack',
    href: SLACK,
  },
  {
    icon: Bug,
    title: 'Report a bug',
    description: 'Open a GitHub issue with what you ran, what you expected and what happened.',
    cta: 'Open an issue',
    href: `${GITHUB}/issues/new`,
  },
  {
    icon: Mail,
    title: 'Email us',
    description: "For anything you'd rather not post publicly.",
    cta: 'Send an email',
    href: `mailto:${EMAIL}?subject=${encodeURIComponent('Support request')}`,
  },
];

/** The most common problems, each linked to its section of the troubleshooting guide. */
const commonFixes: { icon: Icon; title: string; body: string; anchor: string }[] = [
  { icon: ServerCrash, title: 'adhar up fails or stalls', body: 'Container engine, memory, ports and provisioning errors.', anchor: 'install-and-provisioning' },
  { icon: PackageSearch, title: 'Apps stuck OutOfSync', body: 'Argo CD sync errors, drift and stuck Applications.', anchor: 'argo-cd-and-gitops' },
  { icon: Network, title: "A URL won't open", body: 'DNS, certificates and reaching the platform from a browser.', anchor: 'dns-tls-and-reachability' },
  { icon: Building2, title: 'Pods stuck Pending', body: 'Capacity, the autoscaler and full disks.', anchor: 'capacity' },
  { icon: KeyRound, title: 'Secrets not appearing', body: 'OpenBao, External Secrets and secret stores.', anchor: 'secrets-and-openbao' },
  { icon: Lock, title: 'Denied by a policy', body: 'Why Kyverno refused a resource, and what to change.', anchor: 'policy-denials' },
];

/** What a good report includes, so the first reply can be an answer. */
const includeList = [
  'What you ran, and the exact error message',
  'What you expected to happen',
  'Where it runs: Kind, or which cloud',
  'The output of the commands below',
];

const supportOptions: { icon: Icon; title: string; who: string; how: string; cta: string; href?: string; to?: string }[] = [
  {
    icon: Users,
    title: 'Community',
    who: 'Everyone using open-source Adhar.',
    how: 'Slack and GitHub, answered by maintainers and other users.',
    cta: 'Join Slack',
    href: SLACK,
  },
  {
    icon: Cloud,
    title: 'Adhar Cloud',
    who: 'Teams who want Adhar hosted and run for them.',
    how: 'Support is part of the hosted service. Coming soon.',
    cta: 'Join the waitlist',
    to: '/waitlist',
  },
  {
    icon: Building2,
    title: 'Adopting Adhar',
    who: 'Organisations rolling Adhar out across many teams.',
    how: 'Talk to us about architecture, rollout and running it in your own accounts.',
    cta: 'Contact us',
    to: '/contact',
  },
];

const ExternalMark = () => (
  <>
    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
    <span className="sr-only">(opens in a new tab)</span>
  </>
);

const Support = () => (
  <div className="min-h-screen bg-background">
    <Navigation />

    <main className="pt-16">
      {/* Hero */}
      <section className="relative section-padding container-padding overflow-hidden">
        <div className="absolute inset-0 bg-mesh opacity-80 pointer-events-none" />
        <div className="absolute inset-0 bg-grid bg-grid-fade opacity-40 dark:opacity-25 pointer-events-none" />
        <div className="max-width-content relative text-center">
          <span className="eyebrow mb-5"><LifeBuoy className="w-3 h-3 mr-1" />Support</span>
          <h1 className="section-heading mt-5 text-foreground">
            Get unstuck,
            {' '}
            <br className="hidden sm:block" />
            <span className="text-muted-foreground">fast.</span>
          </h1>
          <p className="section-subheading mt-6">
            Most answers are already in the troubleshooting guide. If yours is not, ask the community or open an issue:
            you reach the people who build Adhar.
          </p>
          <div className="mt-9 flex flex-col sm:flex-row gap-3 justify-center">
            <Link to="/docs/$" params={{ _splat: 'reference/troubleshooting' }} className={btnPrimary}>
              <span>Troubleshooting guide</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
            <a href={SLACK} target="_blank" rel="noopener noreferrer" className={btnSecondary}>
              <MessagesSquare className="h-4 w-4 text-muted-foreground" aria-hidden />
              <span>Ask on Slack</span>
              <ExternalMark />
            </a>
          </div>
        </div>
      </section>

      {/* Channels */}
      <section className="container-padding pb-16">
        <div className="max-width-content">
          <div className="grid gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/60 sm:grid-cols-2 lg:grid-cols-4">
            {channels.map(({ icon: Icon, title, description, cta, href, to, splat }) => {
              const body = (
                <>
                  <div className={cn(iconClass, 'mb-5')}>
                    <Icon className="h-5 w-5" aria-hidden />
                  </div>
                  <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
                  <span className="mt-auto pt-5 inline-flex items-center gap-1 text-sm font-medium text-primary">
                    {cta}
                    {href && !href.startsWith('mailto:') ? (
                      <ExternalMark />
                    ) : (
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    )}
                  </span>
                </>
              );
              const cls = `group flex flex-col bg-card p-6 sm:p-7 transition-colors hover:bg-muted/30 ${focusRing}`;
              return to ? (
                <Link key={title} to={to} params={splat ? { _splat: splat } : undefined} className={cls}>{body}</Link>
              ) : (
                <a
                  key={title}
                  href={href}
                  {...(href?.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
                  className={cls}
                >
                  {body}
                </a>
              );
            })}
          </div>
        </div>
      </section>

      {/* Common fixes */}
      <section className="container-padding pb-16">
        <div className="max-width-content">
          <div className="mb-8 max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">Common fixes</h2>
            <p className="mt-2 text-muted-foreground">Jump straight to the part of the guide that matches what you see.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {commonFixes.map(({ icon: Icon, title, body, anchor }) => (
              <Link
                key={title}
                to="/docs/$"
                params={{ _splat: 'reference/troubleshooting' }}
                hash={anchor}
                className={cn(
                  'group flex items-start gap-4 rounded-2xl border border-border/70 bg-card p-5 shadow-[var(--shadow-xs)] transition-colors hover:border-border hover:bg-muted/30',
                  focusRing,
                )}
              >
                <div className={iconClass}>
                  <Icon className="h-5 w-5" aria-hidden />
                </div>
                <div className="min-w-0">
                  <p className="flex items-center gap-1 font-semibold tracking-tight text-foreground">
                    {title}
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden />
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Before you ask */}
      <section className="container-padding pb-16">
        <div className="max-width-content rounded-2xl border border-border/70 bg-card p-6 sm:p-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
          <div>
            <span className="eyebrow mb-4"><BookOpen className="w-3 h-3 mr-1" />Before you ask</span>
            <h2 className="mt-4 text-2xl font-semibold tracking-tight text-foreground">Help us help you.</h2>
            <p className="mt-3 text-sm sm:text-base leading-relaxed text-muted-foreground">
              A report with these details usually gets an answer in the first reply, instead of a round of questions.
            </p>
            <ul className="mt-6 space-y-2.5">
              {includeList.map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-sm text-foreground/85">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary/80" strokeWidth={2.5} aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-muted-foreground">
              Remove passwords, tokens and keys before you paste anything.
            </p>
          </div>
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">Collect the basics</p>
            <pre className="overflow-x-auto rounded-xl border border-border/60 bg-[hsl(222_47%_5%)] p-5 text-[13px] leading-relaxed text-slate-200"><code>{`# Your Adhar version
adhar version

# Platform and package health
adhar get status

# Anything not Synced and Healthy
adhar stack list --problems`}</code></pre>
          </div>
        </div>
      </section>

      {/* Support options */}
      <section className="container-padding pb-16">
        <div className="max-width-content">
          <h2 className="mb-8 text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">Ways to get help</h2>
          <div className="grid gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/60 md:grid-cols-3">
            {supportOptions.map(({ icon: Icon, title, who, how, cta, href, to }) => (
              <article key={title} className="flex flex-col bg-card p-6 sm:p-7">
                <div className="flex items-center gap-3">
                  <div className={iconClass}>
                    <Icon className="h-5 w-5" aria-hidden />
                  </div>
                  <h3 className="text-base font-semibold tracking-tight text-foreground">{title}</h3>
                </div>
                <p className="mt-4 text-sm font-medium text-foreground/85">{who}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{how}</p>
                {to ? (
                  <Link to={to} className={cn(textLink, 'mt-auto pt-5 self-start')}>
                    {cta}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </Link>
                ) : (
                  <a href={href} target="_blank" rel="noopener noreferrer" className={cn(textLink, 'mt-auto pt-5 self-start')}>
                    {cta}
                    <ExternalMark />
                  </a>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Security */}
      <section className="relative section-padding container-padding bg-muted/30">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
        <div className="max-width-content flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-4 max-w-2xl">
            <div className={cn(iconClass, 'text-rose-600 dark:text-rose-400')}>
              <ShieldAlert className="h-5 w-5" aria-hidden />
            </div>
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-foreground">Found a security issue?</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                Please do not open a public issue. Report it privately through a GitHub security advisory, or email{' '}
                <a
                  href={`mailto:${SECURITY_EMAIL}?subject=${encodeURIComponent('SECURITY: ')}`}
                  className={cn('rounded-sm text-foreground underline underline-offset-4', focusRing)}
                >
                  {SECURITY_EMAIL}
                </a>
                .
              </p>
            </div>
          </div>
          <a href={`${GITHUB}/security/advisories/new`} target="_blank" rel="noopener noreferrer" className={cn(btnSecondary, 'shrink-0')}>
            <Github className="h-4 w-4" aria-hidden />
            <span>Report privately</span>
            <ExternalMark />
          </a>
        </div>
      </section>

      {/* New to Adhar */}
      <section className="section-padding container-padding">
        <div className="max-width-content text-center">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">New to Adhar?</h2>
          <p className="mt-3 text-muted-foreground">Most first questions are answered by the quick start.</p>
          <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
            <Link to="/docs/$" params={{ _splat: 'getting-started/quick-start' }} className={btnPrimary}>
              <span>Start the quick start</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
            <Link to="/docs" className={btnSecondary}>
              <BookOpen className="h-4 w-4 text-muted-foreground" aria-hidden />
              <span>Read the docs</span>
            </Link>
          </div>
        </div>
      </section>
    </main>

    <Footer />
  </div>
);

export default Support;
