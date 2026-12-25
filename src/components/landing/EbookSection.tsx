import React from "react";
import { Download, BookOpen, FileText, Layers, Clock } from "lucide-react";
import { btnPrimary, btnSecondary } from "./styles";

/** The ebook in /public. Also linked from the hero (HeroCTA). */
export const EBOOK_URL = "/Practical_Platform_Engineering_with_ADHAR.pdf";
const EBOOK_TITLE = "Practical Platform Engineering with ADHAR";

// The book's four parts, as printed in its table of contents.
const parts = [
  { part: "Part One", title: "Foundations", chapters: "Why platforms exist, what Adhar changes, zero to running, the 6 D's" },
  { part: "Part Two", title: "The Paved Road", chapters: "Golden paths, GitOps and promotion, self-service infrastructure, secure by default" },
  { part: "Part Three", title: "Every Kind of Work", chapters: "Functions and batch jobs, workflows that can wait, your own models, agents with guardrails" },
  { part: "Part Four", title: "Any Cloud, Every Day", chapters: "Any cloud, one platform; see and decide; running it for real" },
];

const facts = [
  { icon: Layers, label: "16 chapters" },
  { icon: FileText, label: "102 pages" },
  { icon: Clock, label: "First edition, 2027" },
];

const EbookSection = () => (
  <section id="ebook" aria-labelledby="ebook-heading" className="relative section-padding container-padding bg-muted/30 overflow-hidden">
    <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-border to-transparent" />

    <div className="max-width-content">
      <div className="relative isolate overflow-hidden rounded-3xl border border-border/70 bg-card shadow-[var(--shadow-sm)]">
        <div className="absolute inset-0 bg-grid opacity-30 dark:opacity-20" aria-hidden />
        <div
          className="absolute -left-40 top-1/2 -translate-y-1/2 h-[520px] w-[520px] rounded-full blur-3xl opacity-40"
          style={{ background: "radial-gradient(closest-side, hsl(var(--primary) / 0.35), transparent)" }}
          aria-hidden
        />

        <div className="relative grid items-center gap-10 px-6 py-12 sm:px-10 sm:py-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14 lg:px-14 lg:py-16">
          {/* The cover, standing like a printed book */}
          <div className="flex justify-center [perspective:1600px]">
            <a
              href={EBOOK_URL}
              download
              aria-label={`Download ${EBOOK_TITLE} (PDF)`}
              className="group relative block w-[min(280px,70vw)] rounded-r-lg rounded-l-sm transition-transform duration-500 ease-out [transform:rotateY(-14deg)_rotateX(3deg)] hover:[transform:rotateY(-6deg)_rotateX(1deg)_translateY(-6px)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card motion-reduce:transition-none motion-reduce:[transform:none]"
            >
              <img
                src="/ebook-cover.jpg"
                alt={`Cover of ${EBOOK_TITLE} by Tapas Jena`}
                width={719}
                height={1080}
                loading="lazy"
                decoding="async"
                className="block h-auto w-full rounded-r-lg rounded-l-sm shadow-[0_30px_60px_-20px_rgba(15,23,42,0.55),0_12px_24px_-12px_rgba(15,23,42,0.45)]"
              />
              {/* Spine highlight and page edge */}
              <span className="pointer-events-none absolute inset-y-0 left-0 w-3 rounded-l-sm bg-gradient-to-r from-white/25 via-white/5 to-transparent" aria-hidden />
              <span className="pointer-events-none absolute inset-0 rounded-r-lg rounded-l-sm ring-1 ring-inset ring-white/10" aria-hidden />
            </a>
          </div>

          <div className="text-center lg:text-left">
            <span className="eyebrow mb-5">Free ebook</span>

            <h2 id="ebook-heading" className="mt-5 text-3xl md:text-4xl font-semibold tracking-tight text-foreground text-balance">
              Practical Platform Engineering
              <span className="text-muted-foreground"> with ADHAR</span>
            </h2>

            <p className="mt-5 text-base sm:text-lg leading-relaxed text-muted-foreground text-pretty">
              The ideas that make a platform worth using, and the same ideas working in Adhar, with commands you can
              run on your own machine. Written for engineers who build platforms for other engineers, and for the
              people who lead them.
            </p>

            <ul className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-muted-foreground lg:justify-start">
              {facts.map(({ icon: Icon, label }) => (
                <li key={label} className="inline-flex items-center gap-1.5">
                  <Icon className="h-4 w-4 text-primary" aria-hidden />
                  {label}
                </li>
              ))}
            </ul>

            <ol className="mt-8 grid gap-px overflow-hidden rounded-2xl border border-border/60 bg-border/50 text-left sm:grid-cols-2">
              {parts.map((p) => (
                <li key={p.part} className="bg-card/80 px-5 py-4 backdrop-blur-sm">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-primary">{p.part}</span>
                  <span className="mt-1 block font-semibold tracking-tight text-foreground">{p.title}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{p.chapters}</span>
                </li>
              ))}
            </ol>

            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start">
              <a href={EBOOK_URL} download className={`${btnPrimary} w-full sm:w-auto`}>
                <Download className="h-4 w-4 transition-transform duration-300 group-hover:translate-y-0.5" aria-hidden />
                <span>Download the ebook</span>
              </a>
              <a href={EBOOK_URL} target="_blank" rel="noopener noreferrer" className={`${btnSecondary} w-full sm:w-auto`}>
                <BookOpen className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" aria-hidden />
                <span>Read in the browser</span>
              </a>
            </div>

            <p className="mt-4 text-xs text-muted-foreground">PDF, 12 MB. No sign-up, no email.</p>
          </div>
        </div>
      </div>
    </div>
  </section>
);

export default EbookSection;
