
import React, { useState, useEffect, useRef } from 'react';
import TerminalHeader from './terminal/TerminalHeader';
import TerminalContent, { WORDMARK, type Block, type Line, type Seg } from './terminal/TerminalContent';

// A session replayed from the CLI's own renderers at v0.1.108: the wordmark
// banner, run header, stage checklist, ready panel, status boxes, credentials
// table and sign-off are laid out and coloured the way cmd/helpers draws them
// on a dark terminal. `adhar help` is the installed CLI's own text (v0.1.109).
// `adhar get status` stops after Cluster Resources (the
// conditions, packages and URL sections that follow are left out). The
// timings, counts, host and passwords are illustrative — no password here was
// ever real.

const TYPE_MS = 45; // per character
const ENTER_MS = 350; // between the command and its first output
const LINE_MS = 40; // printed lines stream at this pace
const HEAD_MS = 700; // the banner and run header sit alone this long
const HOLD_MS = 3400; // a finished command stays on screen this long
const FRAME_MS = 80; // spinner frame
const SPINNER = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';

// The CLI's palette (branding.go, styles.go, table.go), dark-terminal values.
const C = {
  banner: WORDMARK, // drawn cell by cell, blue to purple
  gray: 'text-[#94A3B8]',
  blue: 'text-[#3B82F6]',
  blueBold: 'font-bold text-[#3B82F6]',
  purpleBold: 'font-bold text-[#8B5CF6]',
  ok: 'font-bold text-[#10B981]',
  title: 'font-bold text-[#8957e5]',
  muted: 'italic text-[#8957e5]',
  info: 'italic text-[#00b4ff]',
  highlight: 'font-bold text-[#ffab70]',
  link: 'text-[#3B82F6] underline underline-offset-2',
  signOff: 'italic text-[#3fb950]',
  heart: 'text-[#ff5c73]',
  border: 'text-[#58a6ff]',
  readyBorder: 'text-[#636FF6]',
  th: 'font-bold text-[#94a3b8]',
  rule: 'text-[#334155]',
  cmd: 'font-bold text-[#58a6ff]',
  desc: 'text-[#8b949e]',
  faint: 'text-[#484f58]',
  green: 'text-[#3fb950]',
};

const BLANK: Line = [];
const cells = (s: string) => [...s].length;
const lineWidth = (l: Line) => l.reduce((n, [text]) => n + cells(text), 0);

/** The CLI's elapsed format: 4s, 5m52s. */
const fmt = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`);

/** A rounded lipgloss box in the CLI's two-cell gutter; `inner` counts the padding. */
function box(rows: Line[], inner: number, border: string, padX: number, padY = 0): Line[] {
  const edge = (l: string, r: string): Line => [[`  ${l}${'─'.repeat(inner)}${r}`, border]];
  const row = (r: Line): Line => [
    ['  │', border],
    [' '.repeat(padX)],
    ...r,
    [' '.repeat(Math.max(0, inner - padX - lineWidth(r)))],
    ['│', border],
  ];
  const pad = Array.from({ length: padY }, () => row([]));
  return [edge('╭', '╮'), ...pad, ...rows.map(row), ...pad, edge('╰', '╯')];
}

/** helpers.BorderStyle: padding 1, a blank line above and below. */
const panel = (rows: Line[], width: number): Line[] => [BLANK, ...box(rows, width, C.border, 1, 1), BLANK];

const plain = (rows: string[]): Line[] => rows.map((r) => [[r] as Seg]);

/**
 * helpers.Table: columns sized to their content, two spaces apart, numeric
 * columns right-aligned, a full-width rule under the header. With a budget the
 * widest column shrinks and long cells end in "..."; without one the table is
 * nested and unbounded (nothing is shortened, the panel supplies the gutter).
 */
function table(headers: string[], rows: string[][], budget?: number): { lines: Line[]; width: number } {
  const widths = headers.map((h, c) => Math.max(cells(h), ...rows.map((r) => cells(r[c]))));
  let total = widths.reduce((n, w) => n + w, 0) + 2 * (widths.length - 1);
  if (budget !== undefined) {
    while (total > budget - 2) {
      const widest = Math.max(...widths);
      if (widest <= 12) break;
      widths[widths.indexOf(widest)]--;
      total--;
    }
  }
  const numeric = headers.map((_, c) => rows.every((r) => /^\d[\d./%:+-]*$/.test(r[c])));
  const indent = budget === undefined ? '' : '  ';
  const render = (r: string[]) =>
    indent +
    r
      .map((cell, c) => {
        const v = cells(cell) > widths[c] ? `${[...cell].slice(0, widths[c] - 3).join('')}...` : cell;
        return numeric[c] ? v.padStart(widths[c]) : v.padEnd(widths[c]);
      })
      .join('  ')
      .trimEnd();
  return {
    lines: [[[render(headers), C.th]], [[indent + '─'.repeat(total), C.rule]], ...plain(rows.map(render))],
    width: total + indent.length,
  };
}

// Printed around every command: the gradient wordmark, then the sign-off.
const LETTERS: Record<string, string[]> = {
  A: [' █████╗ ', '██╔══██╗', '███████║', '██║  ██║', '╚═╝  ╚═╝'],
  D: ['██████╗ ', '██╔══██╗', '██║  ██║', '██████╔╝', '╚═════╝ '],
  H: ['██╗  ██╗', '███████║', '██╔══██║', '██║  ██║', '╚═╝  ╚═╝'],
  R: ['██████╗ ', '██╔══██╗', '██████╔╝', '██╔══██╗', '╚═╝  ╚═╝'],
};
const BANNER: Line[] = [
  BLANK,
  ...[0, 1, 2, 3, 4].map((r): Line => [[`  ${[...'ADHAR'].map((ch) => LETTERS[ch][r]).join('   ')}`, C.banner]]),
  [['  O P E N  C L O U D-N A T I V E  F O U N D A T I O N', C.gray]],
  BLANK,
];
const FOOTER: Line[] = [
  BLANK,
  [['  Adhar • Built with ', C.signOff], ['❤️', C.heart], [' for developers!', C.signOff]],
  BLANK,
];

// `adhar help`: the root help, as cmd/helptext.go lays it out. It prints its
// own banner and sign-off, and the same persona groups, flags and examples.
const HELP_GROUPS: [icon: string, name: string, subtitle: string, commands: [string, string][]][] = [
  ['▸‍⎔', 'DEVELOP', 'build, ship & self-serve resources', [
    ['ai', "⎔ Ask, investigate and act through the platform's own AI data plane"],
    ['application', 'Manage the application development lifecycle'],
    ['batch', "Run and operate the platform's batch jobs"],
    ['bucket', 'Self-service S3 object storage for your applications'],
    ['cache', 'Self-service in-memory cache (Valkey/Redis) for your applications'],
    ['database', 'Database management and operations'],
    ['environment', 'Manage platform environments'],
    ['function', 'Create and manage serverless Functions on the platform'],
    ['gitops', 'Manage GitOps operations and ArgoCD'],
    ['organisation', 'Create and inspect organisations (Organisation → Team → Project → Application)'],
    ['pipeline', 'Manage CI/CD pipelines'],
    ['project', 'Manage Adhar projects (Organisation → Team → Project → Application)'],
    ['release', "Promote an application's build into an environment (a Kargo promotion, as an object)"],
    ['repo', 'Self-service code repositories (Gitea + CI + image registry)'],
    ['routes', 'Inspect and manage Services, endpoints and ingress routes'],
    ['storage', 'Manage storage and volumes'],
    ['team', 'Create and inspect teams inside an organisation'],
    ['workflow', 'Run, watch and operate Argo Workflows runs, templates and schedules'],
  ]],
  ['▸', 'OBSERVE', 'health, logs, metrics & traces', [
    ['events', 'Read the platform event stream'],
    ['get', 'Get information about Adhar platform resources'],
    ['health', 'Check platform health and status'],
    ['logs', 'View platform logs and events'],
    ['metrics', 'Manage metrics and monitoring'],
    ['network', 'Network diagnostics and management'],
    ['traces', 'Manage distributed tracing'],
  ]],
  ['⎔', 'OPERATE', 'day-2 operations', [
    ['backup', 'Manage platform backups'],
    ['cluster', 'Manage Kubernetes clusters'],
    ['gameday', 'Plan, run and review game days (chaos experiments with a hypothesis)'],
    ['restore', 'Restore platform from Velero backups'],
    ['scale', 'Manage resource scaling and optimization'],
    ['upgrade', '→ Upgrade the platform: converge foundation, review stack diff, sync'],
  ]],
  ['⛨', 'ADMINISTER', 'platform lifecycle & governance', [
    ['auth', 'Manage authentication and authorization'],
    ['compliance', "Control posture from the platform's policy reports"],
    ['config', 'Manage Adhar platform configuration'],
    ['controller', '⎔ Run the platform controller manager (adhar-controlplane mode)'],
    ['cost', 'What the platform is spending, per namespace and team'],
    ['down', 'Tears down an Adhar environment and cleans up its resources'],
    ['fleet', 'Operate every registered workload cluster as one fleet'],
    ['policy', 'Manage platform policies'],
    ['secrets', 'Manage secrets and sensitive data'],
    ['security', 'Security scanning and management'],
    ['stack', "▣ Manage the platform's own packages — list, enable, disable, sync"],
    ['up', '▣ Launch Adhar Internal Developer Platform'],
    ['webhook', 'Manage webhooks and integrations'],
  ]],
  ['▸', 'UTILITIES', 'tooling', [
    ['completion', 'Generate the autocompletion script for the specified shell'],
    ['dev', 'Run your working tree on the cluster and re-sync on every save'],
    ['help', 'Get help on any command'],
    ['push', 'Create the Deployment and Service for a service built by app-ci'],
    ['version', 'Print the version information of Adhar'],
  ]],
];

const label = (text: string): Line => [[`  ${text}`, C.highlight]];

const HELP: Line[] = [
  ...BANNER,
  [['  The Open Foundation for your Internal Developer Platform', C.info]],
  BLANK,
  ...[
    'Adhar turns an empty cloud account or laptop into a complete,',
    'production-grade internal developer platform with one command. It provisions',
    'the cluster and then assembles 92 curated CNCF and open-source packages —',
    'GitOps delivery, CI, observability, security, data and AI — into a single',
    'coherent whole behind one sign-on and one gateway. Everything is declarative',
    'and reconciled from Git, so what is running is always what is committed. The',
    'same commands work locally on Kind and on AWS, Azure, GCP, DigitalOcean and',
    'Civo.',
  ].map((l): Line => [[`  ${l}`, C.desc]]),
  BLANK,
  label('USAGE'),
  [['    adhar <command> [flags]', C.green]],
  BLANK,
  ...HELP_GROUPS.flatMap(([icon, name, subtitle, commands]): Line[] => [
    [[`  ${icon}  `], [name, C.title], ['   '], [subtitle, C.desc]],
    ...commands.map(([cmd, short]): Line => [['    '], ['▸', C.desc], [' '], [cmd.padEnd(12), C.cmd], ['   '], [short, C.desc]]),
    BLANK,
  ]),
  label('GLOBAL FLAGS'),
  ...[
    '      --colored-logs[=true|false]   Enable colored output in logs (default true)',
    '      --debug[=true|false]          Enable debug mode',
    '  -h, --help[=true|false]           help for adhar',
    '      --kubeconfig string           Path to the kubeconfig file to use for Platform requests',
    '      --log-level string            Set the log level (debug, info, warn, error, fatal) (default "info")',
    '      --no-color[=true|false]       Disable color output',
    '      --no-footer[=true|false]      Hide the Adhar Platform footer',
    '      --no-header[=true|false]      Hide the Adhar Platform header',
    '      --theme string                Theme for markdown rendering (auto, dark, light) (default "auto")',
    '  -v, --verbose[=true|false]        Enable verbose output',
  ].map((l): Line => [[`  ${l}`, C.desc]]),
  BLANK,
  label('EXAMPLES'),
  ...[
    '# Launch a complete local platform in minutes',
    'adhar up',
    '',
    "# Preview what 'up' would do, without changing anything",
    'adhar up --dry-run',
    '',
    '# Check platform health and grab credentials',
    'adhar get status',
    'adhar get secrets -p argocd',
    '',
    '# Tear the local platform down',
    'adhar down',
  ].map((l): Line => (l ? [[`    ${l}`, l.startsWith('#') ? C.faint : C.green]] : BLANK)),
  BLANK,
  label('NEXT STEPS'),
  ...[
    ['adhar up', 'to launch a local platform'],
    ['adhar <command> --help', 'for details on any command'],
    ['adhar version', 'for build information'],
  ].map(([cmd, desc]): Line => [['    '], ['→', C.green], [' Run '], [cmd, C.cmd], [' '], [desc, C.desc]]),
  ...FOOTER,
];

// `adhar up -f gcp-config.yaml`: the run header, the shared-cluster note, then
// each stage's live detail, its reported time, and how long the replay spends
// on it.
const UP_HEAD: Line[] = [
  ...BANNER,
  BLANK,
  ...box(
    [
      [['mode     ', C.muted], ['production', C.info]],
      [['config   ', C.muted], ['gcp-config.yaml', C.info]],
      [['env      ', C.muted], ['all environments', C.info]],
    ],
    74,
    C.gray,
    2,
  ),
  BLANK,
  [['  '], ['▸', C.info], [' Building ONE cluster; dev, prod, test environments as namespaces on it.']],
  [['    To give an environment its own cluster, set `isolation: cluster` in configuration.']],
  BLANK,
];

const STAGES = [
  { label: 'Preflight', detail: 'credentials, quota and API access', secs: 4, ms: 600 },
  { label: 'Cloud cluster', detail: 'adhar · gcp · us-central1 — creating machines, this takes a few minutes', secs: 352, ms: 2400 },
  { label: 'Kubeconfig & TLS', detail: 'context, certificates, edge DNS', secs: 47, ms: 700 },
  { label: 'Cilium & Gateway', detail: 'eBPF data path', secs: 78, ms: 900 },
  { label: 'ArgoCD', detail: 'GitOps engine', secs: 65, ms: 800 },
  { label: 'Gitea', detail: 'adhar-controlplane Git server', secs: 58, ms: 700 },
  { label: 'GitOps repos', detail: 'packages, environments', secs: 21, ms: 500 },
  { label: 'Crossplane', detail: 'control plane + providers', secs: 94, ms: 900 },
  // This stage counts apps up instead of a fixed detail.
  { label: 'GitOps sync - platform stack', detail: '', secs: 171, ms: 2600 },
  { label: 'Models node', detail: 'CPU · 0/1 node(s) Ready — CPU · n2-highmem-8 (8 vCPU / 64 GiB) — placement: cpu', secs: 72, ms: 900 },
];
const APPS = 75;
const TRACK_MS = STAGES.reduce((n, s) => n + s.ms, 0);
const TOTAL_SECS = STAGES.reduce((n, s) => n + s.secs, 0) + 3;

const HOST = 'cloud.example.com';
const UP_TAIL: Line[] = [
  [['  '], ['✓', C.ok], ['  '], ['Platform ready', C.blueBold]],
  BLANK,
  ...(() => {
    const rows = ['Console', 'ArgoCD', 'Gitea', 'Keycloak', 'Grafana', 'Headlamp', 'Hubble'].map(
      (name): Line => [[name.padEnd(8), C.purpleBold], ['   '], [`https://${name.toLowerCase()}.${HOST}`, C.link]],
    );
    return box(rows, Math.max(...rows.map(lineWidth)) + 4, C.readyBorder, 2);
  })(),
  BLANK,
  [['  Next Steps:', C.title]],
  ...[
    ['adhar get secrets', 'view service credentials'],
    ['adhar get status', 'check platform health'],
    ['kubectl config use-context adhar', 'point kubectl at this cluster'],
    ['adhar down -f <config> --env <env>', 'tear the environment down'],
  ].map(([cmd, purpose]): Line => [['  → Run '], [cmd, C.highlight], [` to ${purpose}`]]),
  BLANK,
  ...FOOTER,
];

function upOutput(t: number): Line[] {
  if (t < HEAD_MS) return UP_HEAD;
  t -= HEAD_MS;
  let start = 0;
  let secs = 0;
  const stages = STAGES.map((s): Line => {
    const begin = start;
    start += s.ms;
    if (t >= start) {
      secs += s.secs;
      return [['  '], ['✓', C.ok], ['  '], [s.label, C.blue], ['  '], [fmt(s.secs), C.gray]];
    }
    if (t >= begin) {
      const f = (t - begin) / s.ms;
      secs += f * s.secs;
      const detail = s.detail || `${Math.round(9 + f * (APPS - 9))}/${APPS} apps Synced + Healthy`;
      return [['  '], [SPINNER[Math.floor(t / FRAME_MS) % SPINNER.length], C.purpleBold], ['  '], [s.label, C.blueBold], ['  '], [detail, C.gray]];
    }
    return [['  '], ['○', C.gray], ['  '], [s.label, C.gray]];
  });
  const done = t >= TRACK_MS;
  const elapsed = done ? TOTAL_SECS : Math.floor(secs + (3 * t) / TRACK_MS);
  const lines: Line[] = [
    ...UP_HEAD,
    BLANK,
    [['  '], ['Provisioning Adhar Platform', C.blueBold], ['  '], [fmt(elapsed), C.gray]],
    ...stages,
  ];
  if (done) lines.push(...UP_TAIL.slice(0, Math.floor((t - TRACK_MS) / LINE_MS) + 1));
  return lines;
}

// `adhar get status`: the overview box, Core Services and Cluster Resources.
const STATUS: Line[] = [
  ...BANNER,
  ...plain([
    '  [2027-01-01T10:42:17.904Z] INFO: ▣ Retrieving platform status...',
    '  [2027-01-01T10:42:19.311Z] INFO: ▣ Platform Status Overview',
  ]),
  ...panel(
    plain(['⎔ Overall Status: ● Healthy', '● Health Score: 100/100', '◌ Platform Uptime: 26m', '▸ Last Updated: 10:42:18 UTC']),
    80,
  ),
  BLANK,
  [['  ▸ Core Services', C.title]],
  ...panel(
    table(
      ['SERVICE', 'STATUS', 'REPLICAS', 'VERSION'],
      [
        ['▣ ArgoCD', '● Healthy', '1/1', 'v3.6.7'],
        ['▣ Gitea', '● Healthy', '1/1', '28.4.0'],
        ['⇄ Cilium Gateway', '● Healthy', '4/4', 'v1.39.6-1794557904-dee711ff0e84b106edd0abcdd71961af1b870359'],
        ['⇄ Cilium', '● Healthy', '4/4', 'v1.20.5'],
        ['⎔ Crossplane', '● Healthy', '1/1', 'v2.5.0'],
      ],
      76,
    ).lines,
    80,
  ),
  BLANK,
  [['  ▣ Cluster Resources', C.title]],
  ...panel(
    plain([
      '⎔ Nodes: 4 ready, 4 total',
      '⎔ Workloads: 96 deployments, 221 pods (214 running)',
      '▣ Resources: 14 namespaces, 187 services, 342 secrets',
      '▥ Storage: 23 persistent volumes',
      '⇄ Network: 412 service endpoints, 1 load balancers',
    ]),
    80,
  ),
  ...FOOTER,
];

// `adhar get secrets`: the essential providers' credentials in the shared
// table, nested in the CLI's bordered panel.
const SECRETS: Line[] = (() => {
  const t = table(
    ['SERVICE', 'USERNAME', 'PASSWORD'],
    [
      ['⛨ ArgoCD', 'admin', 'Xk2vR9pLmQ4tN7wE'],
      ['⛨ Gitea', 'gitea_admin', 'c7Hq2mW9zR4vKp8T'],
      ['⛨ Keycloak (admin)', 'adhar-admin', 'Rb4nV8sQ2kLw7Zx3'],
      ['⛨ Keycloak user1 (admin)', 'user1@noreply.com', 'Tm6pE2vN9qYc4Hs8'],
      ['⛨ Keycloak user2 (developer)', 'user2@noreply.com', 'Jw3kD8rF5xLz2Bn7'],
    ],
  );
  return [
    ...BANNER,
    ...plain([
      '  [2027-01-01T10:43:05.218Z] INFO: Retrieving platform secrets...',
      '  [2027-01-01T10:43:05.734Z] INFO: Found 5 credential(s) for platform',
    ]),
    BLANK,
    ...panel(t.lines, t.width + 4),
    BLANK,
    ...FOOTER,
  ];
})();

const streamed = (lines: Line[]) => (t: number) => lines.slice(0, Math.max(0, Math.floor(t / LINE_MS) + 1));

const SCRIPT = [
  { command: 'adhar help', runMs: HELP.length * LINE_MS, output: streamed(HELP) },
  { command: 'adhar up -f gcp-config.yaml', runMs: HEAD_MS + TRACK_MS + UP_TAIL.length * LINE_MS, output: upOutput },
  { command: 'adhar get status', runMs: STATUS.length * LINE_MS, output: streamed(STATUS) },
  { command: 'adhar get secrets', runMs: SECRETS.length * LINE_MS, output: streamed(SECRETS) },
].map((s) => ({ ...s, typeMs: s.command.length * TYPE_MS + ENTER_MS }));

// When each command starts, and when the whole session loops.
const STARTS = SCRIPT.map((_, i) => SCRIPT.slice(0, i).reduce((n, s) => n + s.typeMs + s.runMs + HOLD_MS, 0));
const SESSION_MS = STARTS[STARTS.length - 1] + SCRIPT[SCRIPT.length - 1].typeMs + SCRIPT[SCRIPT.length - 1].runMs + HOLD_MS;
const COMMANDS = SCRIPT.map((s) => s.command);

/** Everything on screen at time `t` into the session. */
function frame(t: number): { blocks: Block[]; idle: boolean; active: number } {
  const blocks: Block[] = [];
  let idle = false;
  let active = 0;
  SCRIPT.forEach((s, i) => {
    if (t < STARTS[i]) return;
    const since = t - STARTS[i];
    const running = since - s.typeMs;
    blocks.push({
      command: s.command,
      typed: Math.min(s.command.length, Math.floor(since / TYPE_MS)),
      lines: running >= 0 ? s.output(Math.min(running, s.runMs)) : [],
    });
    idle = running > s.runMs; // finished: a fresh prompt waits
    active = i;
  });
  return { blocks, idle, active };
}

const TerminalDemo = () => {
  const [reducedMotion] = useState(
    () => typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
  );
  // Reduced motion: the finished session, still.
  const [clock, setClock] = useState(() => (reducedMotion ? SESSION_MS - 1 : 0));
  // Without IntersectionObserver, just animate.
  const [onScreen, setOnScreen] = useState(() => typeof IntersectionObserver === 'undefined');
  const ref = useRef<HTMLDivElement>(null);

  // Only animate while the terminal is visible.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reducedMotion || !onScreen) return;
    const id = setInterval(() => setClock((c) => (c + FRAME_MS) % SESSION_MS), FRAME_MS);
    return () => clearInterval(id);
  }, [onScreen, reducedMotion]);

  const { blocks, idle, active } = frame(clock);

  // Replay a command from its first keystroke; with reduced motion, show it finished.
  const jump = (i: number) =>
    setClock(reducedMotion ? STARTS[i] + SCRIPT[i].typeMs + SCRIPT[i].runMs + HOLD_MS - 1 : STARTS[i]);

  return (
    <div ref={ref} className="relative isolate mx-auto max-w-4xl">
      <div aria-hidden className="absolute -inset-x-6 -inset-y-4 -z-10 rounded-[2.5rem] bg-[linear-gradient(90deg,#3B82F6,#8B5CF6)] opacity-20 blur-3xl" />
      <div className="overflow-hidden rounded-2xl bg-[#0b0d12] ring-1 ring-black/10 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.45)] dark:ring-white/10">
        <TerminalHeader commands={COMMANDS} active={active} onSelect={jump} />
        <TerminalContent
          blocks={blocks}
          idle={idle}
          label="Terminal demo: adhar help prints the Adhar banner and lists every command by persona (develop, observe, operate, administer, utilities) with the global flags and examples; adhar up -f gcp-config.yaml works through its provisioning checklist on Google Cloud, from preflight to the GitOps sync of 75 platform apps and the models node, then lists the platform URLs and next steps; adhar get status reports the platform healthy with its core services and cluster resources; adhar get secrets lists the admin credentials for ArgoCD, Gitea and Keycloak."
        />
      </div>
    </div>
  );
};

export default TerminalDemo;
