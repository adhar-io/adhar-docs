import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, CircleCheck, Cloud, Loader2, Mail, RefreshCw, ServerCog, ShieldCheck } from "lucide-react";
import Navigation from "@/components/landing/Navigation";
import Footer from "@/components/landing/Footer";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { btnPrimary, btnSecondary, focusRing, textLink } from "@/components/landing/styles";
import { submitNetlifyForm } from "@/lib/netlifyForms";
import { cn } from "@/lib/utils";

const FORM_NAME = "waitlist";
const SUPPORT_EMAIL = "support@adhar.io";
// Remembers, in this browser only, that the visitor already joined, so a return
// visit shows the confirmation instead of an empty form. Never relied on.
const JOINED_KEY = "adhar:waitlist:joined";

const TEAM_SIZES = ["1–10", "11–50", "51–200", "201–1,000", "1,000+"];
const CLOUDS = ["AWS", "Microsoft Azure", "Google Cloud", "DigitalOcean", "Civo", "On-prem", "Not sure yet"];
const TIMELINES = ["As soon as it is available", "Within 3 months", "Within 6 months", "Just exploring"];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type Values = {
  name: string;
  email: string;
  company: string;
  teamSize: string;
  cloud: string;
  timeline: string;
  notes: string;
  consent: boolean;
};
type Errors = Partial<Record<keyof Values, string>>;
type Status = "idle" | "sending" | "joined" | "failed";

const EMPTY: Values = { name: "", email: "", company: "", teamSize: "", cloud: "", timeline: "", notes: "", consent: false };

function validate(v: Values): Errors {
  const e: Errors = {};
  if (!v.name.trim()) e.name = "Tell us your name.";
  if (!v.email.trim()) e.email = "Enter your work email.";
  else if (!EMAIL_RE.test(v.email.trim())) e.email = "That email address does not look right.";
  if (!v.teamSize) e.teamSize = "Pick a team size.";
  if (!v.consent) e.consent = "Tick this so we can email you when Adhar Cloud opens.";
  return e;
}

function readJoined(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(JOINED_KEY);
  } catch {
    return null;
  }
}

function writeJoined(email: string | null) {
  try {
    if (email) window.localStorage.setItem(JOINED_KEY, email);
    else window.localStorage.removeItem(JOINED_KEY);
  } catch {
    /* storage unavailable: the confirmation simply won't persist */
  }
}

const selectClass =
  "flex h-10 w-full appearance-none rounded-lg border border-input bg-background px-3 pr-9 py-2 text-base shadow-sm ring-offset-background transition-all duration-200 ease-out hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:border-primary/60 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")] bg-[length:16px] bg-[right_0.75rem_center] bg-no-repeat";

function Field({
  id, label, optional, error, hint, children,
}: { id: string; label: string; optional?: boolean; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
        {optional && <span className="ml-1.5 font-normal text-muted-foreground">(optional)</span>}
      </Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-[13px] text-destructive">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

const benefits = [
  { icon: Cloud, title: "The same platform, hosted", body: "Everything in open-source Adhar, run for you. No clusters for your team to operate." },
  { icon: RefreshCw, title: "Upgrades handled", body: "We apply platform upgrades and keep the packages current, so your team ships products instead." },
  { icon: ServerCog, title: "Leave whenever you like", body: "It is the same open-source platform, so you can move to self-hosting at any time." },
];

const Waitlist = () => {
  const id = useId();
  const fid = (name: string) => `${id}-${name}`;
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  // A return visit from the same browser opens on the confirmation.
  const [joinedEmail, setJoinedEmail] = useState<string | null>(readJoined);
  const [status, setStatus] = useState<Status>(() => (readJoined() ? "joined" : "idle"));
  const [honeypot, setHoneypot] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  // Move focus to the outcome so keyboard and screen-reader users hear it.
  useEffect(() => {
    if (status === "joined" || status === "failed") statusRef.current?.focus();
  }, [status]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (status === "sending") return;
    const found = validate(values);
    setErrors(found);
    const first = (Object.keys(found) as (keyof Values)[])[0];
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`#${CSS.escape(fid(first))}`)?.focus();
      return;
    }
    // A filled honeypot is a bot: pretend success and send nothing.
    if (honeypot) {
      setStatus("joined");
      return;
    }
    setStatus("sending");
    const email = values.email.trim();
    try {
      await submitNetlifyForm(FORM_NAME, {
        name: values.name.trim(),
        email,
        company: values.company.trim(),
        teamSize: values.teamSize,
        cloud: values.cloud,
        timeline: values.timeline,
        notes: values.notes.trim(),
        consent: "yes",
        source: typeof document !== "undefined" ? document.referrer || "direct" : "direct",
      });
      writeJoined(email);
      setJoinedEmail(email);
      setStatus("joined");
    } catch {
      setStatus("failed");
    }
  };

  const fallbackMail = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Adhar Cloud waitlist")}&body=${encodeURIComponent(
    `Name: ${values.name}\nEmail: ${values.email}\nCompany: ${values.company}\nTeam size: ${values.teamSize}\nCloud: ${values.cloud}\nTimeline: ${values.timeline}\n\n${values.notes}`,
  )}`;

  const describedBy = (key: keyof Values, hint?: boolean) =>
    errors[key] ? `${fid(key)}-error` : hint ? `${fid(key)}-hint` : undefined;

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="pt-16">
        <section className="relative section-padding container-padding overflow-hidden">
          <div className="absolute inset-0 bg-mesh opacity-80 pointer-events-none" />
          <div className="absolute inset-0 bg-grid bg-grid-fade opacity-40 dark:opacity-25 pointer-events-none" />

          <div className="max-width-content relative grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,32rem)] lg:gap-16 items-start">
            {/* Pitch */}
            <div className="lg:pt-4">
              <span className="eyebrow mb-5"><Cloud className="w-3 h-3 mr-1" />Adhar Cloud</span>
              <h1 className="section-heading mt-5 text-foreground text-left">
                Join the waitlist.
              </h1>
              <p className="mt-5 text-base sm:text-lg leading-relaxed text-muted-foreground max-w-xl">
                Adhar Cloud is the open-source Adhar platform, hosted and run for you. Leave your details and we will
                email you as soon as it opens. One email when it is ready, nothing else.
              </p>

              <ul className="mt-8 space-y-5 max-w-xl">
                {benefits.map(({ icon: Icon, title, body }) => (
                  <li key={title} className="flex gap-4">
                    <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-background text-primary shadow-[var(--shadow-xs)]">
                      <Icon className="h-5 w-5" aria-hidden />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">{title}</p>
                      <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
                    </div>
                  </li>
                ))}
              </ul>

              <p className="mt-8 text-sm text-muted-foreground">
                Want it today?{" "}
                <Link to="/docs/$" params={{ _splat: "getting-started/quick-start" }} className={textLink}>
                  Run open-source Adhar yourself
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </p>
            </div>

            {/* Form card */}
            <div className="rounded-2xl border border-border/70 bg-card/95 backdrop-blur p-6 sm:p-8 shadow-[var(--shadow-md)]">
              {status === "joined" ? (
                <div ref={statusRef} tabIndex={-1} role="status" aria-live="polite" className="text-center py-6 outline-none">
                  <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <CircleCheck className="h-6 w-6" aria-hidden />
                  </div>
                  <h2 className="mt-4 text-xl font-semibold tracking-tight text-foreground">You're on the list</h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    We will email {joinedEmail ? <span className="font-medium text-foreground">{joinedEmail}</span> : "you"} when
                    Adhar Cloud opens.
                  </p>
                  <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
                    <Link to="/docs" className={btnSecondary}>Read the docs</Link>
                    <button
                      type="button"
                      onClick={() => {
                        writeJoined(null);
                        setValues(EMPTY);
                        setJoinedEmail(null);
                        setStatus("idle");
                      }}
                      className={cn("inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-medium text-muted-foreground hover:text-foreground", focusRing)}
                    >
                      Add another person
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  ref={formRef}
                  name={FORM_NAME}
                  method="POST"
                  data-netlify="true"
                  noValidate
                  onSubmit={onSubmit}
                  aria-describedby={status === "failed" ? `${id}-failed` : undefined}
                  className="space-y-5"
                >
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight text-foreground">Get early access</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Fields marked optional can be left blank.</p>
                  </div>

                  {/* Hidden from people; bots that fill it are ignored. */}
                  <div className="hidden" aria-hidden="true">
                    <label>
                      Leave this empty
                      <input
                        name="company-website"
                        tabIndex={-1}
                        autoComplete="off"
                        value={honeypot}
                        onChange={(e) => setHoneypot(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field id={fid("name")} label="Name" error={errors.name}>
                      <Input
                        id={fid("name")}
                        name="name"
                        autoComplete="name"
                        value={values.name}
                        onChange={(e) => set("name", e.target.value)}
                        aria-invalid={!!errors.name}
                        aria-describedby={describedBy("name")}
                      />
                    </Field>
                    <Field id={fid("email")} label="Work email" error={errors.email}>
                      <Input
                        id={fid("email")}
                        name="email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        value={values.email}
                        onChange={(e) => set("email", e.target.value)}
                        aria-invalid={!!errors.email}
                        aria-describedby={describedBy("email")}
                      />
                    </Field>
                  </div>

                  <Field id={fid("company")} label="Company" optional>
                    <Input
                      id={fid("company")}
                      name="company"
                      autoComplete="organization"
                      value={values.company}
                      onChange={(e) => set("company", e.target.value)}
                    />
                  </Field>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field id={fid("teamSize")} label="Engineering team size" error={errors.teamSize}>
                      <select
                        id={fid("teamSize")}
                        name="teamSize"
                        className={selectClass}
                        value={values.teamSize}
                        onChange={(e) => set("teamSize", e.target.value)}
                        aria-invalid={!!errors.teamSize}
                        aria-describedby={describedBy("teamSize")}
                      >
                        <option value="">Choose…</option>
                        {TEAM_SIZES.map((v) => <option key={v} value={v}>{v} developers</option>)}
                      </select>
                    </Field>
                    <Field id={fid("cloud")} label="Preferred cloud" optional>
                      <select
                        id={fid("cloud")}
                        name="cloud"
                        className={selectClass}
                        value={values.cloud}
                        onChange={(e) => set("cloud", e.target.value)}
                      >
                        <option value="">Choose…</option>
                        {CLOUDS.map((v) => <option key={v} value={v}>{v}</option>)}
                      </select>
                    </Field>
                  </div>

                  <Field id={fid("timeline")} label="When would you start?" optional>
                    <select
                      id={fid("timeline")}
                      name="timeline"
                      className={selectClass}
                      value={values.timeline}
                      onChange={(e) => set("timeline", e.target.value)}
                    >
                      <option value="">Choose…</option>
                      {TIMELINES.map((v) => <option key={v} value={v}>{v}</option>)}
                    </select>
                  </Field>

                  <Field id={fid("notes")} label="What would you use it for?" optional hint="A sentence is plenty.">
                    <Textarea
                      id={fid("notes")}
                      name="notes"
                      rows={3}
                      maxLength={1000}
                      value={values.notes}
                      onChange={(e) => set("notes", e.target.value)}
                      aria-describedby={describedBy("notes", true)}
                    />
                  </Field>

                  <div className="space-y-1.5">
                    <label htmlFor={fid("consent")} className="flex items-start gap-3 text-sm leading-relaxed text-muted-foreground cursor-pointer">
                      <input
                        id={fid("consent")}
                        name="consent"
                        type="checkbox"
                        checked={values.consent}
                        onChange={(e) => set("consent", e.target.checked)}
                        aria-invalid={!!errors.consent}
                        aria-describedby={describedBy("consent")}
                        className={cn("mt-0.5 h-4 w-4 shrink-0 rounded border-input accent-[hsl(var(--primary))]", focusRing)}
                      />
                      <span>
                        Email me when Adhar Cloud opens. We use your details only for this, and you can ask us to
                        delete them at any time. See our{" "}
                        <Link to="/privacy" className={cn("rounded-sm text-foreground underline underline-offset-4", focusRing)}>
                          privacy policy
                        </Link>
                        .
                      </span>
                    </label>
                    {errors.consent && (
                      <p id={`${fid("consent")}-error`} className="pl-7 text-[13px] text-destructive">{errors.consent}</p>
                    )}
                  </div>

                  {status === "failed" && (
                    <div
                      id={`${id}-failed`}
                      ref={statusRef}
                      tabIndex={-1}
                      role="alert"
                      className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-foreground outline-none"
                    >
                      <p className="font-medium">We could not save your details.</p>
                      <p className="mt-1 text-muted-foreground">
                        Please try again, or{" "}
                        <a href={fallbackMail} className={cn("rounded-sm text-foreground underline underline-offset-4", focusRing)}>
                          send them by email
                        </a>{" "}
                        instead.
                      </p>
                    </div>
                  )}

                  <button type="submit" disabled={status === "sending"} className={cn(btnPrimary, "w-full disabled:opacity-70 disabled:cursor-wait")}>
                    {status === "sending" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        <span>Joining…</span>
                      </>
                    ) : (
                      <>
                        <span>Join the waitlist</span>
                        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                      </>
                    )}
                  </button>

                  <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                    No spam. One email when it is ready.
                  </p>
                </form>
              )}
            </div>
          </div>
        </section>

        <section className="container-padding pb-20">
          <div className="max-width-content rounded-2xl border border-border/70 bg-card p-6 sm:p-8 flex flex-col sm:flex-row gap-4 sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-foreground">Rolling Adhar out across a larger organisation?</h2>
              <p className="mt-1 text-sm text-muted-foreground">Tell us what you are planning and we will talk it through.</p>
            </div>
            <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Adopting Adhar")}`} className={cn(btnSecondary, "shrink-0")}>
              <Mail className="h-4 w-4" aria-hidden />
              <span>Email us</span>
            </a>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default Waitlist;
