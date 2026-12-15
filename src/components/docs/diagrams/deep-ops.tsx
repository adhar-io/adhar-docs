import type { ComponentType } from "react";
import { Box, Caption, C, Flow, Frame, GroupBox, Ladder, Pipeline, SANS, Split, Stack } from "@/components/docs/diagram-kit";
/** Diagrams owned by the deep-ops pages. Every key is prefixed "do-". */

/* ------------------------------------------------------------------ *
 * Production — the three topologies, side by side.
 * Irregular (nested clusters), so laid out by hand.
 * ------------------------------------------------------------------ */

function Topologies() {
  return (
    <Frame width={960} height={322}
      label="Three topologies. T1: one Kind node on a laptop, the manager runs inside the CLI. T2: one cloud cluster runs the platform and the workloads behind a cloud load balancer. T3: a management cluster provisions and deploys to separate workload clusters.">
      {/* T1 */}
      <GroupBox x={8} y={8} w={280} h={262} label="T1 · Local (Kind)" />
      <Box x={28} y={48} w={240} h={70} title="Kind node"
        lines={["foundation + local core", "local-CA TLS"]} />
      <line x1={148} y1={122} x2={148} y2={146} stroke={C.strong} strokeWidth={1.5}
        markerEnd="url(#dk-arrow)" />
      <Box x={28} y={150} w={240} h={58} title="adhar up" tone="muted"
        lines={["manager runs in the CLI,", "exits when apps converge"]} />
      <Caption x={148} y={240} anchor="middle">evaluate · develop · CI</Caption>

      {/* arrow T1 -> T2 */}
      <line x1={292} y1={139} x2={330} y2={139} stroke={C.strong} strokeWidth={1.5}
        markerEnd="url(#dk-arrow)" />

      {/* T2 */}
      <GroupBox x={334} y={8} w={300} h={262} label="T2 · Single production cluster" />
      <Box x={354} y={46} w={260} h={56} title="cloud LB → Gateway"
        lines={["external-dns · wildcard TLS"]} />
      <line x1={484} y1={106} x2={484} y2={130} stroke={C.strong} strokeWidth={1.5}
        markerEnd="url(#dk-arrow)" />
      <Box x={354} y={134} w={260} h={84} title="one cluster" tone="primary"
        lines={["platform + workloads", "in-cluster controller manager", "enableHAMode: true"]} />
      <Caption x={484} y={246} anchor="middle">one failure domain, one upgrade window</Caption>

      {/* arrow T2 -> T3 */}
      <line x1={638} y1={139} x2={656} y2={139} stroke={C.strong} strokeWidth={1.5}
        markerEnd="url(#dk-arrow)" />

      {/* T3 */}
      <GroupBox x={660} y={8} w={292} h={262} label="T3 · Management + workload" />
      <Box x={680} y={44} w={252} h={74} title="management cluster" tone="primary"
        lines={["Gitea · ArgoCD · Crossplane", "Keycloak · telemetry hub"]} />
      <line x1={738} y1={122} x2={738} y2={166} stroke={C.strong} strokeWidth={1.5}
        markerEnd="url(#dk-arrow)" />
      <line x1={874} y1={122} x2={874} y2={166} stroke={C.strong} strokeWidth={1.5}
        markerEnd="url(#dk-arrow)" />
      <Caption x={806} y={140} anchor="middle">Cluster XR</Caption>
      <Caption x={806} y={153} anchor="middle">+ ApplicationSets</Caption>
      <Box x={680} y={170} w={116} h={56} title="workload" lines={["apps + agents"]} />
      <Box x={816} y={170} w={116} h={56} title="workload" lines={["apps + agents"]} />
      <Caption x={806} y={250} anchor="middle">blast radius per cluster</Caption>

      <Caption x={8} y={300}>
        Promotion between topologies is configuration: the same config file, the same packages, all state in Git.
      </Caption>
    </Frame>
  );
}

/* ------------------------------------------------------------------ *
 * Production — exactly what enableHAMode changes.
 * ------------------------------------------------------------------ */

const HaMode = () => (
  <Split
    width={760}
    label="What enableHAMode changes. Off: single-replica ArgoCD, plain Redis, Gitea on its bundled PostgreSQL, one Crossplane replica, a one-instance Keycloak database. On: ArgoCD application controller times two, server and repo-server autoscaled from two with PodDisruptionBudgets, Redis HA, Gitea's database on a two-instance CNPG cluster, the CNPG operator added to the foundation, two Crossplane replicas, a two-instance Keycloak database."
    caption="Unchanged either way: Gitea runs one replica (behind a PDB in HA), and the control-plane node count."
    left={{
      heading: "enableHAMode: false",
      tone: "muted",
      items: [
        "ArgoCD application controller × 1",
        "ArgoCD server, repo-server × 1, no PDBs",
        "Redis: one pod",
        "Gitea DB: chart-bundled PostgreSQL",
        "CNPG operator: installed later, from the stack",
        "Crossplane × 1",
        "Keycloak DB: one CNPG instance",
      ],
    }}
    right={{
      heading: "enableHAMode: true",
      tone: "primary",
      items: [
        "ArgoCD application controller × 2 + PDB",
        "server, repo-server: HPA 2–5 each + PDBs",
        "redis-ha × 3 + haproxy × 3",
        "Gitea DB: CNPG cluster gitea-db, 2 instances",
        "CNPG operator joins the foundation, first",
        "Crossplane × 2 (install-ha.yaml)",
        "Keycloak DB: keycloak-db, 2 instances",
      ],
    }}
  />
);

/* ------------------------------------------------------------------ *
 * Security — defence in depth, outside in.
 * ------------------------------------------------------------------ */

const DefenceLayers = () => (
  <Stack
    width={780}
    sideLabel="attacker path, outside in"
    label="Defence in depth, outside in: the Gateway edge, identity, admission, network, secrets and runtime detection. Each layer lists what ships switched on and what you must enable."
    caption="Filled = on in the production profile. Outlined = ships, but you switch it on. Workload-to-workload mTLS is not provided."
    layers={[
      { id: "1", name: "Edge — the only public entry", tone: "primary",
        items: "Cilium Gateway · one LoadBalancer · cert-manager TLS · external-dns scoped to one zone" },
      { id: "2", name: "Identity — who is asking", tone: "primary",
        items: "Keycloak OIDC on every UI · rotation on in production · apiserver OIDC is day-2, yours" },
      { id: "3", name: "Admission — what may run", tone: "primary",
        items: "supply-chain Enforce in production · Pod Security policies ship in Audit" },
      { id: "4", name: "Network — who may talk", tone: "muted",
        items: "per-tenant ingress isolation ships · default-deny and WireGuard are yours" },
      { id: "5", name: "Secrets — what they can read", tone: "muted",
        items: "OpenBao + External Secrets ship · KMS auto-unseal, etcd encryption are yours" },
      { id: "6", name: "Runtime — what they did", tone: "plain",
        items: "Falco + Tetragon detect in production — they alert, they do not block" },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Troubleshooting — a triage decision chain.
 * Each check either passes (down) or names the section to read (right).
 * ------------------------------------------------------------------ */

type Check = { q: string; cmd: string; no: string; noDetail: string };

const CHECKS: Check[] = [
  { q: "Right cluster?", cmd: "kubectl config current-context",
    no: "Switch context", noDetail: "or pass --kubeconfig" },
  { q: "API server answers?", cmd: "kubectl cluster-info",
    no: "Management-cluster outage", noDetail: "restart the node, or recover" },
  { q: "Foundation Ready?", cmd: "adhar get status",
    no: "Install and provisioning", noDetail: "re-run adhar up (no --recreate)" },
  { q: "Gateway Programmed?", cmd: "kubectl get gateway adhar-gateway",
    no: "DNS, TLS and reachability", noDetail: "HTTP 000, TLS fails, no URL" },
  { q: "Apps Synced + Healthy?", cmd: "adhar get apps",
    no: "ArgoCD and GitOps", noDetail: "or resource exhaustion" },
  { q: "Crossplane can provision?", cmd: "kubectl get clusterproviderconfigs…",
    no: "Zero ProviderConfigs", noDetail: "get status does not check this" },
];

function Triage() {
  const left = 8;
  const qW = 300;
  const rowH = 50;
  const gapY = 22;
  const aX = 430;
  const aW = 318;
  const top = 30;
  const width = aX + aW + 8;
  const endY = top + CHECKS.length * (rowH + gapY);
  const height = endY + 46 + 30;
  return (
    <Frame width={width} height={height}
      label="Triage decision flow. Check in order: the right cluster, the API server, the foundation, the Gateway, the applications, then Crossplane. The first check that fails names the section to read; if all pass, the platform is healthy and the problem is one application, DNS or the browser.">
      <text x={left} y={16} fontFamily={SANS} fontSize={10} fontWeight={700}
        fill={C.dim} letterSpacing="0.08em">CHECK, IN ORDER</text>
      <text x={aX} y={16} fontFamily={SANS} fontSize={10} fontWeight={700}
        fill={C.dim} letterSpacing="0.08em">FIRST “NO” → READ</text>
      {CHECKS.map((c, i) => {
        const y = top + i * (rowH + gapY);
        return (
          <g key={c.q}>
            <Box x={left} y={y} w={qW} h={rowH} title={c.q} lines={[c.cmd]} titleSize={12.5} />
            <line x1={left + qW + 6} y1={y + rowH / 2} x2={aX - 6} y2={y + rowH / 2}
              stroke={C.primary} strokeWidth={1.5} markerEnd="url(#dk-arrow-primary)" />
            <Caption x={(left + qW + aX) / 2} y={y + rowH / 2 - 8} anchor="middle"
              color={C.primary} weight={600}>no</Caption>
            <Box x={aX} y={y} w={aW} h={rowH} title={c.no} lines={[c.noDetail]}
              tone="muted" titleSize={12.5} />
            <line x1={left + qW / 2} y1={y + rowH + 3} x2={left + qW / 2}
              y2={y + rowH + gapY - 3} stroke={C.strong} strokeWidth={1.5}
              markerEnd="url(#dk-arrow)" />
            <Caption x={left + qW / 2 + 8} y={y + rowH + 15}>yes</Caption>
          </g>
        );
      })}
      <Box x={left} y={endY} w={qW} h={46} title="Platform healthy" tone="primary"
        lines={["look at one app, DNS or the browser"]} titleSize={12.5} />
      <Caption x={left} y={height - 8}>
        Run the checks top to bottom; an early failure explains every later one.
      </Caption>
    </Frame>
  );
}

/* ------------------------------------------------------------------ *
 * Troubleshooting — where bootstrap can stop, and what that looks like.
 * ------------------------------------------------------------------ */

const BootstrapFailures = () => (
  <Ladder
    width={820}
    boxW={238}
    heading={["bootstrap step", "if it stops here, you see"]}
    label="Bootstrap order and its failure signatures: Gateway API CRDs, Cilium, Gateway, CNPG in HA mode only, ArgoCD, Gitea, Crossplane core, seeding the Gitea repositories, applying the ApplicationSet, then the Crossplane control-plane configuration. An early failure blocks every later step."
    caption="Re-running adhar up without --recreate resumes at the first unsatisfied step."
    rungs={[
      { name: "Gateway API CRDs", detail: "foundation", tone: "primary",
        adds: ["failed installing gateway-api-crds: …"] },
      { name: "Cilium", detail: "foundation", tone: "primary",
        adds: ["failed installing cilium: … — and no pod networking until it lands"] },
      { name: "Gateway", detail: "foundation", tone: "primary",
        adds: ["HTTP 000 everywhere; Gateway not Programmed", "CiliumGatewayClassConfig missing → Service fell back to LoadBalancer"] },
      { name: "CNPG", detail: "HA mode only", tone: "muted",
        adds: ["Gitea cannot start: its gitea-db cluster never comes up"] },
      { name: "ArgoCD → Gitea", detail: "foundation", tone: "primary",
        adds: ["failed installing <component>; Gitea not ready / API not responding"] },
      { name: "Crossplane core", detail: "installed early, non-blocking",
        adds: ["CrossplaneReady false, adhar up keeps requeuing"] },
      { name: "Seed Gitea repos", detail: "GitOps phase",
        adds: ["ArgoCD up but empty; the adhar org returns 404"] },
      { name: "ApplicationSet", detail: "GitOps phase",
        adds: ["no Applications; svc/gitea-argocd missing"] },
      { name: "Crossplane config", detail: "after the ApplicationSet",
        adds: ["platform healthy, but zero ClusterProviderConfigs"] },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Roadmap — the phases and their status.
 * ------------------------------------------------------------------ */

const RoadmapPhases = () => (
  <Pipeline
    colW={150}
    label="Roadmap phases and status. Phase 0 local excellence: complete. Phase 1 single-cluster production: complete. Phase 2 multi-cluster platform: complete. Phase 3 developer experience and ecosystem: complete. Phase 4 data and intelligence: complete. Phase 5 enterprise readiness and scale: in progress."
    caption="Each phase builds on the topology before it: T1 → T2 → T3."
    stages={[
      { name: "Phase 0", detail: "Local excellence", guarantee: "complete\nT1", tone: "primary" },
      { name: "Phase 1", detail: "Single-cluster prod", guarantee: "complete\nT2", tone: "primary" },
      { name: "Phase 2", detail: "Multi-cluster", guarantee: "complete\nT3", tone: "primary" },
      { name: "Phase 3", detail: "DevEx & ecosystem", guarantee: "complete", tone: "primary" },
      { name: "Phase 4", detail: "Data & intelligence", guarantee: "complete", tone: "primary" },
      { name: "Phase 5", detail: "Enterprise & scale", guarantee: "in progress", tone: "accent" },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Accessing — the bootstrap credential lifecycle.
 * ------------------------------------------------------------------ */

const CredentialLifecycle = () => (
  <Flow
    label="The bootstrap credential lifecycle: day-0 local admin passwords for Gitea and ArgoCD, then a verified Keycloak SSO login, then the credential-rotation package replaces both passwords and stores break-glass copies in the secrets backend."
    caption="Rotate only after SSO works for a non-admin — otherwise you lock yourself out."
    nodes={[
      { title: "day-0 admins", lines: ["gitea_admin", "ArgoCD admin"], tone: "muted" },
      { title: "SSO verified", lines: ["Keycloak realm adhar", "non-admin sees apps"] },
      { title: "credential-rotation", lines: ["random passwords", "marker Secret"], tone: "primary" },
      { title: "break-glass", lines: ["secret/adhar/", "bootstrap-credentials"], tone: "accent" },
    ]}
    edges={[{ label: "sign in" }, { label: "enable" }, { label: "writes" }]}
  />
);

/* ------------------------------------------------------------------ *
 * Customization — the life of one package change.
 * ------------------------------------------------------------------ */

const PackageChange = () => (
  <Pipeline
    colW={126}
    label="The life of a package change: edit values.yaml, re-render with generate-manifests.sh, review the git diff, preview with adhar upgrade --diff-only, apply with adhar upgrade, and ArgoCD syncs it."
    caption="Every stage before adhar upgrade is local and reversible; the cluster changes only at the last two."
    stages={[
      { name: "values.yaml", detail: "edit", guarantee: "your config\nsurface" },
      { name: "generate", detail: "re-render", guarantee: "CHART_VERSION\npinned here" },
      { name: "git diff", detail: "review", guarantee: "Git diff =\ncluster diff" },
      { name: "--diff-only", detail: "preview", guarantee: "touches\nnothing", tone: "muted" },
      { name: "adhar upgrade", detail: "push + refresh", guarantee: "foundation,\nthen stack", tone: "primary" },
      { name: "ArgoCD", detail: "sync", guarantee: "self-heal\nkeeps it", tone: "accent" },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Observability — one investigation, metric to trace to logs.
 * ------------------------------------------------------------------ */

const Investigation = () => (
  <Flow
    label="One investigation across cross-linked datasources: a metric spike in Prometheus or Mimir, an exemplar trace_id opens the trace in Tempo, tracesToLogsV2 opens the matching Loki lines."
    caption="From a Loki line, the TraceID derived field links back to the trace."
    nodes={[
      { title: "metric spike", lines: ["Prometheus / Mimir"], tone: "primary" },
      { title: "trace", lines: ["Tempo", "service map"] },
      { title: "log lines", lines: ["Loki, ±5 min", "same trace ID"], tone: "accent" },
    ]}
    edges={[{ label: "exemplar trace_id" }, { label: "tracesToLogsV2" }]}
  />
);

/** New diagrams from the docs rewrite. Every key is prefixed "nop-". */

/* Customization: which mechanism carries which kind of change. */
const ChangeRoutes = () => (
  <Ladder
    label="Which mechanism carries each kind of customization. Turning a package on or off: adhar stack enable or disable, then adhar upgrade. Retuning a package: edit values.yaml, re-render, adhar upgrade. A new platform package: a package directory plus an entry in the ApplicationSet and the environment config. Team applications: a CustomPackage. A golden path: a scaffolder template in adhar-templates. A self-service API: an XRD and a Composition. A new cloud: the Provider interface."
    heading={["you want to", "you change"]}
    width={800}
    boxW={236}
    caption="Only the last row needs Go. Everything else is declarative and lands through Git."
    rungs={[
      { name: "switch a package", detail: "on or off", adds: ["adhar stack enable | disable <pkg>, then adhar upgrade"], tone: "primary" },
      { name: "retune a package", detail: "replicas, flags, versions", adds: ["values.yaml → generate-manifests.sh → adhar upgrade"] },
      { name: "add a platform package", detail: "your own capability", adds: ["a package directory + adhar-package.yaml,", "an entry in the ApplicationSet and the environment config"] },
      { name: "deploy team apps", detail: "workloads, not platform", adds: ["a CustomPackage, delivered through the in-cluster Gitea"] },
      { name: "add a golden path", detail: "a new starting point", adds: ["a scaffolder template in the adhar-templates source repository"] },
      { name: "add a self-service API", detail: "infrastructure on request", adds: ["an XRD + one Composition per implementation (Crossplane)"] },
      { name: "add a cloud provider", detail: "a new place to run", adds: ["the Provider interface, registered in the factory"], tone: "accent" },
    ]}
  />
);

/* Customization: what adhar stack enable does, and when the cluster changes. */
const StackEnable = () => (
  <Flow
    label="Enabling a package: adhar stack enable checks conflicts and dependencies, then edits the profile's ApplicationSet and its mirrored environment config in your stack copy. You review the diff. adhar upgrade pushes the stack, with the ApplicationSet as applicationset.yaml, to the in-cluster Gitea, and ArgoCD applies it. The ApplicationSet generator selects entries labelled enabled true and creates one ArgoCD Application per package, which syncs the workload into adhar-system."
    caption="Nothing reaches the cluster until adhar upgrade. Disabling runs the same path and prunes the workload."
    nodes={[
      { title: "adhar stack enable", lines: ["checks conflicts", "and dependencies"], tone: "primary" },
      { title: "your stack copy", lines: ["ApplicationSet +", "environment config"] },
      { title: "adhar upgrade", lines: ["pushes the stack", "and its appset to Gitea"] },
      { title: "ApplicationSet", lines: ["selects", 'enabled: "true"'] },
      { title: "Application", lines: ["one per package,", "synced to adhar-system"], tone: "accent" },
    ]}
    edges={[{ label: "edits" }, { label: "review diff" }, {}, { label: "generates" }]}
    gap={34}
  />
);

/* Observability: how a workload cluster's telemetry reaches the hub. */
const FleetTelemetry = () => (
  <Flow
    label="Fleet telemetry: on a workload cluster, Alloy is the only observability component. It reads the hub endpoints and its own cluster name from the observability-hub ConfigMap and ships metrics, logs and traces to the management cluster's Gateway. Each ingestion route sits behind a Keycloak oauth2-proxy that requires a bearer token from the mimir, loki or tempo client. The stores keep the data with a cluster label, and Grafana queries the whole fleet from one place."
    caption="Spokes keep no telemetry stores. Every sample carries the spoke's HUB_CLUSTER_NAME."
    nodes={[
      { title: "Alloy (spoke)", lines: ["reads HUB_* from", "observability-hub"], tone: "primary" },
      { title: "hub Gateway", lines: ["mimir. loki. tempo.", "<host>"] },
      { title: "oauth2-proxy", lines: ["Keycloak bearer", "token required"] },
      { title: "Mimir · Loki · Tempo", lines: ["management cluster", "cluster=<spoke>"] },
      { title: "Grafana", lines: ["one query,", "every cluster"], tone: "accent" },
    ]}
    edges={[{ label: "HTTPS" }, {}, {}, { label: "reads" }]}
    gap={34}
  />
);

/* Observability: how telemetry is filed under the organisation that owns it. */
const ObservabilityTenancy = () => (
  <Flow
    label="Observability tenancy: a pod runs in a namespace labelled adhar.io/organisation, for example acme. Alloy reads the organisation from that namespace label, removes any organisation the data itself claims, and stamps the real one. The tenant routers, mimir-tenant-router for metrics and tempo-tenant-router for traces, and Alloy's own Loki step for logs, write each organisation's data into its own tenant in Mimir, Loki and Tempo. Each organisation's Grafana organisation reads only that tenant; platform staff read every tenant from Grafana's main organisation."
    caption="The organisation always comes from the namespace label, which only the platform writes."
    nodes={[
      { title: "pod in acme-dev", lines: ["namespace label", "organisation=acme"], tone: "primary" },
      { title: "Alloy", lines: ["drops claimed org,", "stamps the real one"] },
      { title: "tenant routers", lines: ["metrics · logs · traces", "split by organisation"] },
      { title: "Mimir · Loki · Tempo", lines: ["tenant acme,", "kept apart"] },
      { title: "Grafana org acme", lines: ["org-acme members;", "staff see all"], tone: "accent" },
    ]}
    edges={[{ label: "OTLP · logs · /metrics" }, {}, { label: "X-Scope-OrgID" }, { label: "reads" }]}
    gap={30}
  />
);

/* Observability: the route an alert takes from a rule to a person. */
const AlertRouting = () => (
  <Flow
    label="Alert routing: a PrometheusRule in any namespace is picked up by Prometheus, which evaluates it against that namespace's series only. Firing alerts go to Alertmanager, which groups them by namespace and alert name and applies severity inhibition, then delivers them over an authenticated webhook to the Console's Notification Center. The Watchdog heartbeat is routed to null. Grafana OnCall is installed in production but receives nothing until you add a receiver for it."
    caption="Grafana OnCall is not on this path by default: add an integration and an Alertmanager receiver to page through it."
    nodes={[
      { title: "PrometheusRule", lines: ["any namespace; sees", "only its own"], tone: "primary" },
      { title: "Prometheus", lines: ["evaluates expr", "and for:"] },
      { title: "Alertmanager", lines: ["groups by namespace", "+ alertname, inhibits"] },
      { title: "Notification Center", lines: ["Console,", "authenticated webhook"], tone: "accent" },
    ]}
    edges={[{ label: "discovered" }, { label: "fires" }, { label: "webhook" }]}
  />
);

/* Production: how the enableHAMode flag reaches every consumer. */
const HaFlag = () => (
  <Flow
    label="How HA mode propagates: globalSettings.enableHAMode in config.yaml is copied by adhar up onto the AdharPlatform resource as spec.buildCustomization.enableHAMode. The foundation reconcilers read that field and apply install-ha.yaml for ArgoCD, Gitea and Crossplane, installing the CNPG operator first. The stack templates read the same flag at seed time, and adhar upgrade reads it again so an upgrade keeps the variant."
    caption="One field on the AdharPlatform resource drives the foundation, the stack templates and every later upgrade."
    nodes={[
      { title: "config.yaml", lines: ["globalSettings.", "enableHAMode: true"], tone: "primary" },
      { title: "AdharPlatform", lines: ["spec.buildCustomization.", "enableHAMode"] },
      { title: "foundation", lines: ["install-ha.yaml:", "ArgoCD, Gitea, Crossplane"] },
      { title: "stack templates", lines: ["keycloak-db:", "2 instances"], tone: "accent" },
    ]}
    edges={[{ label: "adhar up" }, { label: "reconcilers read" }, { label: "seed reads" }]}
  />
);

/* Production: what the node autoscaler does in each direction, and what stops it. */
const Autoscaler = () => (
  <Split
    width={820}
    label="The node autoscaler in both directions. Scale up: triggered by pods pending for capacity, including the exceed max volume count message, or by sustained high utilization; it creates a cloud instance and joins it with kubeadm at the running control plane's version; it never exceeds maxWorkers. Scale down: triggered by an idle cluster; it removes at most one node per scaleDownDelay window, never a node hosting a pod with a ReadWriteOnce volume, drains the node and deletes its instance; it never goes below minWorkers."
    caption="The reason for the last decision is on the AdharPlatform: .status.autoscaling.lastReason."
    left={{
      heading: "Scale up",
      tone: "primary",
      items: [
        "Trigger: pods Pending for capacity, or high utilization",
        "“exceed max volume count” counts as capacity",
        "Creates a cloud instance, joins it with kubeadm",
        "Uses the running control plane's Kubernetes version",
        "Stops at maxWorkers (default 5)",
      ],
      note: "compute mode only; refused on provided clusters",
    }}
    right={{
      heading: "Scale down",
      tone: "accent",
      items: [
        "Trigger: the cluster is idle",
        "At most one node per scaleDownDelay (default 10m)",
        "Skips a node whose pod has a ReadWriteOnce volume",
        "Drains the node, then deletes its instance",
        "Stops at minWorkers (default 1)",
      ],
      note: "a recent move in either direction also blocks it",
    }}
  />
);

/* Security: which ClusterSecretStore reaches what, and which namespaces it serves. */
const SecretStores = () => (
  <Ladder
    label="The secret-store boundary. ClusterSecretStore vault reaches every OpenBao path and serves only adhar-system. The stores platform, keycloak and argocd reach Secrets in adhar-system and serve only adhar-system. The store gitea serves adhar-system and adhar-environments. Each organisation's store tenant-<org> reaches only that organisation's own delivery Secret and serves only that organisation's namespaces; no shared store serves team namespaces. A tenant's own namespaced SecretStore logs in with role tenant and reaches only secret/tenants/<namespace>."
    heading={["store", "reaches → serves"]}
    width={820}
    boxW={252}
    caption="Platform stores serve platform namespaces by name; each organisation reads only through its own store."
    rungs={[
      { name: "vault", detail: "ClusterSecretStore", adds: ["every OpenBao path, break-glass credentials included", "→ adhar-system only"], tone: "primary" },
      { name: "platform · keycloak · argocd", detail: "ClusterSecretStore", adds: ["Secrets in adhar-system", "→ adhar-system only"] },
      { name: "gitea", detail: "ClusterSecretStore", adds: ["Secrets in adhar-system", "→ adhar-system, adhar-environments"] },
      { name: "tenant-<org>", detail: "ClusterSecretStore per organisation", adds: ["tenant-<org>-delivery only: Git bot, registry robot, scoped storage and queue users", "→ that organisation's namespaces only"] },
      { name: "openbao (your SecretStore)", detail: "SA adhar-secrets, role tenant", adds: ["secret/tenants/<namespace>/* only", "→ the namespace it lives in"], tone: "accent" },
    ]}
  />
);

/* Security: the admission checks an image and its pod pass, and where each applies. */
const AdmissionLayers = () => (
  <Ladder
    label="Admission checks in order of reach. verify-supply-chain-images, from the adhar-supply-chain package, is on in every profile and rejects unsigned images from Harbor's library project in workload namespaces. The adhar-supply-chain-policies packs, audit and enforce, are on in production only and add a registry allowlist, a no-latest rule and signature checks for workload namespaces. The Pod Security Baseline policies in adhar-kyverno-policies are on in production and ship in Audit mode. The CIS pack in adhar-policy-packs is off by default. The supply-chain policies exclude adhar-system."
    heading={["policy", "what it does · where it is on"]}
    width={820}
    boxW={266}
    caption="The supply-chain policies exclude adhar-system, so an Enforce flip cannot stop the platform itself."
    rungs={[
      { name: "verify-supply-chain-images", detail: "adhar-supply-chain", adds: ["Rejects unsigned Harbor library/* images in workload namespaces", "On in every profile"], tone: "primary" },
      { name: "adhar-supply-chain-policies", detail: "audit + enforce packs", adds: ["Registry allowlist, no :latest, signature checks", "On in production; opt-in locally"] },
      { name: "Pod Security Baseline", detail: "adhar-kyverno-policies", adds: ["Privileged mode, hostPath, host namespaces", "On in production, in Audit: you promote to Enforce"] },
      { name: "CIS pack", detail: "adhar-policy-packs", adds: ["Restricted-level controls", "Off by default"], tone: "accent" },
    ]}
  />
);

export const deep_ops = {
  "do-topologies": Topologies,
  "do-ha-mode": HaMode,
  "do-defence-layers": DefenceLayers,
  "do-triage": Triage,
  "do-bootstrap-failures": BootstrapFailures,
  "do-roadmap-phases": RoadmapPhases,
  "do-credential-lifecycle": CredentialLifecycle,
  "do-package-change": PackageChange,
  "do-investigation": Investigation,
  "nop-change-routes": ChangeRoutes,
  "nop-stack-enable": StackEnable,
  "nop-fleet-telemetry": FleetTelemetry,
  "nop-alert-routing": AlertRouting,
  "nop-observability-tenancy": ObservabilityTenancy,
  "nop-ha-flag": HaFlag,
  "nop-autoscaler": Autoscaler,
  "nop-secret-stores": SecretStores,
  "nop-admission-layers": AdmissionLayers,
} as Record<string, ComponentType>;
