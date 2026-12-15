import type { ComponentType } from "react";
import { Box, Caption, C, Flow, Frame, GroupBox, Ladder, Split, Stack, Pipeline } from "@/components/docs/diagram-kit";
import type { Stage } from "@/components/docs/diagram-kit";
/** Diagrams owned by the deep-start pages. Every key is prefixed "ds-". */

/* ---------------- control plane: one XRD, many Compositions ---------------- */

const FANOUT = [
  { name: "database-local-cnpg", labels: "provider=local · engine=postgresql", pick: true },
  { name: "database-local-valkey", labels: "provider=local · engine=valkey" },
  { name: "database-local-redis", labels: "provider=local · engine=redis" },
  { name: "database-aws-rds-postgresql", labels: "provider=aws · engine=postgresql" },
  { name: "database-gcp-cloudsql", labels: "provider=gcp · engine=postgresql" },
  { name: "database-azure-sql", labels: "provider=azure · engine=mssql" },
];

function CompositionFanout() {
  const bx = 476;
  const bw = 262;
  const bh = 40;
  const top = 16;
  const step = 50;
  const mid = top + (FANOUT.length * step - (step - bh)) / 2;
  return (
    <Frame width={750} height={360}
      label="One Database XRD is implemented by six Compositions. The request's spec.crossplane.compositionSelector labels pick exactly one: provider=local with engine=postgresql selects database-local-cnpg, provider=aws selects RDS, provider=gcp selects Cloud SQL, and so on.">
      <Box x={8} y={mid - 40} w={190} h={80} title="Database" tone="primary"
        lines={["team namespace", "selector: feature,", "provider, engine"]} />
      <line x1={198} y1={mid} x2={236} y2={mid} stroke={C.primary} strokeWidth={1.5}
        markerEnd="url(#dk-arrow-primary)" />
      <Box x={240} y={mid - 36} w={196} h={72} title="XRD"
        lines={["databases.", "platform.adhar.io"]} />
      {FANOUT.map((f, i) => {
        const y = top + i * step;
        return (
          <g key={f.name}>
            <line x1={436} y1={mid} x2={bx - 6} y2={y + bh / 2}
              stroke={f.pick ? C.primary : C.line} strokeWidth={f.pick ? 1.75 : 1.25}
              strokeDasharray={f.pick ? undefined : "4 4"}
              markerEnd={f.pick ? "url(#dk-arrow-primary)" : "url(#dk-arrow)"} />
            <Box x={bx} y={y} w={bw} h={bh} title={f.name} titleSize={11.5}
              lines={[f.labels]} tone={f.pick ? "accent" : "plain"} />
          </g>
        );
      })}
      <Caption x={8} y={top + FANOUT.length * step + 12}>
        Labels on the request, labels on each Composition: the one whose labels all match is used.
      </Caption>
      <Caption x={8} y={top + FANOUT.length * step + 28}>
        provider=local is the XRD default, so a bare request never reaches for a cloud with no credentials.
      </Caption>
    </Frame>
  );
}

/* ---------------- control plane: what one request composes ---------------- */

function ComposedTree() {
  return (
    <Frame width={740} height={330}
      label="The worked request: Database payments-db in team-payments composes a CNPG Cluster named payments-db, a ScheduledBackup named payments-db-daily and a CNPG Database named payments-db-payments-audit. The CNPG operator, not Crossplane, then publishes the connection Secret payments-db-app.">
      <GroupBox x={8} y={8} w={724} h={262} label="namespace team-payments" />
      <Box x={262} y={36} w={216} h={56} title="Database/payments-db" tone="primary"
        lines={["platform.adhar.io/v1alpha1"]} />
      <Caption x={490} y={60} size={10.5}>you apply this (XR)</Caption>

      {[
        { x: 24, title: "Cluster/payments-db", lines: ["postgresql.cnpg.io", "2 instances · PITR"] },
        { x: 264, title: "ScheduledBackup", lines: ["payments-db-daily", "0 30 1 * * *"] },
        { x: 504, title: "Database (CNPG)", lines: ["payments-db-", "payments-audit"] },
      ].map((b, i) => (
        <g key={i}>
          <line x1={370} y1={92} x2={b.x + 106} y2={136} stroke={C.strong}
            strokeWidth={1.5} markerEnd="url(#dk-arrow)" />
          <Box x={b.x} y={140} w={212} h={64} title={b.title} lines={b.lines} />
        </g>
      ))}
      <Caption x={300} y={124} size={10}>composed by function-go-templating</Caption>

      <Box x={24} y={222} w={212} h={40} title="Secret/payments-db-app" tone="accent" />
      <line x1={130} y1={204} x2={130} y2={220} stroke={C.line} strokeWidth={1.5}
        strokeDasharray="4 4" markerEnd="url(#dk-arrow)" />
      <Caption x={250} y={240} size={10.5}>written by the CNPG operator, read by</Caption>
      <Caption x={250} y={254} size={10.5}>adhar application bind (envFrom)</Caption>

      <Caption x={8} y={292}>
        Readiness: function-auto-ready marks the XR Ready once every composed object is ready.
      </Caption>
      <Caption x={8} y={308}>
        The ScheduledBackup and extra Database are annotated ready, because neither reports a Ready condition.
      </Caption>
    </Frame>
  );
}

/* ---------------- architecture: the AdharPlatform reconcile loop ---------------- */

const ReconcileLoop = () => (
  <Ladder
    label="One pass of the AdharPlatform reconciler: fetch the resource and adopt its build customization, short-circuit to convergence if already deployed, install the foundation if ArgoCD, the Gateway or Gitea is not available, start Crossplane core early, apply the platform stack and ApplicationSet, reconcile the Crossplane control plane, then requeue or exit."
    heading={["gate", "what the pass does"]}
    caption="Every failure records a reason and requeues in 5 s; a healthy pass requeues in 15 s (or exits, when run from the CLI)."
    width={740}
    boxW={232}
    rungs={[
      { name: "Get AdharPlatform", detail: "adhar-system/adhar", tone: "primary",
        adds: ["adopt spec.buildCustomization (host, port, protocol)", "when the process started without one"] },
      { name: "Already converged?", detail: "ExitOnSync + controlPlaneApplied",
        adds: ["CLI-run controller only: skip to driving the", "Applications to Synced + Healthy, then exit"] },
      { name: "Foundation", detail: "ArgoCD/Gateway/Gitea up?",
        adds: ["if not: Gateway API CRDs → Cilium → Gateway →", "ArgoCD → Gitea, applied with Server-Side Apply"] },
      { name: "Crossplane core (early)", detail: "best effort",
        adds: ["start the pull now; the decisive apply comes later"] },
      { name: "Platform stack", detail: "only when the CLI has the stack", tone: "accent",
        adds: ["seed Gitea once (RepositoriesCreated), then apply Argo", "CD repo auth + the ApplicationSets on EVERY pass"] },
      { name: "Crossplane", detail: "Available · ControlPlaneApplied",
        adds: ["install core, wait, apply the control plane in order;", "after the ApplicationSet, so apps never wait on it"] },
      { name: "Requeue or exit", detail: "15 s · 5 s on error",
        adds: ["watch mode keeps nudging stuck Applications;", "run from the CLI, it exits once converged"] },
    ]}
  />
);

/* ---------------- configuration: the line the file draws ---------------- */

const ConfigBoundary = () => (
  <Split
    label="What config.yaml decides versus what the platform stack in Git decides. The file holds cluster shape and is read once by the CLI; the stack holds platform content and is reconciled continuously by Argo CD."
    caption="Change the left with adhar up -f; change the right with adhar stack and adhar upgrade."
    left={{
      heading: "config.yaml — read by the CLI",
      tone: "primary",
      items: [
        "Which provider and region",
        "Node size, count, Kubernetes version",
        "Autoscaler floor and ceiling",
        "Host, ACME e-mail, DNS provider, HA mode",
        "Read once, at adhar up / adhar down",
      ],
    }}
    right={{
      heading: "platform stack — reconciled by Argo CD",
      tone: "accent",
      items: [
        "Which packages are enabled",
        "Each package's values and manifests",
        "Environments and golden-path templates",
        "XRDs and Compositions (embedded)",
        "Re-applied continuously; drift is reverted",
      ],
    }}
  />
);

/* ---------------- first service: binding a backing service ---------------- */

const BindFlow = () => (
  <Flow
    label="Binding a database to an application: adhar database create applies a Database, the control plane composes a CNPG Cluster, the CNPG operator writes the Secret orders-db-app, adhar application bind adds it as envFrom on the app's first container, and the Deployment rolls."
    caption="Locally the Secret is <name>-app; the cloud compositions write <name>-db instead — pass --secret."
    nodes={[
      { title: "Database", lines: ["orders-db"], tone: "primary" },
      { title: "CNPG Cluster", lines: ["composed"] },
      { title: "Secret", lines: ["orders-db-app"], tone: "accent" },
      { title: "Deployment", lines: ["envFrom → roll"], tone: "primary" },
    ]}
    edges={[
      { label: "compose" },
      { label: "operator writes" },
      { label: "application bind", tone: "primary" },
    ]}
  />
);

/* ---------------- platform services: the two profiles ---------------- */

const Profiles = () => (
  <Split
    label="The two ApplicationSet profiles. adhar-appset-local.yaml, chosen for Kind, enables a curated core sized for one node. adhar-appset-production.yaml, chosen for every cloud and on-prem provider, enables most of the catalogue. Every package is wired in both; only the enabled flag differs."
    caption="Live numbers: adhar stack list --enabled. The local core must stay a subset of production."
    left={{
      heading: "local — adhar-appset-local.yaml",
      tone: "primary",
      items: [
        "Chosen when provider is kind (or unset)",
        "Console, Keycloak, CNPG, RustFS",
        "Tekton, buildpack, Harbor, Kargo, Argo Rollouts",
        "kube-prometheus, metrics-server",
        "Kyverno, External Secrets, cert-manager",
      ],
      note: "Sized so one Kind node is not OOM-killed",
    }}
    right={{
      heading: "production — adhar-appset-production.yaml",
      tone: "accent",
      items: [
        "Chosen for every cloud and on-prem target",
        "Everything local, plus OpenBao, Headlamp, Hubble",
        "Loki, Tempo, Mimir, Alloy, OpenCost, OnCall",
        "Argo Workflows, KEDA, previews, Velero",
        "Data and AI services: Kafka, Trino, adhar-ai",
      ],
      note: "Disabled entries carry their reason inline",
    }}
  />
);

/* ---------------- installation: what lives on your computer ---------------- */
const OnYourComputer = () => (
  <Stack
    label="What lives on your computer for a local Adhar platform, top to bottom. You install the adhar CLI. You install kubectl and git to look inside the cluster and to change your code. You install a container engine such as Docker or Podman, which runs everything below it. adhar up then creates the Kind node named adhar-control-plane and one image cache container per public registry, all inside that engine."
    caption="You install the top three rows. adhar up creates the bottom row and adhar down removes it."
    layers={[
      { id: "1", name: "adhar CLI", items: "one file on your PATH · the platform stack is built into it", tone: "primary" },
      { id: "2", name: "kubectl and git", items: "to look inside the cluster · to change your app's code" },
      { id: "3", name: "Container engine", items: "Docker · Podman · nerdctl · Finch, with 12 CPUs and 24 GB of memory or more" },
      { id: "4", name: "Created by adhar up", items: "Kind node adhar-control-plane · adhar-registry-cache-* containers", tone: "accent" },
    ]}
  />
);

/* ---------------- installation: where the program comes from ---------------- */
const InstallMethods = () => (
  <Flow
    label="Where the adhar program comes from. Every release on GitHub publishes one archive per operating system and processor, plus a checksums.txt file. Homebrew, the install script and a manual download all fetch one of those archives and put the adhar program on your PATH. A source build compiles your own checkout instead. Either way, adhar version then checks the program and finds your tools."
    caption="Homebrew, the script and a manual download install the same released program."
    gap={44}
    nodes={[
      { title: "GitHub release", lines: ["archives per OS/arch", "checksums.txt"], tone: "primary" },
      { title: "Pick one method", lines: ["brew · install.sh", "download · source"] },
      { title: "adhar on PATH", lines: ["one file,", "stack built in"] },
      { title: "adhar version", lines: ["finds the engine,", "kubectl, Kind"], tone: "accent" },
    ]}
    edges={[{ label: "fetched by" }, { label: "installs" }, { label: "check", tone: "primary" }]}
  />
);

/* ---------------- quick start: signing in once ---------------- */
const SignInOnce = () => (
  <Flow
    label="How signing in works on a local platform. You open a tool's address in your browser. The tool sends you to Keycloak, the platform's sign-on service, realm adhar. You sign in with a full email address such as user1@noreply.com and the password from adhar get secrets. Keycloak sends you back into the tool. Because Keycloak remembers you, every other tool opens without asking again."
    caption="The username is the full email address. One sign-in covers every tool."
    gap={44}
    nodes={[
      { title: "You open a tool", lines: ["grafana.adhar.", "localtest.me:8443"], tone: "primary" },
      { title: "Keycloak", lines: ["realm adhar", "sign-in page"] },
      { title: "You sign in", lines: ["user1@noreply.com", "+ its password"] },
      { title: "Back in the tool", lines: ["other tools open", "without asking"], tone: "accent" },
    ]}
    edges={[{ label: "sends you to" }, { label: "asks for" }, { label: "returns you", tone: "primary" }]}
  />
);

/* ---------------- quick start: what adhar down removes and keeps ---------------- */
const DownRemovesKeeps = () => (
  <Split
    label="What a local adhar down removes and what it keeps. It removes the Kind cluster with everything inside it: the platform, your apps, their data, and the in-cluster Git server with any commits pushed only there. It also removes the kind network and leftover kubeconfig files. It keeps the adhar program, your exported stack folder, your own Git repositories outside the cluster, and the image cache, which adhar down --purge-image-cache also removes."
    caption="Anything that lived only inside the cluster is gone after adhar down."
    left={{
      heading: "adhar down removes",
      tone: "accent",
      items: [
        "the Kind cluster and every pod in it",
        "your apps, their databases and data",
        "the in-cluster Gitea and its commits",
        "the kind network and old kubeconfig files",
      ],
    }}
    right={{
      heading: "adhar down keeps",
      tone: "primary",
      items: [
        "the adhar program",
        "your exported stack folder",
        "repositories you keep outside the cluster",
        "the image cache (--purge-image-cache removes it)",
      ],
    }}
  />
);

/* ---------------- configuration: how a machine size is chosen ---------------- */
const ConfigSizeOrder = () => (
  <Ladder
    label="How adhar picks a machine size for the control plane or the workers. It takes the first place that sets one: the environment's clusterConfig (template entries and environment entries, the last match wins), then controlPlaneMachineType or workerMachineType in the provider block, then the provider's older single size key such as droplet_size, size, vmSize or machine_type, and finally the built-in default for that cloud."
    heading={["where adhar looks", "first match wins"]}
    caption="adhar config validate prints the sizes this order produces."
    rungs={[
      { name: "clusterConfig", detail: "template + environment", tone: "accent", adds: ["nodeSize / machineType for workers,", "controlPlaneMachineType; last entry wins"] },
      { name: "provider block", detail: "providers.<name>", tone: "primary", adds: ["workerMachineType and", "controlPlaneMachineType"] },
      { name: "older size key", detail: "one size for every machine", adds: ["droplet_size, size, vmSize,", "machine_type (per cloud)"] },
      { name: "built-in default", detail: "per cloud", tone: "muted", adds: ["used, and logged, when", "nothing above is set"] },
    ]}
  />
);

/** New diagrams from the docs rewrite. Every key is prefixed "nst-". */

/* ---------------- overview: imperative bootstrap, then GitOps ---------------- */
const BootstrapHandoff = () => (
  <Flow
    label="How adhar up builds a platform. The adhar binary, which carries the platform stack, installs a small foundation: Cilium and the Gateway, ArgoCD and Gitea. It seeds the stack into Gitea. One ArgoCD ApplicationSet reads that repository and creates an Application per enabled package. From then on ArgoCD and Crossplane reconcile the platform from Git."
    caption="The CLI installs only until Git exists. After the seed, Git is the source of truth."
    gap={40}
    nodes={[
      { title: "adhar up", lines: ["one binary,", "stack built in"], tone: "primary" },
      { title: "Foundation", lines: ["Cilium · Gateway", "ArgoCD · Gitea"] },
      { title: "Gitea", lines: ["holds the stack"] },
      { title: "ApplicationSet", lines: ["one Application per", "enabled package"] },
      { title: "Platform", lines: ["reconciled from Git", "by ArgoCD + Crossplane"], tone: "accent" },
    ]}
    edges={[{ label: "installs" }, { label: "seeds" }, { label: "read by" }, { label: "syncs", tone: "primary" }]}
  />
);

/* ---------------- overview: a self-service request ---------------- */
const SelfService = () => (
  <Flow
    label="A self-service request. A developer applies a Database object in their own namespace. Crossplane selects a composition and builds a PostgreSQL instance with scheduled backups. The connection details are written to a Secret in the same namespace, which the application reads."
    caption="No ticket and no per-request approval. Platform quotas and policies still apply."
    gap={40}
    nodes={[
      { title: "Database", lines: ["you apply it", "in your namespace"], tone: "primary" },
      { title: "Crossplane", lines: ["selects a", "composition"] },
      { title: "PostgreSQL", lines: ["instance +", "scheduled backups"] },
      { title: "Secret", lines: ["connection", "details"], tone: "accent" },
      { title: "Your app", lines: ["reads the Secret"] },
    ]}
    edges={[{ label: "request" }, { label: "composes" }, { label: "publishes" }, { label: "bound to" }]}
  />
);

/* ---------------- quick start: the nine stages of a local adhar up ---------------- */
const UpStages = () => (
  <Ladder
    label="The nine stages of a local adhar up. The CLI creates the Kind cluster, installs the platform CRDs and sets up networking. The AdharPlatform controller then installs Cilium and the Gateway, ArgoCD and Gitea, seeds the GitOps repositories, installs Crossplane, and drives the GitOps sync until the enabled packages are Synced and Healthy."
    heading={["stage", "what it does"]}
    caption="Stages 1–3 run in the CLI; from stage 4 the AdharPlatform controller does the work. After stage 7, Git is in charge."
    width={760}
    boxW={200}
    rungs={[
      { name: "1. Kind cluster", detail: "CLI", tone: "primary",
        adds: ["Creates the node `adhar` with Kind's CNI and kube-proxy disabled;", "host ports 8443/8080 map to the Gateway's 30443/30080"] },
      { name: "2. Platform CRDs", detail: "CLI",
        adds: ["Installs AdharPlatform, GitRepository and CustomPackage"] },
      { name: "3. Networking", detail: "CLI",
        adds: ["CoreDNS rewrite and the platform certificate, signed by a local CA"] },
      { name: "4. Cilium & Gateway", detail: "controller",
        adds: ["eBPF CNI and the Cilium Gateway API implementation,", "from manifests built into the binary"] },
      { name: "5. ArgoCD", detail: "controller",
        adds: ["The GitOps engine"] },
      { name: "6. Gitea", detail: "controller",
        adds: ["The in-cluster Git server"] },
      { name: "7. GitOps repos", detail: "controller", tone: "accent",
        adds: ["Seeds packages, environments and templates into Gitea,", "then applies the ApplicationSet"] },
      { name: "8. Crossplane", detail: "controller",
        adds: ["Control plane and providers"] },
      { name: "9. GitOps sync", detail: "ArgoCD", tone: "primary",
        adds: ["ArgoCD syncs every enabled package;", "the CLI counts n/m apps Synced + Healthy"] },
    ]}
  />
);

/* ---------------- quick start: changing the platform through Git ---------------- */
const ChangeLoop = () => (
  <Pipeline
    label="Changing the platform the GitOps way: adhar stack enable edits the stack files in your exported copy, adhar upgrade --diff-only previews the change without touching the cluster, adhar upgrade pushes the stack to the in-cluster Gitea, ArgoCD syncs it, and adhar stack status confirms the package is Synced and Healthy."
    caption="Run adhar stack export and set ADHAR_STACK_DIR once, before the first edit."
    stages={[
      { name: "Edit", detail: "stack enable <pkg>", guarantee: "stack files only,\nnothing pushed", tone: "primary" },
      { name: "Preview", detail: "upgrade --diff-only", guarantee: "changes nothing" },
      { name: "Converge", detail: "adhar upgrade", guarantee: "pushes the stack\nto Gitea" },
      { name: "Sync", detail: "ArgoCD", guarantee: "cluster made to\nmatch Git" },
      { name: "Verify", detail: "stack status <pkg>", guarantee: "Synced + Healthy", tone: "accent" },
    ]}
  />
);

/* ---------------- quick start: how a local URL reaches a console ---------------- */
const LocalAccess = () => (
  <Flow
    label="How a local console URL is served. The browser asks public DNS for a name under adhar.localtest.me and gets 127.0.0.1. It connects to host port 8443, which Kind maps to the Gateway's node port 30443. The Cilium Gateway adhar-gateway terminates TLS with the platform's certificate, signed by a local CA your machine trusts, and matches the host name against the HTTPRoutes that enabled packages ship. The matching route sends the request to the service, and every UI signs you in through the Keycloak realm adhar."
    caption="A URL works only when its package is enabled, Healthy and ships an HTTPRoute."
    gap={40}
    nodes={[
      { title: "Browser", lines: ["<svc>.adhar.", "localtest.me:8443"], tone: "primary" },
      { title: "Public DNS", lines: ["*.localtest.me", "→ 127.0.0.1"] },
      { title: "Kind node", lines: ["host 8443 →", "node port 30443"] },
      { title: "Gateway", lines: ["adhar-gateway", "TLS · HTTPRoutes"] },
      { title: "Console UI", lines: ["Keycloak sign-in", "realm adhar"], tone: "accent" },
    ]}
    edges={[{ label: "resolves" }, { label: "connects" }, { label: "forwards" }, { label: "routes", tone: "primary" }]}
  />
);

/* ---------------- installation: two kinds of host ---------------- */
const InstallPaths = () => (
  <Split
    label="Preparing a host for Adhar. On a laptop you need a container engine whose daemon answers, at least 12 CPUs and 24 GB of memory given to the engine and 100 GB of free disk, and the adhar CLI; adhar up needs no config file. On a cloud you need credentials in the environment, a DNS zone delegated to the provider before you start, enough quota, a config file and a clean dry run before adhar up -f."
    caption="Both paths end in the same command and the same platform."
    left={{
      heading: "Laptop — Kind",
      tone: "primary",
      items: [
        "A container engine that answers (docker info)",
        "12 CPUs and 24 GB+ given to the engine, 100 GB+ free disk",
        "The adhar CLI — nothing else",
        "adhar up — no config file",
        "The first run fills a local image cache",
      ],
      note: "URLs: https://<service>.adhar.localtest.me:8443",
    }}
    right={{
      heading: "Cloud or your own hosts",
      tone: "accent",
      items: [
        "Credentials in the environment, never the file",
        "A DNS zone delegated to the provider, first",
        "Quota for instances, vCPU, LBs and volumes",
        "A config file, validated and dry-run",
        "adhar up -f <file> --env <name>",
      ],
      note: "URLs: https://<service>.<your-domain>",
    }}
  />
);

/* ---------------- installation: preparing a cloud account ---------------- */
const CloudPrep = () => (
  <Pipeline
    label="Preparing a cloud install, in order: export credentials as environment variables, delegate a DNS zone to the cloud, check quota, write and validate the config file, run adhar up with --dry-run, then provision with adhar up -f and verify."
    caption="Each step blocks the next. Only the last one creates anything."
    stages={[
      { name: "Credentials", detail: "env variables", guarantee: "never in\nthe config file", tone: "primary" },
      { name: "DNS zone", detail: "delegated", guarantee: "must exist before\nyou provision" },
      { name: "Quota", detail: "raised", guarantee: "dry run does\nnot check it" },
      { name: "Config file", detail: "config validate", guarantee: "describes the\ncluster only" },
      { name: "Dry run", detail: "up --dry-run", guarantee: "creates nothing" },
      { name: "Provision", detail: "up -f … --env …", guarantee: "then verify DNS\nand TLS", tone: "accent" },
    ]}
  />
);

/* ---------------- configuration: one merged list, two readers ---------------- */
const ClusterConfigReaders = () => (
  <Split
    label="When a template and an environment both set kubeVersion, the merged clusterConfig list holds both entries, template first. The provisioner walks the whole list and the last match wins, so the cluster runs the environment's version. The kubernetesVersion recorded in the adhar-cluster-spec ConfigMap, which the in-cluster autoscaler reads, takes the first exact-spelling match, so it records the template's version."
    caption="Merged list: [kubeVersion=v1.36.0 (template), kubeVersion=v1.37.0 (environment)]"
    left={{
      heading: "Provisioner — last match wins",
      tone: "primary",
      items: [
        "Builds the cluster spec",
        "Walks the whole list in order",
        "Ignores case and separators in key names",
        "Result: v1.37.0 (the environment)",
      ],
    }}
    right={{
      heading: "adhar-cluster-spec — first match wins",
      tone: "accent",
      items: [
        "Records kubernetesVersion for the autoscaler",
        "Takes the first entry for the key",
        "Matches the exact spelling only",
        "Result: v1.36.0 (the template)",
      ],
    }}
  />
);

/* ---------------- configuration: from a file to a cluster ---------------- */
const ConfigWorkflow = () => (
  <Pipeline
    label="From nothing to a provisioned cluster: adhar config create scaffolds a file, adhar config validate checks it, adhar config view shows what it resolves to, adhar up --dry-run previews the environment, adhar up -f with --env provisions it, and the adhar-cluster-spec ConfigMap confirms the cluster matches the file."
    caption="The first four steps create nothing in your cloud account."
    stages={[
      { name: "Scaffold", detail: "config create", guarantee: "a starting point\nto edit", tone: "primary" },
      { name: "Validate", detail: "config validate", guarantee: "schema and\nprovider rules" },
      { name: "Resolve", detail: "config view", guarantee: "the merged\nresult" },
      { name: "Dry run", detail: "up --dry-run", guarantee: "creates nothing" },
      { name: "Provision", detail: "up -f … --env …", guarantee: "builds the\ncluster" },
      { name: "Verify", detail: "cluster-spec", guarantee: "cluster matches\nthe file", tone: "accent" },
    ]}
  />
);

/* ---------------- first service: what one Application composes ---------------- */
const AppEnvironments = () => (
  <Ladder
    label="What one Application composes. The Application orders lives in adhar-system and belongs to the project adhar. The application-multienv composition creates a Kargo Warehouse named orders in the Kargo namespace adhar, which watches the image repository, and one ArgoCD Application per project environment: adhar-orders-dev, adhar-orders-test and adhar-orders-prod. Each syncs its environment's rendered branch stage/<environment> into that environment's namespace. The project's Kargo Stages promote dev and test automatically; prod only through a Release."
    heading={["object", "what it does"]}
    caption="Kargo renders deploy/envs/<env> from main into stage/<env>; ArgoCD syncs that branch. Environments and Stages belong to the project."
    width={760}
    boxW={236}
    rungs={[
      { name: "Application orders", detail: "adhar-system · project adhar", tone: "primary",
        adds: ["The one object you declare.", "The application-multienv composition creates the rest"] },
      { name: "Warehouse orders", detail: "Kargo · namespace adhar",
        adds: ["Watches the image repository; each new build becomes Freight"] },
      { name: "adhar-orders-dev", detail: "stage/dev → ns dev",
        adds: ["ArgoCD Application. Every new build is promoted here automatically"] },
      { name: "adhar-orders-test", detail: "stage/test → ns test",
        adds: ["ArgoCD Application. Promoted automatically once dev verifies.", "Empty until its first promotion"] },
      { name: "adhar-orders-prod", detail: "stage/prod → ns prod", tone: "accent",
        adds: ["ArgoCD Application. Never promoted automatically:", "production changes arrive through a Release"] },
    ]}
  />
);

/* Tool sprawl versus one integrated platform: the overview's core argument. */
const SprawlVsPlatform = () => (
  <Split
    label="Two ways to equip a software team. Without Adhar: a separate subscription for each tool (code hosting, CI, registry, issue tracking, design, monitoring, on-call, sign-on, secrets, analytics), a separate login and bill for each, glue code to connect them, and months of platform work before the first service ships. With Adhar: one adhar up installs open-source equivalents of all of them, already connected through one sign-on, one GitOps delivery path and one monitoring stack, running in your own cloud under Apache 2.0."
    caption="The same tools a growing team needs, without the bills, the logins or the months of glue work."
    width={760}
    left={{
      heading: "Without Adhar",
      tone: "muted",
      items: [
        "A paid subscription for every tool",
        "A separate login and admin for each",
        "Glue code to connect them yourself",
        "Months of platform work before day one",
        "Your data spread across many vendors",
      ],
    }}
    right={{
      heading: "With Adhar",
      tone: "primary",
      items: [
        "Open-source tools, no per-seat fees",
        "One sign-on for every tool",
        "Already connected: deploy, monitor, secure",
        "One adhar up, then ship on day one",
        "Runs in your cloud, with your data",
      ],
    }}
  />
);

/* ---------------- getting started: the four-page journey ---------------- */
const JOURNEY: Stage[] = [
  { name: "1. Installation", detail: "adhar + engine", guarantee: "adhar version\nfinds your tools" },
  { name: "2. Quick Start", detail: "adhar up", guarantee: "a platform running\non your laptop" },
  { name: "3. First Service", detail: "orders", guarantee: "your app in\ndev, test and prod" },
  { name: "4. Configuration", detail: "config.yaml", guarantee: "the same platform\nin your cloud" },
];

const journey = (here: number) => {
  const J = () => (
    <Pipeline
      label={`The Getting Started journey, in four pages: Installation (install the adhar CLI and a container engine), Quick Start (run adhar up and get a platform on your laptop), Your First Service (build the Spring Boot app orders on it and move it from dev to test to prod), and Configuration (write config.yaml to build the same platform in your cloud). You are on page ${here + 1}: ${JOURNEY[here].name.replace(/^\d\. /, "")}.`}
      caption={`You are here: ${JOURNEY[here].name}. Each page ends by pointing to the next one.`}
      stages={JOURNEY.map((s, i): Stage => ({ ...s, tone: i === here ? "primary" : "muted" }))}
    />
  );
  return J;
};
const JourneyInstall = journey(0);
const JourneyQuickStart = journey(1);
const JourneyFirstService = journey(2);
const JourneyConfiguration = journey(3);

/* ---------------- quick start: what adhar up gives you ---------------- */
const WhatYouGot = () => (
  <Stack
    label="What a local adhar up gives you, top to bottom. Your browser opens addresses under adhar.localtest.me on port 8443, which point back to your own machine. The Cilium Gateway receives the request, handles TLS and sends it to the right tool. The tools you open include the Adhar Console, Argo CD, Gitea, Keycloak, Grafana, Harbor, Kargo and Nexus. Under them is the foundation that adhar up installs itself: Cilium, Argo CD, Gitea and Crossplane. All of it runs in one Kind cluster named adhar, which is a single container in your container engine."
    caption="The local profile turns on 20 packages. Argo CD installs them from the stack that adhar up copied into Gitea."
    layers={[
      { name: "Your browser", items: "https://<service>.adhar.localtest.me:8443  →  127.0.0.1", tone: "primary" },
      { name: "Gateway", items: "Cilium Gateway: TLS, then one route per web UI" },
      { name: "Tools you open", items: "Console · Argo CD · Gitea · Keycloak · Grafana · Harbor · Kargo · Nexus" },
      { name: "Foundation", items: "Cilium · Argo CD · Gitea · Crossplane, installed by adhar up" },
      { name: "Kind cluster adhar", items: "one node, running as one container in your engine", tone: "accent" },
    ]}
  />
);

/* ---------------- first service: the steps on the page ---------------- */
const ServiceSteps = () => (
  <Pipeline
    label="The steps on the Your First Service page: create the Spring Boot app orders from a template, read the repository it made, watch the first build go live in dev, run it on your own machine, make a change through a pull request, use Adhar Kit in the code, add a database, set configuration and secrets, see logs, metrics and traces, promote to test and prod, then clean up."
    caption="Every step ends with a check. Only creating and deleting the app use an adhar command."
    stages={[
      { name: "Create", detail: "Spring Boot", guarantee: "repo adhar/orders\n+ Application", tone: "primary" },
      { name: "Build", detail: "app-ci", guarantee: "signed image\nlive in dev" },
      { name: "Develop", detail: "branch + PR", guarantee: "merge updates\ndev" },
      { name: "Extend", detail: "Kit · database", guarantee: "config and\nsecrets in Git" },
      { name: "Observe", detail: "Grafana", guarantee: "logs, metrics,\ntraces" },
      { name: "Promote", detail: "test, then prod", guarantee: "prod needs\na Release" },
      { name: "Clean up", detail: "delete", guarantee: "nothing left\nrunning", tone: "accent" },
    ]}
  />
);

/* ---------------- first service: the daily development loop ---------------- */
const DevLoop = () => (
  <Pipeline
    label="The daily development loop. You make a branch and change the code and its tests. You open a pull request in Gitea. Labelled preview, the pull request gets its own build and preview environment, and PR-Agent can review it. When you merge, the push to main starts app-ci, Kargo puts the new build in dev, moves it to test once dev is healthy, and prod waits for a Release."
    caption="Nothing is built from a branch until it is a pull request labelled preview, or merged into main."
    stages={[
      { name: "Branch", detail: "git switch -c", guarantee: "code + tests,\nchecked locally", tone: "primary" },
      { name: "Pull request", detail: "Gitea", guarantee: "PR-Agent review\n(if on)" },
      { name: "Preview", detail: "label preview", guarantee: "own URL\nper PR" },
      { name: "Merge", detail: "main", guarantee: "app-ci builds\nand signs" },
      { name: "dev", detail: "automatic", guarantee: "every new\nbuild" },
      { name: "test", detail: "automatic", guarantee: "after dev\nis healthy" },
      { name: "prod", detail: "Release", guarantee: "a person\ndecides", tone: "accent" },
    ]}
  />
);

export const deep_start: Record<string, ComponentType> = {
  "ds-on-your-computer": OnYourComputer,
  "ds-install-methods": InstallMethods,
  "ds-sign-in-once": SignInOnce,
  "ds-down-removes-keeps": DownRemovesKeeps,
  "ds-composition-fanout": CompositionFanout,
  "ds-composed-tree": ComposedTree,
  "ds-reconcile-loop": ReconcileLoop,
  "ds-config-boundary": ConfigBoundary,
  "ds-bind-flow": BindFlow,
  "ds-profiles": Profiles,
  "ds-config-size-order": ConfigSizeOrder,
  "nst-journey-install": JourneyInstall,
  "nst-journey-quick-start": JourneyQuickStart,
  "nst-journey-first-service": JourneyFirstService,
  "nst-journey-configuration": JourneyConfiguration,
  "nst-what-you-got": WhatYouGot,
  "nst-service-steps": ServiceSteps,
  "nst-sprawl-vs-platform": SprawlVsPlatform,
  "nst-bootstrap-handoff": BootstrapHandoff,
  "nst-self-service": SelfService,
  "nst-up-stages": UpStages,
  "nst-change-loop": ChangeLoop,
  "nst-local-access": LocalAccess,
  "nst-install-paths": InstallPaths,
  "nst-cloud-prep": CloudPrep,
  "nst-clusterconfig-readers": ClusterConfigReaders,
  "nst-config-workflow": ConfigWorkflow,
  "nst-app-environments": AppEnvironments,
  "nst-dev-loop": DevLoop,
};
