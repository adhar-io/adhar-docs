import type { ComponentType } from "react";
import { Box, C, Caption, Flow, Frame, GroupBox, Ladder, Pipeline, Split } from "@/components/docs/diagram-kit";
/** Diagrams owned by the howto-b pages. Every key is prefixed "hb-". */

/* ------------------------------------------------------------------ *
 * Backup and Restore
 * ------------------------------------------------------------------ */

/* Three producers feed one bucket, which production repoints off-cluster. */
function BackupCoverage() {
  const arrow = (x1: number, y1: number, x2: number, y2: number) => (
    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={C.strong} strokeWidth={1.5}
      markerEnd="url(#dk-arrow)" />
  );
  return (
    <Frame
      width={790}
      height={292}
      label="Velero schedules, opt-in Velero file backup and CloudNativePG WAL archiving all write to the adhar-backups bucket, under velero/ and cnpg/<cluster>/ prefixes. In production that bucket is repointed at off-cluster object storage."
    >
      <Box x={8} y={24} w={262} h={62} title="Velero Schedules"
        lines={["adhar-platform-daily  02:00", "adhar-cluster-weekly  Sun 03:00"]} />
      <Box x={8} y={100} w={262} h={62} title="Velero file backup"
        lines={["opt-in per pod volume", "(Gitea's data volume ships opted in)"]} />
      <Box x={8} y={176} w={262} h={62} title="CloudNativePG"
        lines={["WAL archived continuously", "base backup daily 01:30 UTC"]} />

      {arrow(272, 55, 336, 110)}
      {arrow(272, 131, 336, 131)}
      {arrow(272, 207, 336, 152)}

      <Box x={340} y={70} w={232} h={122} title="adhar-backups" tone="primary"
        lines={["velero/   objects + files", "cnpg/<cluster>/  base + WAL", "", "default: in-cluster RustFS"]} />

      <line x1={576} y1={131} x2={608} y2={131} stroke={C.strong} strokeWidth={1.5}
        strokeDasharray="4 4" markerEnd="url(#dk-arrow)" />
      <Box x={612} y={92} w={170} h={78} title="off-cluster store" tone="accent"
        lines={["S3 / Spaces / GCS", "(production)"]} />
      <Caption x={697} y={188} anchor="middle">repoint BSL + barman</Caption>
      <Caption x={697} y={202} anchor="middle">destinationPath</Caption>

      <Caption x={8} y={266}>
        Not in the bucket on purpose: Git content (the source of truth) and Crossplane state
      </Caption>
      <Caption x={8} y={282}>
        (managed resources reconverge from the XRs in Git).
      </Caption>
    </Frame>
  );
}

const RestoreDrill = () => (
  <Pipeline
    label="A namespace restore drill: back up the namespace, restore it into a scratch namespace with namespaceMapping, verify objects and data there, then delete the scratch namespace."
    caption="The live namespace is never touched — the drill proves the backup without risking what it protects."
    stages={[
      { name: "1 · back up", detail: "Backup, one namespace", guarantee: "phase Completed" },
      { name: "2 · restore aside", detail: "namespaceMapping", guarantee: "live objects untouched" },
      { name: "3 · verify", detail: "orders-drill", guarantee: "objects + data present", tone: "primary" },
      { name: "4 · clean up", detail: "delete orders-drill", guarantee: "nothing left behind", tone: "accent" },
    ]}
  />
);

const CnpgRecovery = () => (
  <Flow
    label="A CloudNativePG database archives WAL and base backups to the bucket; a new cluster with bootstrap.recovery replays them to the latest WAL or to a recoveryTarget time."
    caption="Recover into a NEW cluster name; the original keeps running until you choose to cut over."
    nodes={[
      { title: "payments-db", lines: ["running cluster", "WAL + daily base"] },
      { title: "adhar-backups", lines: ["cnpg/payments-db/"], tone: "primary" },
      { title: "payments-db-restore", lines: ["bootstrap.recovery", "optional recoveryTarget"], tone: "accent" },
    ]}
    edges={[{ label: "archive" }, { label: "replay" }]}
  />
);

/* ------------------------------------------------------------------ *
 * Run a Multi-Cluster Fleet
 * ------------------------------------------------------------------ */

function FleetTopology() {
  const rows = [
    { y: 40, title: "Gitea + ArgoCD", line: "Git is desired state; ArgoCD syncs it" },
    { y: 104, title: "Crossplane", line: "Cluster XR → DOKS / EKS / GKE / AKS" },
    { y: 168, title: "DataPlane controller", line: "registers, wires the hub, joins mesh" },
  ];
  return (
    <Frame
      width={800}
      height={352}
      label="The management cluster runs Gitea and ArgoCD, Crossplane, the DataPlane controller and the Mimir, Loki and Tempo observability hub. Workload clusters run only the thin agent profile and your applications. ArgoCD syncs every plane, Crossplane provisions cloud clusters, and every plane ships telemetry back to the hub."
    >
      <GroupBox x={8} y={8} w={384} h={316} label="management cluster — control plane" />
      {rows.map((r) => (
        <Box key={r.title} x={26} y={r.y} w={348} h={52} title={r.title} lines={[r.line]} />
      ))}
      <Box x={26} y={232} w={348} h={52} title="Mimir · Loki · Tempo" tone="primary"
        lines={["the observability hub (stores, Grafana)"]} />

      <GroupBox x={500} y={8} w={292} h={150} label="workload cluster (adopted)" />
      <Box x={516} y={40} w={260} h={102} title="thin profile"
        lines={["kyverno + policies, alloy", "external-secrets, metrics-server", "+ your applications"]} />

      <GroupBox x={500} y={174} w={292} h={150} label="workload cluster (Cluster XR)" />
      <Box x={516} y={206} w={260} h={102} title="thin profile"
        lines={["kyverno + policies, alloy", "external-secrets, metrics-server", "+ your applications"]} />

      {/* ArgoCD syncs the planes */}
      <line x1={376} y1={66} x2={512} y2={66} stroke={C.primary} strokeWidth={1.5}
        markerEnd="url(#dk-arrow-primary)" />
      <Caption x={444} y={58} anchor="middle" color={C.primary} weight={600}>sync</Caption>

      {/* Crossplane provisions the cloud cluster */}
      <path d="M 376 130 L 466 130 L 466 226 L 512 226" fill="none" stroke={C.strong}
        strokeWidth={1.5} markerEnd="url(#dk-arrow)" />
      <Caption x={421} y={122} anchor="middle">provision</Caption>

      {/* Telemetry flows back to the hub */}
      <path d="M 512 290 L 436 290 L 436 258 L 378 258" fill="none" stroke={C.strong}
        strokeWidth={1.5} strokeDasharray="4 4" markerEnd="url(#dk-arrow)" />
      <Caption x={474} y={306} anchor="middle">telemetry</Caption>

      <Caption x={8} y={344}>
        Every plane is synced by ArgoCD and ships telemetry to the hub; only Cluster-XR planes are built by Crossplane.
      </Caption>
    </Frame>
  );
}

/* ------------------------------------------------------------------ *
 * Upgrade the Platform
 * ------------------------------------------------------------------ */

const UpgradePhases = () => (
  <Ladder
    label="The upgrade sequence: pre-flight, a diff-only preview, phase one converging the foundation with server-side apply, phase two force-pushing the stack on confirmation, an expected OutOfSync storm, and finally every application Healthy and Synced."
    heading={["step", "what it does"]}
    width={800}
    boxW={256}
    rungs={[
      { name: "pre-flight", detail: "backup · health · staging", adds: ["fresh backup verified, every app Healthy/Synced,", "the same release already proven on staging"] },
      { name: "adhar upgrade --diff-only", detail: "changes nothing", adds: ["clones packages + environments from Gitea and", "diffs them against your local stack directory"], tone: "primary" },
      { name: "phase 1 · foundation", detail: "server-side apply", adds: ["gateway-api-crds → cilium → gateway → (cnpg, HA) →", "argocd → gitea → crossplane → controller-manager"] },
      { name: "phase 2 · stack", detail: "force-push on confirm", adds: ["pushes the stack, re-applies the ApplicationSet,", "requests an ArgoCD refresh"] },
      { name: "OutOfSync storm", detail: "expected, transient", adds: ["every app tracks the packages monorepo, so every", "app re-compares after any push — expected"] },
      { name: "Healthy / Synced", detail: "adhar get status", adds: ["judge health only after the storm drains"], tone: "accent" },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Preview Environments
 * ------------------------------------------------------------------ */

const PreviewMatrix = () => (
  <Flow
    label="The preview ApplicationSet is a matrix: the Gitea scmProvider generator selects repositories whose default branch has preview/kustomization.yaml, the pullRequest generator selects their open pull requests labelled preview, and each pair becomes one Application."
    caption="One ApplicationSet for the whole adhar org — opting in is a file in the repo plus a label on the PR."
    nodes={[
      { title: "scmProvider", lines: ["repos in org adhar with", "preview/kustomization.yaml"] },
      { title: "pullRequest", lines: ["open PRs on each repo", "labelled preview"] },
      { title: "Application", lines: ["<repo>-pr-<number>"], tone: "accent" },
    ]}
    edges={[{ label: "× (matrix)" }, { label: "one per pair" }]}
  />
);

const PreviewLifecycle = () => (
  <Ladder
    label="Preview lifecycle: labelling a PR fires the Gitea webhook, Tekton app-ci builds the head SHA into Harbor, the ApplicationSet generator polls every 60 seconds and creates the Application, ArgoCD syncs the preview overlay into its own namespace with its own hostname, Kyverno stamps a quota and limit range, and closing the PR prunes everything."
    heading={["event", "result"]}
    width={800}
    boxW={238}
    rungs={[
      { name: "label PR preview", detail: "Gitea org webhook", adds: ["pull_request event → Tekton app-ci EventListener"], tone: "primary" },
      { name: "app-ci builds head", detail: "library/<repo>:<sha>", adds: ["image pushed to Harbor; no writeback to main"] },
      { name: "generator polls", detail: "requeueAfterSeconds: 60", adds: ["the matrix now yields this PR →", "Application <repo>-pr-<number> is created"] },
      { name: "ArgoCD syncs preview/", detail: "at the head SHA", adds: ["namespace preview-<repo>-<number>, image tag = SHA,", "HTTPRoute host <repo>-pr-<number>.<domain>"] },
      { name: "Kyverno stamps", detail: "preview-quota / -limits", adds: ["ResourceQuota + LimitRange on the namespace"] },
      { name: "close · merge · unlabel", detail: "finalizer cascade", adds: ["Application deleted; its resources and the", "namespace are pruned — no reaper job"], tone: "accent" },
    ]}
  />
);

/** New diagrams from the docs rewrite. Every key is prefixed "ngb-". */

/* ------------------------------------------------------------------ *
 * Backup and Restore
 * ------------------------------------------------------------------ */

/* Why a healthy Velero can still fail every backup: validation runs against the store. */
const BackupValidation = () => (
  <Flow
    label="Velero validates every Backup against its BackupStorageLocation. The ExternalSecret velero-s3-credentials produces the credential Secret; with it the default BackupStorageLocation reports Available against the adhar-backups bucket, and a Backup can reach Completed. Without the Secret the location is Unavailable and every Backup ends in FailedValidation, while the Velero Deployment still looks healthy."
    caption="Break any link and every backup ends in FailedValidation, while the Velero Deployment stays healthy."
    nodes={[
      { title: "ExternalSecret", lines: ["velero-s3-credentials"] },
      { title: "Secret", lines: ["object-store", "credentials"] },
      { title: "BackupStorageLocation", lines: ["default · Available", "bucket adhar-backups"], tone: "primary" },
      { title: "Backup", lines: ["validated, then", "Completed"], tone: "accent" },
    ]}
    edges={[{ label: "produces" }, { label: "authenticates" }, { label: "validates" }]}
  />
);

/* ------------------------------------------------------------------ *
 * Run a Multi-Cluster Fleet
 * ------------------------------------------------------------------ */

/* Two ways to bring a cluster into the fleet. */
const FleetTwoApis = () => (
  <Split
    label="Two APIs bring a cluster into the fleet. A Cluster is a namespaced Crossplane composite resource that builds a cloud cluster, publishes its kubeconfig, registers it with ArgoCD as cluster-<name> and lands the thin profile. A DataPlane is a cluster-scoped fleet resource reconciled by the DataPlane controller: it registers the plane as dp-<name>-cluster, wires the observability hub, joins Cluster Mesh and Karmada, and is what adhar fleet operates on."
    caption="Use one per cluster: each writes its own ArgoCD cluster Secret."
    width={780}
    left={{
      heading: "Cluster — builds a cluster",
      tone: "primary",
      items: [
        "Crossplane composite resource, namespaced",
        "Provisions DOKS, EKS, GKE, AKS, Civo, vcluster",
        "Publishes Secret <name>-kubeconfig",
        "ArgoCD Secret cluster-<name>",
        "Thin profile lands on it",
      ],
      note: "Not listed by adhar fleet.",
    }}
    right={{
      heading: "DataPlane — governs a plane",
      tone: "accent",
      items: [
        "Fleet resource, cluster-scoped",
        "Modes: composite, vcluster, adopt",
        "ArgoCD Secret dp-<name>-cluster",
        "Wires the observability hub",
        "Cluster Mesh, Karmada, adhar fleet",
      ],
      note: "mode: composite creates the Cluster for you.",
    }}
  />
);

/* From a Cluster in Git to the thin profile running on a new cluster. */
const ClusterProvisioning = () => (
  <Ladder
    label="Provisioning a workload cluster: a committed Cluster resource is composed by Crossplane into a DOKS cluster, its kubeconfig is published as a Secret in adhar-system, an ArgoCD cluster Secret is created with the adhar.io labels, and the adhar-workload-clusters ApplicationSet lands the thin profile on it."
    heading={["what happens", "what you can observe"]}
    width={800}
    boxW={246}
    caption="You commit the first rung. Crossplane and ArgoCD do the rest."
    rungs={[
      { name: "Cluster in Git", detail: "platform.adhar.io/v1alpha1", adds: ["kind Cluster, provider DIGITALOCEAN_DOKS;", "the provider label picks the composition"], tone: "primary" },
      { name: "Crossplane composes", detail: "cluster-digitalocean-doks", adds: ["DOKS cluster and node pool;", "phase Pending → Provisioning → Available"] },
      { name: "kubeconfig published", detail: "<name>-kubeconfig", adds: ["Secret in adhar-system, re-rendered on every", "reconcile so expiring credentials stay fresh"] },
      { name: "ArgoCD registration", detail: "Secret cluster-<name>", adds: ["labels adhar.io/cluster, adhar.io/dataplane,", "adhar.io/dataplane-mode=composite"] },
      { name: "thin profile lands", detail: "adhar-workload-clusters", adds: ["one Application per agent, named <cluster>-<package>"], tone: "accent" },
    ]}
  />
);

/* Hub-and-spoke telemetry: what a spoke needs to reach the hub. */
const FleetTelemetry = () => (
  <Flow
    label="Hub-and-spoke telemetry: Alloy on a workload cluster reads the HUB_ keys from the observability-hub ConfigMap and pushes to the management cluster's Gateway hostnames for Mimir, Loki and Tempo. Those routes sit behind oauth2-proxy in bearer mode, which accepts a Keycloak access token for the mimir, loki or tempo client. The data is stored on the hub under the spoke's cluster name and queried from one Grafana."
    caption="A spoke stores nothing. It needs the hub's external URLs and a bearer token."
    nodes={[
      { title: "Alloy (spoke)", lines: ["ConfigMap", "observability-hub"], tone: "primary" },
      { title: "hub Gateway", lines: ["mimir. loki. tempo.", "<host>"] },
      { title: "oauth2-proxy", lines: ["bearer mode", "Keycloak token"] },
      { title: "Mimir · Loki · Tempo", lines: ["labelled with the", "spoke's cluster name"] },
      { title: "Grafana", lines: ["one query,", "every cluster"], tone: "accent" },
    ]}
    edges={[{ label: "HUB_* URLs" }, {}, { label: "authorised" }, { label: "query" }]}
  />
);

/* How adhar fleet upgrade rolls a version across DataPlanes. */
const FleetUpgradeWaves = () => (
  <Flow
    label="adhar fleet upgrade plans waves across the registered DataPlanes. A dry run prints the plan. The canary wave upgrades the least-loaded plane first by editing spec.infrastructure.version. The command waits for the wave to become Ready, up to the wave timeout, then proceeds through batches. It stops when a plane that was Ready stops being Ready, and with rollback-on-failure it restores the previous version on planes that regressed."
    caption="Stops when a plane that was Ready regresses. --rollback-on-failure restores its previous version."
    nodes={[
      { title: "plan", lines: ["--dry-run prints", "the waves"], tone: "primary" },
      { title: "canary wave", lines: ["--canary 1", "least-loaded plane"] },
      { title: "wait for Ready", lines: ["--wave-timeout", "default 20m"] },
      { title: "batches", lines: ["--batch-size", "planes per wave"] },
      { title: "fleet upgraded", lines: ["every plane on", "--to-version"], tone: "accent" },
    ]}
    edges={[{ label: "confirm" }, { label: "edit version" }, { label: "healthy" }, { label: "repeat" }]}
  />
);

/* ------------------------------------------------------------------ *
 * Upgrade the Platform
 * ------------------------------------------------------------------ */

const UpgradePhasesDoc = () => (
  <Ladder
    label="The upgrade sequence: pre-flight, a diff-only preview that changes nothing, phase one converging the foundation with server-side apply, phase two force-pushing the stack after confirmation, ArgoCD re-comparing every application, and finally every application Synced and Healthy."
    heading={["step", "what it does"]}
    width={800}
    boxW={256}
    caption="Only the two phase rungs change the cluster. Everything above them is reversible."
    rungs={[
      { name: "pre-flight", detail: "backup · health · staging", adds: ["a backup that restores, every app Synced/Healthy,", "the same release already run on staging"] },
      { name: "adhar upgrade --diff-only", detail: "changes nothing", adds: ["clones packages + environments from Gitea and", "diffs them against the stack the CLI would push"], tone: "primary" },
      { name: "phase 1 · foundation", detail: "server-side apply", adds: ["gateway-api-crds → cilium → gateway → (cnpg, HA) →", "argocd → gitea → crossplane → controller-manager"] },
      { name: "phase 2 · stack", detail: "force-push on confirm", adds: ["pushes the stack, re-applies the ApplicationSet,", "requests an ArgoCD refresh"] },
      { name: "ArgoCD re-compares", detail: "every app OutOfSync", adds: ["every app tracks the packages repository, so every", "app re-compares after any push; this is expected"] },
      { name: "Synced / Healthy", detail: "adhar get status", adds: ["judge health only after the re-sync settles"], tone: "accent" },
    ]}
  />
);

/* Why a one-file push makes every Application re-compare. */
const UpgradeResync = () => (
  <Flow
    label="Why every Application re-syncs after an upgrade: the push creates a new commit on the packages repository; every platform Application tracks that repository at HEAD, so each gets a new target revision and turns OutOfSync; applications with PostSync hooks stay Progressing until their Jobs finish; then everything returns to Synced and Healthy."
    caption="A push of identical content creates no commit, so nothing re-compares."
    nodes={[
      { title: "push", lines: ["new commit on", "packages"], tone: "primary" },
      { title: "new HEAD", lines: ["every Application", "tracks it"] },
      { title: "OutOfSync", lines: ["all Applications", "at once"] },
      { title: "Progressing", lines: ["PostSync hook", "Jobs running"] },
      { title: "Synced / Healthy", lines: ["judge health", "here"], tone: "accent" },
    ]}
    edges={[{}, { label: "new revision" }, { label: "sync" }, { label: "hooks done" }]}
  />
);

/* ------------------------------------------------------------------ *
 * Preview Environments
 * ------------------------------------------------------------------ */

/* What the ApplicationSet replaces in the overlay a repository ships. */
const PreviewOverrides = () => (
  <Ladder
    label="What the preview ApplicationSet overrides in a repository's preview overlay. The Git revision becomes the pull request's head commit. The Namespace the overlay declares is renamed to preview-<repo>-<number>. The image named library/<repo> gets the head commit as its tag. The hostnames of every HTTPRoute are replaced with <repo>-pr-<number>.<domain>."
    heading={["your overlay declares", "the ApplicationSet sets, per pull request"]}
    width={800}
    boxW={262}
    caption="The overlay names things once. The pull request number and head commit fill in the rest."
    rungs={[
      { name: "preview/kustomization.yaml", detail: "on the default branch", adds: ["synced at targetRevision = the PR head commit"], tone: "primary" },
      { name: "a Namespace", detail: "any name", adds: ["renamed to preview-<repo>-<number>;", "ArgoCD owns it, so teardown prunes it"] },
      { name: "image library/<repo>", detail: "tag :latest as a stand-in", adds: ["tag replaced with the head commit SHA", "(the name must match exactly)"] },
      { name: "an HTTPRoute", detail: "any hostnames", adds: ["hostnames replaced with", "<repo>-pr-<number>.<domain>"], tone: "accent" },
    ]}
  />
);

/* The Kyverno policy that bounds every preview namespace. */
const PreviewGuardrails = () => (
  <Flow
    label="Preview guardrails: every Namespace labelled adhar.io/preview=true matches the Kyverno GeneratingPolicy preview-namespace-guardrails, which generates a ResourceQuota named preview-quota and a LimitRange named preview-limits in it. Kyverno keeps both synchronised with the policy, recreates them if deleted, and both are deleted with the namespace."
    caption="synchronize keeps both objects in line with the policy, not with the pull request."
    nodes={[
      { title: "Namespace", lines: ["adhar.io/preview:", "\"true\""], tone: "primary" },
      { title: "GeneratingPolicy", lines: ["preview-namespace-", "guardrails"] },
      { title: "ResourceQuota", lines: ["preview-quota"], tone: "accent" },
      { title: "LimitRange", lines: ["preview-limits"], tone: "accent" },
    ]}
    edges={[{ label: "matches" }, { label: "generates" }, { label: "and" }]}
  />
);

/* ------------------------------------------------------------------ *
 * Accessing the Platform
 * ------------------------------------------------------------------ */

/* One setting becomes every URL. */
const AccessDomain = () => (
  <Flow
    label="One base domain drives every URL: you set globalSettings.defaultHost in the configuration file, adhar up records it on the AdharPlatform resource, the controller rewrites the local domain adhar.localtest.me to that host in every stack file as it seeds the Git repositories, and each package's HTTPRoute then serves https://<service>.<defaultHost> through the one Gateway."
    caption="No package hardcodes a host. Change the base domain in one place."
    nodes={[
      { title: "defaultHost", lines: ["globalSettings", "in config.yaml"], tone: "primary" },
      { title: "AdharPlatform", lines: ["edge settings", "recorded by adhar up"] },
      { title: "stack seeded", lines: ["adhar.localtest.me", "→ your host"] },
      { title: "HTTPRoutes", lines: ["one hostname", "per service"] },
      { title: "adhar-gateway", lines: ["https://<service>", ".<defaultHost>"], tone: "accent" },
    ]}
    edges={[{ label: "adhar up" }, { label: "rewrite" }, { label: "ArgoCD sync" }, { label: "attach" }]}
  />
);

/* How DNS records and the wildcard certificate appear without manual steps. */
const AccessDnsTls = () => (
  <Ladder
    label="DNS and TLS automation on a cloud platform: the CLI writes DNS provider credentials into the adhar-dns-provider Secret; external-dns publishes one record per platform HTTPRoute hostname pointing at the Gateway load balancer address; cert-manager solves a DNS-01 challenge through the adhar-letsencrypt-dns ClusterIssuer and stores the wildcard certificate in Secret adhar-cert; the Gateway terminates TLS with that Secret."
    heading={["piece", "what it does"]}
    width={800}
    boxW={236}
    caption="Without a DNS-01-capable provider the Gateway keeps the adhar-selfsigned certificate."
    rungs={[
      { name: "adhar-dns-provider", detail: "Secret in adhar-system", adds: ["DNS provider credentials, written by the CLI;", "never written to Git"], tone: "primary" },
      { name: "external-dns", detail: "--domain-filter=<defaultHost>", adds: ["one record per platform HTTPRoute hostname,", "pointing at the Gateway load balancer address"] },
      { name: "cert-manager", detail: "adhar-letsencrypt-dns", adds: ["DNS-01 challenge in the same zone;", "issues the wildcard *.<defaultHost>"] },
      { name: "Secret adhar-cert", detail: "adhar-system", adds: ["the certificate adhar-gateway terminates TLS with"], tone: "accent" },
    ]}
  />
);

/* Each rung removes one layer; the first one that works names the broken layer. */
const AccessDebugLadder = () => (
  <Ladder
    label="The debugging ladder for an unreachable service. First request the public URL. Then bypass DNS by resolving the hostname to the load balancer address yourself. Then bypass the edge by port-forwarding the Service. Then bypass the Service by port-forwarding the pod. Finally read the pod's logs and events. The first rung that succeeds shows that the layer it bypassed is the broken one."
    heading={["step", "what the result tells you"]}
    width={800}
    boxW={250}
    caption="Climb in order. Each rung removes one layer from the request path."
    rungs={[
      { name: "1. the public URL", detail: "curl -sk https://<svc>.<host>", adds: ["000: the Gateway is not Programmed.", "A TLS error: the Gateway is fine, the certificate is not."], tone: "primary" },
      { name: "2. bypass DNS", detail: "curl --resolve … <LB-IP>", adds: ["works: the fault is DNS only"] },
      { name: "3. bypass the edge", detail: "port-forward svc/<name>", adds: ["works: the fault is the Gateway, route or certificate"] },
      { name: "4. bypass the Service", detail: "port-forward pod/<pod>", adds: ["works when step 3 did not: Service selector or endpoints"] },
      { name: "5. read the pod", detail: "logs · describe", adds: ["what remains is the application itself"], tone: "accent" },
    ]}
  />
);

/* Browserless access for scripts. */
const AccessToken = () => (
  <Flow
    label="Token access for scripts: adhar auth login performs an OIDC login against the adhar-cli client in the Keycloak realm adhar; adhar auth token prints the bearer token on stdout; a script sends it in the Authorization header; oauth2-proxy in bearer mode validates it and forwards the request to the service."
    caption="adhar auth token prints the token and nothing else, so it is safe in $(...)."
    nodes={[
      { title: "adhar auth login", lines: ["OIDC login"], tone: "primary" },
      { title: "Keycloak", lines: ["realm adhar", "client adhar-cli"] },
      { title: "adhar auth token", lines: ["bearer token", "on stdout"] },
      { title: "oauth2-proxy", lines: ["bearer mode"] },
      { title: "service API", lines: ["<service>.", "<defaultHost>"], tone: "accent" },
    ]}
    edges={[{}, { label: "issues" }, { label: "Authorization" }, { label: "forwards" }]}
  />
);

/* ------------------------------------------------------------------ *
 * Build a Durable Workflow
 * ------------------------------------------------------------------ */

/* The guide's workflow: three tasks in a row, and an exit handler. */
const WfOrderReview = () => (
  <Flow
    label="The order-review workflow. prepare is a container step that writes a ticket and returns it as the output parameter ticket. approve waits for a DurableApproval from one of the approver groups. ship is a script step that receives the ticket as PARAM_TICKET. say-done is the exit handler, which runs at the end whether the run succeeded, failed or was cancelled."
    caption="If approve is rejected or times out, ship never starts, and say-done still runs."
    nodes={[
      { title: "prepare", lines: ["container", "output: ticket"], tone: "primary" },
      { title: "approve", lines: ["waits for a", "DurableApproval"] },
      { title: "ship", lines: ["script", "$PARAM_TICKET"] },
      { title: "say-done", lines: ["onExit", "always runs"], tone: "accent" },
    ]}
    edges={[{ label: "then" }, { label: "approved" }, { label: "at the end", dashed: true }]}
    gap={52}
  />
);

/* The four objects of the guide, in the order you create them. */
const WfRequestLoop = () => (
  <Ladder
    label="The objects of the guide, in order. You apply the DurableWorkflow in dev, which also brings up the namespace's interpreter. You create a DurableRun; Kyverno checks that its actor is you, and the interpreter sets it to Accepted with the run's workflow ID. The prepare step runs as a Job in dev and the run waits at approve. You create a DurableApproval; the interpreter checks it against the approvers and marks it Accepted, Recorded. ship and say-done run, and the DurableRun ends Done, Succeeded. A DurableRunAction can signal, cancel, terminate or reset a run at any time."
    heading={["you create", "what the platform does"]}
    caption="Each object is checked when you create it, and the interpreter writes its status."
    width={760}
    boxW={220}
    rungs={[
      { name: "DurableWorkflow", detail: "kubectl apply", tone: "primary",
        adds: ["saved in dev; brings up the", "namespace's interpreter"] },
      { name: "DurableRun", detail: "kubectl create",
        adds: ["Kyverno: the actor is you;", "status Accepted + workflowId"] },
      { name: "(step Jobs)", detail: "made by the interpreter",
        adds: ["prepare runs in dev;", "the run waits at approve"] },
      { name: "DurableApproval", detail: "kubectl create",
        adds: ["checked against the approvers;", "status Accepted, Recorded"] },
      { name: "(run ends)", detail: "ship, then say-done", tone: "accent",
        adds: ["DurableRun: Done, Succeeded"] },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Host a Model
 * ------------------------------------------------------------------ */

/* The guide's steps, in order, with what each one leaves behind. */
const ModelGuideSteps = () => (
  <Ladder
    label="The steps of the guide. In config.yaml, globalSettings.ai.models turns model hosting on, and adhar up builds the models node pool and serves the catalog. You apply a Model in adhar-system, which composes its serving Deployment and registers its name on the AI gateway. You wait until the Model is Ready and its phase is Serving. You call it through the gateway with a Keycloak token. You watch it in adhar ai models list, the Model Serving dashboard and its alerts. Deleting the Model removes everything it composed."
    heading={["you do", "what the platform does"]}
    caption="YAML first; adhar ai models add and remove do the same from the command line."
    width={760}
    boxW={230}
    rungs={[
      { name: "config.yaml", detail: "globalSettings.ai.models", tone: "primary",
        adds: ["adhar up builds the models pool", "and serves the catalog"] },
      { name: "Model", detail: "kubectl apply",
        adds: ["composes the server and Service;", "registers local/assistant on the gateway"] },
      { name: "wait", detail: "kubectl wait --for=Ready",
        adds: ["weights download once,", "then the engine loads them"] },
      { name: "call", detail: "POST ai.<host>/v1",
        adds: ["the gateway routes by name", "to model-assistant:8000"] },
      { name: "watch, then remove", detail: "list, dashboard, delete", tone: "accent",
        adds: ["deleting the Model removes", "everything it composed"] },
    ]}
  />
);

/* What the Model's status says while it starts. */
const ModelGuidePhases = () => (
  <Pipeline
    label="What the Model reports while it starts. Right after you apply it, Synced is True and Ready is False, and the phase is Starting while the download init container fetches the weights. The phase stays Starting while the engine loads the weights. When every replica answers its health check, Ready becomes True and the phase becomes Serving."
    caption="A Model that stays Starting is usually still downloading: read the download container's log."
    stages={[
      { name: "applied", detail: "Synced=True", guarantee: "the API server\naccepted it", tone: "primary" },
      { name: "Starting", detail: "download", guarantee: "weights into\nthe cache" },
      { name: "Starting", detail: "load", guarantee: "engine loads\nthe weights" },
      { name: "Serving", detail: "Ready=True", guarantee: "answers on\nits names", tone: "accent" },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Use Adhar AI
 * ------------------------------------------------------------------ */

/* The guide's seven steps, in order. */
const AiGuideSteps = () => (
  <Ladder
    label="The steps of the Use Adhar AI guide. Give the platform a model: its own local model, or an external provider key. Check that every part is ready with adhar ai status. Ask one question with adhar ai ask. Let an agent investigate a failing app with adhar ai diagnose. Let an agent propose a fix, at an autonomy level you choose, as a pull request. Look at and change the budget. Open the trace of the call in Langfuse or Grafana."
    heading={["you do", "what you get"]}
    caption="Steps 1 and 6 change Git or the secrets store. Every other step only reads."
    width={760}
    boxW={230}
    rungs={[
      { name: "1. give it a model", detail: "local model or a key", tone: "primary",
        adds: ["the gateway can answer"] },
      { name: "2. adhar ai status", detail: "check every part",
        adds: ["gateway, key, runtime, tools,", "models, autonomy, your login"] },
      { name: "3. adhar ai ask", detail: "one question",
        adds: ["an answer about this cluster"] },
      { name: "4. adhar ai diagnose", detail: "a failing app",
        adds: ["root cause, evidence, fix;", "every tool call printed"] },
      { name: "5. propose a fix", detail: "at a level you pick",
        adds: ["a change for a person to review,", "never applied by the agent"] },
      { name: "6. set a budget", detail: "requests and tokens",
        adds: ["429 once a group's budget", "for the hour is used up"] },
      { name: "7. read the trace", detail: "Langfuse, Grafana", tone: "accent",
        adds: ["model, tokens, cost and", "time of every call"] },
    ]}
  />
);

/* Where a proposed fix goes: the CLI prints it, the runtime opens a pull request. */
const AiProposalPaths = () => (
  <Split
    label="Two ways an agent proposes a fix. adhar ai agent on your machine reads the cluster with your own kubeconfig and records the proposal: it prints the file change at the end, and you commit and push it yourself. The Adhar AI assistant in the Console, or a request to the agent runtime, opens a real pull request in Gitea as the adhar-ai-bot account, only for a platform-admin, and only in the packages or environments repositories."
    caption="Either way, nothing reaches the cluster until a person merges a change in Git."
    width={760}
    left={{
      heading: "adhar ai agent (your machine)",
      tone: "primary",
      items: [
        "reads with your kubeconfig",
        "asks before it records a proposal",
        "prints the change at the end",
        "you commit and push it yourself",
      ],
    }}
    right={{
      heading: "Console assistant / agent runtime",
      tone: "accent",
      items: [
        "reads with the adhar-ai account",
        "opens a Gitea pull request",
        "as adhar-ai-bot, label adhar-ai",
        "only for platform-admin",
      ],
    }}
  />
);

export const howto_b: Record<string, ComponentType> = {
  "ngb-wf-order-review": WfOrderReview,
  "ngb-wf-request-loop": WfRequestLoop,
  "ngb-model-steps": ModelGuideSteps,
  "ngb-model-phases": ModelGuidePhases,
  "ngb-ai-steps": AiGuideSteps,
  "ngb-ai-proposal-paths": AiProposalPaths,
  "hb-backup-coverage": BackupCoverage,
  "hb-restore-drill": RestoreDrill,
  "hb-cnpg-recovery": CnpgRecovery,
  "hb-fleet-topology": FleetTopology,
  "hb-upgrade-phases": UpgradePhases,
  "hb-preview-matrix": PreviewMatrix,
  "hb-preview-lifecycle": PreviewLifecycle,
  "ngb-backup-validation": BackupValidation,
  "ngb-fleet-two-apis": FleetTwoApis,
  "ngb-cluster-provisioning": ClusterProvisioning,
  "ngb-fleet-telemetry": FleetTelemetry,
  "ngb-fleet-upgrade-waves": FleetUpgradeWaves,
  "ngb-upgrade-phases": UpgradePhasesDoc,
  "ngb-upgrade-resync": UpgradeResync,
  "ngb-preview-overrides": PreviewOverrides,
  "ngb-preview-guardrails": PreviewGuardrails,
  "ngb-access-domain": AccessDomain,
  "ngb-access-dns-tls": AccessDnsTls,
  "ngb-access-debug-ladder": AccessDebugLadder,
  "ngb-access-token": AccessToken,
};
