import type { ComponentType } from "react";
import { Box, Caption, C, Frame, Ladder, Pipeline, Stack, type Tone, Flow, Split } from "@/components/docs/diagram-kit";
/** Diagrams for the core-concepts pages. Registered in `diagrams/index.tsx`. */

/* ------------------------------------------------------------------ *
 * 6 D's lifecycle — a genuine cycle, so the coordinates are placed by
 * hand: five stages across the top, Decide beneath, and a return edge
 * from Decide back into Define.
 * ------------------------------------------------------------------ */

const DS_STAGES: { title: string; note: string; tone?: Tone }[] = [
  { title: "Define", note: "(what)", tone: "primary" },
  { title: "Design", note: "(how)" },
  { title: "Develop", note: "(build)" },
  { title: "Deliver", note: "(ship)" },
  { title: "Discover", note: "(observe)" },
];

function LifecycleLoop() {
  const w = 112;
  const gap = 38;
  const top = 44;
  const h = 54;
  const xs = DS_STAGES.map((_, i) => 16 + i * (w + gap));
  const last = xs[xs.length - 1];
  const decideY = 170;
  const returnY = decideY + 27;

  return (
    <Frame width={744} height={240}
      label="The 6 D's lifecycle: Define, Design, Develop, Deliver and Discover run in sequence, Discover feeds Decide, and Decide feeds the next Define — closing the loop.">
      {DS_STAGES.map((s, i) => (
        <Box key={s.title} x={xs[i]} y={top} w={w} h={h}
          title={s.title} lines={[s.note]} tone={s.tone} />
      ))}
      {DS_STAGES.slice(1).map((_, i) => (
        <line key={`e${i}`} x1={xs[i] + w + 6} y1={top + h / 2} x2={xs[i + 1] - 6}
          y2={top + h / 2} stroke={C.strong} strokeWidth={1.5}
          markerEnd="url(#dk-arrow)" />
      ))}

      <Box x={272} y={decideY} w={200} h={54} title="Decide"
        lines={["(learn & steer)"]} tone="accent" />

      {/* Discover ─▶ Decide */}
      <path d={`M ${last + w / 2} ${top + h} L ${last + w / 2} ${returnY} L 478 ${returnY}`}
        fill="none" stroke={C.strong} strokeWidth={1.5} markerEnd="url(#dk-arrow)" />

      {/* Decide ─▶ Define: the edge that makes this a loop, not a pipeline */}
      <path d={`M 272 ${returnY} L 72 ${returnY} L 72 ${top + h + 6}`}
        fill="none" stroke={C.primary} strokeWidth={1.5}
        markerEnd="url(#dk-arrow-primary)" />
      <Caption x={172} y={returnY - 8} anchor="middle" color={C.primary} weight={600}>
        feeds the next Define
      </Caption>
    </Frame>
  );
}

/* ------------------------------------------------------------------ *
 * The handoff artifact each phase produces.
 * ------------------------------------------------------------------ */

const HandoffArtifacts = () => (
  <Pipeline
    label="Each of the six phases hands the next one an artifact: a catalog entry and Project, an XRD and policy guardrail, source and tests in Git, a signed image and Argo CD Application, metrics logs traces and cost, then budgets scorecards and roadmap change."
    caption="Every arrow is an artifact you can review and revert."
    stages={[
      { name: "Define", guarantee: "catalog entry +\nProject", tone: "primary" },
      { name: "Design", guarantee: "XRD +\npolicy guardrail" },
      { name: "Develop", guarantee: "source + tests\nin Git" },
      { name: "Deliver", guarantee: "signed image +\nArgo CD Application" },
      { name: "Discover", guarantee: "metrics, logs,\ntraces, cost" },
      { name: "Decide", guarantee: "budgets, scorecards,\nroadmap change", tone: "accent" },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Deliver: git push through to promotion. Eight steps, so vertical.
 * ------------------------------------------------------------------ */

const DeliverChain = () => (
  <Ladder
    label="The Deliver chain: a git push drives Tekton and buildpacks, Cosign signs, Harbor stores, Kyverno admits only signed images, then ArgoCD syncs, Argo Rollouts does canary or blue-green, and Kargo promotes dev to test to prod."
    boxW={196}
    rungs={[
      { name: "git push", adds: [], tone: "primary" },
      { name: "Tekton + buildpacks", adds: [] },
      { name: "Cosign sign", adds: [] },
      { name: "Harbor", adds: [] },
      { name: "Kyverno admits", adds: ["only signed images"], tone: "accent" },
      { name: "ArgoCD", adds: ["sync"] },
      { name: "Argo Rollouts", adds: ["canary / blue-green"] },
      { name: "Kargo promotion", adds: ["dev → test → prod"] },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * The four layers.
 * ------------------------------------------------------------------ */

const LayerStack = () => (
  <Stack
    label="The four layers: Layer 0 infrastructure providers, Layer 1 cluster foundation, Layer 2 platform services, Layer 3 developer experience. Each layer depends only on the one below it."
    sideLabel="depends on"
    layers={[
      {
        id: "L3", name: "Developer Experience", tone: "accent",
        items: "Adhar Console (Backstage) · Adhar CLI · Headlamp · Hubble UI · Grafana",
      },
      {
        id: "L2", name: "Platform Services — GitOps packages", tone: "primary",
        items: "Security · Observability · Delivery · Data · AI (opt-in)",
      },
      {
        id: "L1", name: "Cluster Foundation — bootstrap, embedded manifests",
        items: "Cilium CNI + Gateway API · ArgoCD · Gitea · Crossplane control plane",
      },
      {
        id: "L0", name: "Infrastructure Providers",
        items: "Kind (local) · AWS · Azure · GCP · DigitalOcean · Civo · Custom",
      },
    ]}
  />
);

/** New diagrams from the docs rewrite. Every key is prefixed "ncc-". */

/* ---------------- architecture: the two-phase bootstrap ---------------- */
const Bootstrap = () => (
  <Ladder
    label="The two-phase bootstrap. Phase 1 is imperative: adhar up creates the cluster and the AdharPlatform resource, then the controller installs the foundation from manifests embedded in the binary — Gateway API CRDs, Cilium, the Cilium Gateway, ArgoCD and Gitea — seeds the Git repositories and applies the ApplicationSets. That is the handoff: in phase 2 ArgoCD syncs every enabled package from the in-cluster Gitea and keeps it reconciled. The same controller applies the Crossplane control plane after the ApplicationSets, so package delivery never waits for it."
    heading={["step", "what happens"]}
    caption="Phase 1 runs once per adhar up and is safe to re-run. Phase 2 never stops."
    width={780}
    boxW={236}
    rungs={[
      { name: "1 · Cluster", detail: "adhar up → provider", tone: "primary",
        adds: ["create the cluster, install the Adhar CRDs,", "write the AdharPlatform resource"] },
      { name: "1 · Foundation", detail: "embedded manifests, SSA",
        adds: ["Gateway API CRDs → Cilium → Cilium Gateway →", "(CNPG in HA mode) → ArgoCD → Gitea"] },
      { name: "1 · Seed Git", detail: "once, in Gitea",
        adds: ["adhar/packages and adhar/environments from the", "stack; adhar/adhar-templates as a pull mirror"] },
      { name: "1 · ApplicationSets", detail: "the handoff", tone: "accent",
        adds: ["ArgoCD repo credentials + the profile's", "ApplicationSet, re-applied on every pass"] },
      { name: "2 · GitOps", detail: "ArgoCD, continuous", tone: "primary",
        adds: ["one Application per enabled package, synced from", "Gitea with prune and self-heal"] },
      { name: "Crossplane control plane", detail: "after the ApplicationSets",
        adds: ["core, then XRDs, Compositions, Functions and", "provider configs — packages never wait on it"] },
    ]}
  />
);

/* ---------------- architecture + platform services: Git to cluster ---------------- */
const GitOpsPath = () => (
  <Flow
    label="The GitOps write path. You change the platform stack, a directory of pre-rendered package manifests. adhar upgrade shows the diff and pushes the stack to the adhar/packages repository in the in-cluster Gitea. The ApplicationSet keeps one list element per package and generates an ArgoCD Application for each element whose enabled label is the string true. ArgoCD syncs each Application into the adhar-system namespace with prune and self-heal, so disabling a package uninstalls it and a manual edit to the cluster is reverted."
    caption="Git is the only write path. An edit made directly on the cluster is reverted by self-heal."
    nodes={[
      { title: "platform stack", lines: ["packages + ApplicationSet", "(you edit here)"], tone: "primary" },
      { title: "Gitea", lines: ["adhar/packages", "in-cluster Git"] },
      { title: "ApplicationSet", lines: ["one element per package", 'selector: enabled="true"'] },
      { title: "Application", lines: ["one per enabled", "package"] },
      { title: "adhar-system", lines: ["workloads", "prune + self-heal"], tone: "accent" },
    ]}
    edges={[
      { label: "adhar upgrade", tone: "primary" },
      { label: "reads" },
      { label: "generates" },
      { label: "syncs" },
    ]}
    gap={64}
  />
);

/* ---------------- architecture: control plane vs data plane ---------------- */
const Planes = () => (
  <Split
    label="Control plane versus data plane. The control plane is the management cluster: it runs GitOps with ArgoCD and Gitea, Crossplane, Keycloak, the secrets root on OpenBao with External Secrets, the observability hub with Grafana, Mimir, Loki and Tempo, the Harbor registry, and the fleet controllers. A data plane is a workload cluster: it runs your applications plus a thin agent profile of metrics-server, Kyverno and its policies, Alloy collectors and an External Secrets agent. The control plane's ArgoCD deploys to every data plane, and telemetry flows back to the hub."
    caption="A fresh platform is one cluster with both roles. adhar upgrade split-planes separates them."
    width={760}
    left={{
      heading: "Control plane — management cluster",
      tone: "primary",
      items: [
        "GitOps: ArgoCD + Gitea",
        "Infrastructure APIs: Crossplane",
        "Identity: Keycloak",
        "Secrets root: OpenBao + External Secrets",
        "Observability hub: Grafana, Mimir, Loki, Tempo",
        "Registry: Harbor · fleet controllers",
      ],
      note: "Deploys to every data plane through ArgoCD",
    }}
    right={{
      heading: "Data plane — workload cluster",
      tone: "accent",
      items: [
        "Your applications",
        "metrics-server",
        "Kyverno + its policies",
        "Alloy collectors → the hub",
        "External Secrets agent",
        "Managed by a DataPlane resource",
      ],
      note: "Agents come from the workload ApplicationSet",
    }}
  />
);

/* ---------------- control plane: how a request becomes infrastructure ---------------- */
const SelfService = () => (
  <Flow
    label="How a self-service request becomes infrastructure. You create a composite resource, for example a Database, in your team namespace. The Kubernetes API server checks RBAC and validates it against the schema in the XRD. Crossplane matches the labels in spec.crossplane.compositionSelector to one Composition, or uses the XRD's default. The Composition runs a pipeline of functions that renders the composed resources: native objects such as a CloudNativePG Cluster, or managed resources that a provider turns into cloud API calls. Crossplane keeps reconciling them, and the credentials land in a Secret in the same namespace."
    caption="You write the first box. Crossplane produces everything to its right and keeps it reconciled."
    nodes={[
      { title: "XR", lines: ["kind: Database", "team namespace"], tone: "primary" },
      { title: "XRD", lines: ["RBAC + schema", "default Composition"] },
      { title: "Composition", lines: ["chosen by", "selector labels"] },
      { title: "function pipeline", lines: ["go-templating / KCL", "→ auto-ready"] },
      { title: "composed resources", lines: ["CNPG Cluster, RDS, …", "+ connection Secret"], tone: "accent" },
    ]}
    edges={[{ label: "apply", tone: "primary" }, { label: "selects" }, { label: "runs" }, { label: "renders" }]}
    gap={58}
  />
);

/* ---------------- control plane: install order ---------------- */
const CpInstallOrder = () => (
  <Ladder
    label="Control-plane install order: Crossplane core, then the composition RBAC, the XRDs, the Compositions, the composition Functions, the provider-kubernetes and provider-helm packages, their ClusterProviderConfigs, the day-2 Operations, and finally, on a cloud only, the active cloud family's providers and its ClusterProviderConfig. The whole sequence is gated on status.crossplane.controlPlaneApplied and retried until every step applies."
    heading={["step", "why it is here"]}
    caption="Gated on AdharPlatform status.crossplane.controlPlaneApplied; retried every pass until all of it applies."
    width={780}
    boxW={236}
    rungs={[
      { name: "Crossplane core", detail: "install.yaml / install-ha.yaml", tone: "primary",
        adds: ["started early so its image pull overlaps repo", "seeding; the controller waits for the Deployment"] },
      { name: "Composition RBAC", detail: "rbac/local-compose-rbac.yaml",
        adds: ["lets Crossplane create the objects Compositions", "render; without it local requests are forbidden"] },
      { name: "XRDs", detail: "configuration/xrd/",
        adds: ["the API types must exist before anything", "references them"] },
      { name: "Compositions", detail: "compositions/<domain>/",
        adds: ["one file per implementation, applied recursively"] },
      { name: "Functions", detail: "functions/functions.yaml",
        adds: ["kcl · go-templating · patch-and-transform ·", "auto-ready · python"] },
      { name: "Provider packages", detail: "provider-kubernetes · helm",
        adds: ["their CRDs register after the packages install"] },
      { name: "ClusterProviderConfigs", detail: "strict", tone: "accent",
        adds: ["kubernetes-provider · helm-provider; an empty", "list is an error, and the step retries"] },
      { name: "Operations", detail: "ops.crossplane.io",
        adds: ["CronOperation / WatchOperation for day-2 work"] },
      { name: "Active cloud only", detail: "provider family + default",
        adds: ["skipped on Kind; one cloud's providers, never all"] },
    ]}
  />
);

/* ---------------- control plane: imperative vs declarative provisioning ---------------- */
const TwoPaths = () => (
  <Split
    label="Two provisioning paths. The imperative path is a Go provider interface used by the CLI to create the management cluster and run cluster operations against it. The declarative path is the Crossplane control plane running on that cluster, which serves self-service infrastructure, including further clusters through the Cluster API, as ordinary Kubernetes objects."
    caption="A control plane cannot create the cluster it runs on, so the first cluster is imperative."
    width={740}
    left={{
      heading: "Imperative — the CLI",
      tone: "primary",
      items: [
        "Go provider interface",
        "aws · azure · gcp · digitalocean · civo",
        "kind · custom",
        "Creates the management cluster",
        "Cluster operations from adhar",
      ],
      note: "Runs on your machine",
    }}
    right={{
      heading: "Declarative — Crossplane",
      tone: "accent",
      items: [
        "XRDs + Compositions",
        "Requests are namespaced objects",
        "Databases, buckets, queues, …",
        "Further clusters: the Cluster API",
        "Reconciled continuously",
      ],
      note: "Runs on the management cluster",
    }}
  />
);

/* ---------------- platform services: enabling a package ---------------- */
const EnablePackage = () => (
  <Flow
    label="Enabling a package. adhar stack enable flips the package's enabled flag in the profile's ApplicationSet file and in the mirrored environment config, and changes nothing else. You review the change with git diff and adhar upgrade --diff-only. adhar upgrade then pushes the stack to Gitea and re-applies the ApplicationSet, which generates the package's ArgoCD Application. ArgoCD syncs it into adhar-system until it reports Synced and Healthy."
    caption="enable and disable only edit files. Nothing reaches the cluster until adhar upgrade."
    nodes={[
      { title: "adhar stack enable", lines: ["ApplicationSet file", "+ environment config"], tone: "primary" },
      { title: "review", lines: ["git diff", "adhar upgrade --diff-only"] },
      { title: "adhar upgrade", lines: ["push stack to Gitea", "re-apply ApplicationSet"] },
      { title: "Application", lines: ["generated for", "the package"] },
      { title: "Synced + Healthy", lines: ["workloads in", "adhar-system"], tone: "accent" },
    ]}
    edges={[{ label: "edits files" }, { label: "confirm" }, { label: "generates" }, { label: "ArgoCD syncs" }]}
    gap={62}
  />
);

/* ---------------- batch: the batch node pool ---------------- */
const BatchNodePool = () => (
  <Flow
    label="How batch runs reach a batch node pool. An environment's batchPool block in config.yaml (machineType, minNodes, maxNodes) makes the provider build a node group named batch, starting with minNodes nodes. Every pool node carries the label adhar.io/node-pool=batch and the taint adhar.io/batch=true:NoSchedule, so other pods stay off. While a pool node exists, the Kyverno policy adhar-batch-node-pool gives every batch run pod the toleration and a preferred affinity for the pool, so the run lands on the pool, or on a general node when the pool is full. When the environment's autoscaling is on, the node autoscaler adds pool nodes for waiting prod runs that set scaleUp, up to maxNodes, and removes idle ones down to minNodes."
    caption="No BatchJob changes. Runs prefer the pool; only waiting prod runs with scaleUp make it grow."
    nodes={[
      { title: "batchPool", lines: ["config.yaml, per environment", "machineType, min, max"], tone: "primary" },
      { title: "node group batch", lines: ["label adhar.io/node-pool=batch", "taint adhar.io/batch=true"] },
      { title: "adhar-batch-node-pool", lines: ["Kyverno: toleration +", "preferred affinity"] },
      { title: "run pod", lines: ["on the pool, or a", "general node if full"] },
      { title: "node autoscaler", lines: ["grows for scaleUp runs", "shrinks to minNodes"], tone: "accent" },
    ]}
    edges={[{ label: "builds" }, { label: "seen by" }, { label: "places" }, { label: "waiting runs" }]}
    gap={40}
  />
);

/* ---------------- batch: event history and the run-summary archive ---------------- */
const BatchHistory = () => (
  <Flow
    label="Where a batch job's history comes from. When a run changes state, the batch observer in the platform's controller manager publishes an adhar.batch CloudEvent on the event bus, which keeps events for 90 days. When a run ends, the observer also saves that final event as one JSON file in the adhar-batch-archive bucket on the platform's object store, where nothing expires unless a lifecycle rule is added. adhar batch history and the Console's History view read both and show an event that both hold once."
    caption="The bus has every event for 90 days. The archive keeps only how each run ended, for as long as you choose."
    nodes={[
      { title: "a run ends", lines: ["succeeded, failed,", "skipped or lost"], tone: "primary" },
      { title: "batch observer", lines: ["controller manager"] },
      { title: "adhar.batch topic", lines: ["every event", "kept 90 days"] },
      { title: "adhar-batch-archive", lines: ["final event per run", "kept until you decide"] },
      { title: "adhar batch history", lines: ["and Console History", "read both"], tone: "accent" },
    ]}
    edges={[{ label: "seen by" }, { label: "publishes" }, { label: "also saves" }, { label: "read by" }]}
    gap={40}
  />
);

/* ---------------- batch: local vs production profile ---------------- */
const BatchProfiles = () => (
  <Split
    label="What batch does in each bring-up profile. Local profile on Kind: core/adhar-batch is on, so BatchJobs, run templates, holds, restarts, backfills, calendars and per-job alerts all work; runs use the plain Kubernetes scheduler because Volcano is off; there is no Kafka event bus, no Argo Workflows, no Mimir and no RabbitMQ; the batch observer runs only when the platform was started with adhar up --in-cluster; and every container's CPU request is capped at 20m so the platform fits on one node. Production profile on a cloud or on-prem cluster: Volcano queues and gangs, adhar.batch events, the adhar-batch-steps workflow template, the Mimir-evaluated batch alerts and OTLP metrics are all on, and the observer always runs."
    caption="The BatchJob is the same file in both. What changes is what runs it and what watches it."
    width={760}
    left={{
      heading: "Local (Kind)",
      tone: "primary",
      items: [
        "BatchJobs, holds, restarts, backfill, calendars",
        "plain Kubernetes scheduler (Volcano off)",
        "no event bus, workflows, Mimir or RabbitMQ",
        "observer only with adhar up --in-cluster",
        "CPU requests capped at 20m",
      ],
    }}
    right={{
      heading: "Production (cloud, on-prem)",
      tone: "accent",
      items: [
        "everything on the left, plus:",
        "Volcano queues and gangs",
        "adhar.batch events and workflow steps",
        "Mimir alerts and OTLP metrics",
        "the batch observer always runs",
      ],
    }}
  />
);

/* ---------------- workflows: the two engines ---------------- */
const WfTwoEngines = () => (
  <Split
    label="The two workflow engines. Argo Workflows runs short workflows where every step is a pod: automation, BatchJob chains, platform maintenance tasks and game days, drawn and test-run in the Console's designer and operated with adhar workflow; it is on in the production profile. Temporal runs durable workflows that survive restarts and can wait for days or months for an approval, a signal or a timer, and undo finished steps with compensation; you write a DurableWorkflow in Argo's DAG words and the platform's interpreter runs it; it is off by default in both profiles."
    caption="Same DAG words in both. Pick the engine by how long a run lives and what it waits for."
    width={760}
    left={{
      heading: "Argo Workflows",
      tone: "primary",
      items: [
        "every step is a pod",
        "minutes to hours",
        "BatchJob chains, platform tasks, game days",
        "Console designer and adhar workflow",
        "on in the production profile",
      ],
    }}
    right={{
      heading: "Temporal — durable workflows",
      tone: "accent",
      items: [
        "survives restarts; waits days or months",
        "approvals, signals, timers",
        "compensation undoes finished steps",
        "a DurableWorkflow, run by the interpreter",
        "off by default in both profiles",
      ],
    }}
  />
);

/* ---------------- workflows: how a durable run happens ---------------- */
const WfDurablePath = () => (
  <Flow
    label="How a durable run happens. You create a DurableRun in your namespace. Kyverno admits it only if spec.actor is exactly you as the API server authenticated you. The namespace's interpreter, which runs in adhar-system, starts the run on Temporal: it reads the DurableWorkflow, checks its hash, validates it and freezes a copy in the run's history in the Temporal namespace ns.adhar. Each container, script or HTTP step then runs as a Kubernetes Job in your namespace. The interpreter writes Accepted and then Done back on the DurableRun."
    caption="People never call Temporal to change a run. Every action is an object, checked, then carried out."
    nodes={[
      { title: "DurableRun", lines: ["you create it", "in your namespace"], tone: "primary" },
      { title: "Kyverno", lines: ["spec.actor must", "be exactly you"] },
      { title: "interpreter", lines: ["adhar-system", "one per namespace"] },
      { title: "Temporal", lines: ["history in <ns>.adhar", "frozen workflow copy"] },
      { title: "step Jobs", lines: ["in your namespace", "status → Done"], tone: "accent" },
    ]}
    edges={[{ label: "create", tone: "primary" }, { label: "admits" }, { label: "starts run" }, { label: "runs steps" }]}
    gap={44}
  />
);

/* ---------------- workflows: inside a durable step pod ---------------- */
const WfStepPod = () => (
  <Pipeline
    label="Inside a durable step. An init container copies the small adhar-step helper from the platform image into a 64 Mi emptyDir. The main container runs your image, with adhar-step wrap running your command, as user 65532 with no API token. When the command ends, the helper writes the last 3 KiB of standard output and the declared output files to the termination message, at most 4 KiB, with values from Secrets hidden. The interpreter reads that message from the Job and records it in the run's history."
    caption="The termination message is the only part of a step that reaches the run's history."
    stages={[
      { name: "init: adhar-wrap", detail: "copies adhar-step", guarantee: "into a 64 Mi\nemptyDir", tone: "primary" },
      { name: "main: your image", detail: "adhar-step wrap -- cmd", guarantee: "user 65532,\nno API token" },
      { name: "termination message", detail: "result + outputs", guarantee: "at most 4 KiB,\nsecrets hidden" },
      { name: "interpreter", detail: "reads the Job", guarantee: "records it in\nthe run's history", tone: "accent" },
    ]}
  />
);

/* ---------------- workflows: two Temporal namespaces per namespace ---------------- */
const WfTenancy = () => (
  <Split
    label="Two Temporal namespaces for each Kubernetes namespace a Project owns. The namespace ns.adhar holds durable workflow runs, and only that namespace's interpreter may write to it. The namespace ns is for your own services that run Temporal workflow code, each connected by a DurableWorker with a credential that may write there and never to ns.adhar. People hold read access only, on their own project's namespaces. The Project composes a TemporalNamespace for each of its namespaces; nobody else may create one."
    caption="Example: the dev namespace gets dev.adhar and dev. A dot never appears in a Kubernetes namespace name."
    width={760}
    left={{
      heading: "<ns>.adhar — durable workflow runs",
      tone: "primary",
      items: [
        "DurableWorkflow runs",
        "only the interpreter may write",
        "people: read only",
        "kept 72h dev, 7d test, 30d prod",
      ],
    }}
    right={{
      heading: "<ns> — your own workflow code",
      tone: "accent",
      items: [
        "services with a Temporal SDK",
        "each connected by a DurableWorker",
        "its credential: <ns> only",
        "people: read only",
      ],
    }}
  />
);

/* ---------------- models: how a request reaches a self-hosted model ---------------- */
const ModelRequestPath = () => (
  <Flow
    label="How a request reaches a self-hosted model. A caller sends an OpenAI-style request with model set to a local name, such as local/default, to the AI gateway at ai.your-domain/v1 with a Keycloak token. The gateway copies the model name from the request body into the x-model header and matches the HTTPRoute the Model composed for that name. The route sends it to the Service model-name on port 8000, and the engine pod on the models node pool answers."
    caption="Only a Model in adhar-system gets a route on the gateway. A team's Model is reached at its own Service."
    nodes={[
      { title: "caller", lines: ['"model": "local/fast"', "OpenAI dialect"], tone: "primary" },
      { title: "AI gateway", lines: ["ai.<host>/v1", "sign-in, guards, budgets"] },
      { title: "HTTPRoute", lines: ["model-<name>", "x-model == served name"] },
      { title: "Service", lines: ["model-<name>:8000", "/v1 and /metrics"] },
      { title: "engine pod", lines: ["vLLM or llama.cpp", "on the models pool"], tone: "accent" },
    ]}
    edges={[{ label: "POST /v1/…", tone: "primary" }, { label: "by name" }, { label: "routes" }, { label: "serves" }]}
    gap={44}
  />
);

/* ---------------- models: the two engines ---------------- */
const ModelEngines = () => (
  <Split
    label="The two engines a Model can run on. vLLM serves the source.huggingface weights on a GPU and is chosen when a Ready node of the models pool has a GPU. llama.cpp serves the source.gguf file, a smaller quantised copy of the weights, on the node's CPUs. With engine auto and both sources given, the cluster decides; a GPU node that appears later moves the model to vLLM."
    caption="engine: auto picks from the cluster's nodes. engine: vllm or llamacpp pins one."
    width={760}
    left={{
      heading: "vLLM — on a GPU",
      tone: "primary",
      items: [
        "serves source.huggingface",
        "chosen when a models node has a GPU",
        "gpus per replica, default 1",
        "fast; takes a whole GPU",
      ],
    }}
    right={{
      heading: "llama.cpp — on CPUs",
      tone: "accent",
      items: [
        "serves source.gguf (quantised)",
        "chosen when there is no GPU",
        "memory request from minMemory",
        "slower; runs on any models node",
      ],
    }}
  />
);

/* ---------------- models: what happens after you apply a Model ---------------- */
const ModelLifecycle = () => (
  <Pipeline
    label="What happens after you apply a Model. Crossplane composes a cache volume, a Deployment, a Service, a ServiceMonitor and alerts. The download init container fetches the pinned weights into the cache volume once; a restart reuses them. The engine then loads the weights; its health check answers only when the model is loaded. When every replica is ready the Model is Ready and its phase is Serving."
    caption="kubectl logs deploy/model-<name> -c download shows the download; -c server shows the engine."
    stages={[
      { name: "Model", detail: "you apply it", guarantee: "checked by the\nAPI server", tone: "primary" },
      { name: "composed", detail: "PVC, Deployment, Service", guarantee: "plus monitor\nand alerts" },
      { name: "download", detail: "init container", guarantee: "pinned weights,\nfetched once" },
      { name: "load", detail: "engine starts", guarantee: "/health answers\nwhen loaded" },
      { name: "Serving", detail: "Ready=True", guarantee: "every replica\nready", tone: "accent" },
    ]}
  />
);

/* ---------------- models: how adhar up picks the models node ---------------- */
const ModelPoolChoice = () => (
  <Ladder
    label="How adhar up picks the models node with placement auto. First it looks for the smallest GPU machine that holds the largest model and that the account has GPU quota for. If there is none, it takes the high-memory CPU node, but only if every model in the catalog fits on it. If neither fits the account, it skips the pool and turns self-hosted models off for that bring-up, with a warning. placement gpu or cpu forces one choice and fails the preflight instead of skipping."
    heading={["adhar up asks", "what happens"]}
    caption="Nothing is written back to config.yaml: the next adhar up decides again."
    width={760}
    boxW={240}
    rungs={[
      { name: "GPU quota?", detail: "smallest GPU that fits", tone: "primary",
        adds: ["yes: build a GPU node;", "vLLM serves the big model"] },
      { name: "CPU node holds it?", detail: "8 vCPU / 64 GiB type",
        adds: ["yes: build the CPU node;", "llama.cpp serves every model"] },
      { name: "neither fits", detail: "placement auto only", tone: "accent",
        adds: ["no pool; models off for this", "bring-up; a warning says why"] },
    ]}
  />
);

/* ---------------- Adhar AI: the layers, from the ways in to the models ---------------- */
const AiSurfaces = () => (
  <Stack
    label="The parts of Adhar AI, top to bottom. People and programs come in through the adhar ai CLI, the Console assistant, an IDE or other MCP client, k8sgpt, PR-Agent and their own agents. The adhar-ai package runs the agent runtime and eight MCP tool servers, which read the platform and open Gitea pull requests. Every model call and every federated tool call passes the AI gateway, agentgateway, which checks identity, applies guardrails and budgets, routes by model name and records a trace. Underneath are the models: the platform's own local models and, if you add a key, an external provider."
    caption="Every arrow into a model or a federated tool goes through the gateway. Nothing calls a provider directly."
    width={760}
    layers={[
      { name: "Ways in", items: "adhar ai CLI · Console assistant · IDE / MCP client · k8sgpt · PR-Agent · your agents", tone: "primary" },
      { name: "Agents and tools (adhar-ai)", items: "agent runtime · 8 MCP tool servers · knowledge search · Gitea pull requests" },
      { name: "AI gateway (agentgateway)", items: "who are you · may you · guardrails · budgets · route by model name · traces", tone: "accent" },
      { name: "Models", items: "local/* (the platform's own) · claude-* · gpt-* / openai/* (with a key)" },
    ]}
  />
);

/* ---------------- Adhar AI: what the gateway does to one request ---------------- */
const AiGatewayChecks = () => (
  <Pipeline
    label="What the AI gateway does to one model request. It checks the token: a Keycloak login or a Kubernetes ServiceAccount token made for the gateway. It checks the caller may make the call: the platform-developer or platform-admin group, or a grant for that service. It masks secrets in the prompt and counts personal data. It counts the request against the caller's budget and answers 429 when the budget is used up. Then it reads the model name from the request and sends it to the matching model."
    caption="A failed check stops the request: 401 for no or bad token, 403 for no permission, 429 for no budget left."
    stages={[
      { name: "token", detail: "Keycloak or SA", guarantee: "401 if missing\nor not valid", tone: "primary" },
      { name: "permission", detail: "group or grant", guarantee: "403 if not\nallowed" },
      { name: "guardrails", detail: "mask secrets", guarantee: "personal data\ncounted, not blocked" },
      { name: "budget", detail: "requests, tokens", guarantee: "429 when\nused up" },
      { name: "route", detail: "by model name", guarantee: "local/*, claude-*,\ngpt-*", tone: "accent" },
    ]}
  />
);

/* ---------------- Adhar AI: the autonomy ladder ---------------- */
const AiAutonomy = () => (
  <Ladder
    label="The four autonomy levels, from least to most freedom. read-only: the agent gets no write tool. suggest, the default: it may propose one change, and the run then stops for a person. approve-to-apply: it may keep working after a proposal to check it; a person still merges every pull request. scoped: it runs unattended but only inside a narrower allow-list, which is empty by default, so it may write nothing until an operator fills it in."
    heading={["level", "what the agent may do"]}
    caption="The level set in Git is a ceiling. A run may ask for less, never more."
    width={760}
    boxW={210}
    rungs={[
      { name: "read-only", detail: "look and answer",
        adds: ["no write tool is offered at all"] },
      { name: "suggest", detail: "the default", tone: "primary",
        adds: ["one proposal, then the run stops", "so a person reads one change"] },
      { name: "approve-to-apply", detail: "keep going",
        adds: ["keeps working to check its proposal;", "a person still merges every one"] },
      { name: "scoped", detail: "unattended", tone: "accent",
        adds: ["only inside writePolicy.scoped,", "which is empty until you fill it"] },
    ]}
  />
);

/* ---------------- Adhar AI: one MCP tool call, from client to platform ---------------- */
function AiMcpPath() {
  const gx = 420; // left edge of both server groups
  const gw = 244;
  const bw = 106;
  const bh = 38;
  const col = [gx + 10, gx + 10 + bw + 10];
  const readY = 14;
  const writeY = 186;
  const rows = (top: number) => [top + 30, top + 30 + bh + 10];
  const read = ["cluster", "observability", "cost", "delivery"];
  const write = ["gitops", "provision", "security", "catalog"];
  const rx = 700;
  const arrow = { stroke: C.strong, strokeWidth: 1.5, fill: "none", markerEnd: "url(#dk-arrow)" };

  return (
    <Frame width={830} height={360} minWidth={640}
      label="One MCP tool call. An MCP client, such as Claude Code, an IDE or adhar ai mcp, sends a request with a bearer token to the AI gateway at mcp.<host>/mcp. The gateway checks the token and filters the tools by the caller's Keycloak group. platform-developer and platform-admin may use the four read-only servers: cluster, observability, cost and delivery. Only platform-admin may use the four servers that can open pull requests: gitops, provision, security and catalog. The servers read the platform's APIs with the shared adhar-ai account, and the write servers open pull requests in Gitea as adhar-ai-bot.">
      <Box x={16} y={140} w={150} h={76} title="MCP client"
        lines={["Claude Code, IDE,", "adhar ai mcp"]} tone="primary" />
      <line x1={170} y1={178} x2={206} y2={178} {...arrow} />
      <Caption x={188} y={168} anchor="middle">token</Caption>

      <Box x={210} y={116} w={172} h={124} title="AI gateway"
        lines={["mcp.<host>/mcp", "checks the token,", "shows each group", "only its servers"]} tone="accent" />
      <path d={`M 386 160 L 400 160 L 400 ${readY + 70} L ${gx - 4} ${readY + 70}`} {...arrow} />
      <path d={`M 386 198 L 400 198 L 400 ${writeY + 70} L ${gx - 4} ${writeY + 70}`} {...arrow} />

      <rect x={gx} y={readY} width={gw} height={136} rx={12} fill="none"
        stroke={C.line} strokeWidth={1.25} strokeDasharray="5 4" />
      <Caption x={gx + 12} y={readY + 19} weight={600}>developer and admin: read only</Caption>
      {read.map((name, i) => (
        <Box key={name} x={col[i % 2]} y={rows(readY)[Math.floor(i / 2)]} w={bw} h={bh}
          title={name} titleSize={12} />
      ))}

      <rect x={gx} y={writeY} width={gw} height={136} rx={12} fill="none"
        stroke={C.line} strokeWidth={1.25} strokeDasharray="5 4" />
      <Caption x={gx + 12} y={writeY + 19} weight={600}>admin only: reads and one write</Caption>
      {write.map((name, i) => (
        <Box key={name} x={col[i % 2]} y={rows(writeY)[Math.floor(i / 2)]} w={bw} h={bh}
          title={name} titleSize={12} />
      ))}

      <Box x={rx} y={40} w={114} h={96} title="platform APIs"
        lines={["Kubernetes,", "Prometheus,", "Loki, Tempo,", "OpenCost"]} titleSize={12} />
      <Box x={rx} y={232} w={114} h={76} title="Gitea"
        lines={["pull request", "by adhar-ai-bot"]} tone="accent" titleSize={12} />
      <line x1={gx + gw + 4} y1={readY + 70} x2={rx - 4} y2={readY + 70} {...arrow} />
      <Caption x={(gx + gw + rx) / 2} y={readY + 62} anchor="middle">read</Caption>
      <line x1={gx + gw + 4} y1={writeY + 84} x2={rx - 4} y2={writeY + 84} {...arrow} />
      <Caption x={(gx + gw + rx) / 2} y={writeY + 76} anchor="middle">PR</Caption>
      <line x1={gx + gw + 4} y1={writeY + 40} x2={rx - 4} y2={128}
        stroke={C.strong} strokeWidth={1.5} strokeDasharray="4 4" markerEnd="url(#dk-arrow)" />

      <Caption x={16} y={348}>
        A tool you may not use is left out of your list. Every server reads with the shared adhar-ai account.
      </Caption>
    </Frame>
  );
}

/* ---------------- Adhar AI: how an agent's change reaches the cluster ---------------- */
const AiWritePath = () => (
  <Flow
    label="How a change proposed by an agent reaches the cluster. The agent calls a write tool, such as propose_change. The tool opens a pull request in the platform's Gitea, as the adhar-ai-bot account, on a branch named adhar-ai/ and only in the packages or environments repositories. A person reviews and merges it. Argo CD then applies the merged change to the cluster, exactly as it does for a person's change."
    caption="The agent holds no credential that can change the cluster. Its only write is a pull request."
    nodes={[
      { title: "agent", lines: ["calls a write tool", "propose_change"], tone: "primary" },
      { title: "Gitea pull request", lines: ["by adhar-ai-bot", "packages / environments"] },
      { title: "a person", lines: ["reviews", "and merges"] },
      { title: "Argo CD", lines: ["applies what", "Git now says"] },
      { title: "cluster", lines: ["changed only", "from Git"], tone: "accent" },
    ]}
    edges={[{ label: "opens", tone: "primary" }, { label: "review" }, { label: "merge" }, { label: "sync" }]}
    gap={44}
  />
);

export const core_concepts = {
  "cc-lifecycle-loop": LifecycleLoop,
  "cc-handoff-artifacts": HandoffArtifacts,
  "cc-deliver-chain": DeliverChain,
  "cc-layer-stack": LayerStack,
  "ncc-bootstrap": Bootstrap,
  "ncc-gitops-path": GitOpsPath,
  "ncc-planes": Planes,
  "ncc-self-service": SelfService,
  "ncc-cp-install-order": CpInstallOrder,
  "ncc-two-paths": TwoPaths,
  "ncc-enable-package": EnablePackage,
  "ncc-wf-two-engines": WfTwoEngines,
  "ncc-wf-durable-path": WfDurablePath,
  "ncc-wf-step-pod": WfStepPod,
  "ncc-wf-tenancy": WfTenancy,
  "ncc-model-request-path": ModelRequestPath,
  "ncc-model-engines": ModelEngines,
  "ncc-model-lifecycle": ModelLifecycle,
  "ncc-model-pool-choice": ModelPoolChoice,
  "ncc-ai-surfaces": AiSurfaces,
  "ncc-ai-gateway": AiGatewayChecks,
  "ncc-ai-autonomy": AiAutonomy,
  "ncc-ai-write-path": AiWritePath,
  "ncc-ai-mcp-path": AiMcpPath,
  "nsv-batch-node-pool": BatchNodePool,
  "nsv-batch-history": BatchHistory,
  "nsv-batch-profiles": BatchProfiles,
} as Record<string, ComponentType>;
