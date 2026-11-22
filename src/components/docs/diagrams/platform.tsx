import type { ComponentType } from "react";
import { Box, Caption, C, Frame, Ladder, Stack, Flow } from "@/components/docs/diagram-kit";
/**
 * The docs diagram registry.
 *
 * Markdown embeds one with a fenced block whose body is the diagram key:
 *
 *     ```diagram
 *     write-path
 *     ```
 *
 * Most diagrams are described as data and laid out by the primitives in
 * `diagram-kit`. Only genuinely irregular pictures (loops, nested topology)
 * place their own coordinates.
 */

/* ---------------- write path: a loop, so laid out by hand ---------------- */

function WritePath() {
  return (
    <Frame width={720} height={268}
      label="The write path: a commit goes to in-cluster Gitea, ArgoCD reconciles it onto the cluster, and you observe the result through the Console, CLI, Grafana and Hubble.">
      <Box x={16} y={40} w={116} h={52} title="you" tone="primary" />
      <Box x={238} y={40} w={132} h={52} title="Gitea" lines={["in-cluster Git"]} />
      <Box x={476} y={32} w={228} h={68} title="ArgoCD" lines={["ApplicationSet"]} tone="accent" />

      <line x1={132} y1={66} x2={230} y2={66} stroke={C.primary} strokeWidth={1.5}
        markerEnd="url(#dk-arrow-primary)" />
      <Caption x={181} y={56} anchor="middle" color={C.primary} weight={600}>commit</Caption>

      <line x1={370} y1={66} x2={468} y2={66} stroke={C.strong} strokeWidth={1.5}
        markerEnd="url(#dk-arrow)" />
      <Caption x={419} y={56} anchor="middle">reads</Caption>
      <Caption x={304} y={112} anchor="middle" size={10.5}>the only write path</Caption>

      <line x1={590} y1={100} x2={590} y2={160} stroke={C.strong} strokeWidth={1.5}
        markerEnd="url(#dk-arrow)" />
      <Caption x={600} y={124} size={10.5}>apply</Caption>
      <Caption x={600} y={138} size={10.5}>self-heal on</Caption>

      <Box x={476} y={160} w={228} h={52} title="cluster" />

      <path d="M 476 186 L 74 186 L 74 100" fill="none" stroke={C.line}
        strokeWidth={1.5} strokeDasharray="4 4" markerEnd="url(#dk-arrow)" />
      <Caption x={275} y={178} anchor="middle" size={11} weight={600}>observe</Caption>
      <Caption x={275} y={206} anchor="middle" size={10.5}>
        Console · CLI · Grafana · Hubble
      </Caption>
      <Caption x={16} y={244}>
        A commit is the only thing that can change the cluster — ArgoCD reverts anything else.
      </Caption>
    </Frame>
  );
}

/* ---------------- data-driven diagrams ---------------- */

const LayerStack = () => (
  <Stack
    label="The layer stack: L0 infrastructure, L1 cluster foundation, L2 platform services, L3 developer experience. Each layer depends only on the one below it."
    sideLabel="depends on"
    caption="Swap a cloud at L0 without touching packages at L2."
    layers={[
      { id: "L3", name: "Developer Experience", items: "Console · CLI · Headlamp · Grafana", tone: "accent" },
      { id: "L2", name: "Platform Services", items: "100+ GitOps packages — data, security, delivery, AI", tone: "primary" },
      { id: "L1", name: "Cluster Foundation", items: "Cilium · ArgoCD · Gitea · Crossplane · Keycloak" },
      { id: "L0", name: "Infrastructure", items: "Kind · AWS · Azure · GCP · DigitalOcean · Civo" },
    ]}
  />
);

const ConfigLayers = () => (
  <Stack
    label="Configuration resolves in four layers: globalSettings, then providers, then environmentTemplates, then environments. Each layer overrides the one above it."
    sideLabel="overrides"
    caption="Only the bottom two overlap, so precedence is really one question: template or environment?"
    layers={[
      { id: "1", name: "globalSettings", items: "What is true for the whole platform — host, ports, HA, ACME email" },
      { id: "2", name: "providers", items: "Which cloud, and how to authenticate to it" },
      { id: "3", name: "environmentTemplates", items: "What several environments have in common", tone: "primary" },
      { id: "4", name: "environments", items: "What is specific to THIS one — the thing --env names", tone: "accent" },
    ]}
  />
);

const PavedRoad = () => (
  <Ladder
    label="The paved road from commit to production: commit, build, scan, sign, store, admit, roll out, observe — each stage adding a guarantee the next one can rely on."
    heading={["stage", "guarantee it adds"]}
    caption="Each guarantee is a property of the road, not a gate someone has to remember to staff."
    rungs={[
      { name: "commit", detail: "reviewed", adds: ["who wrote this change, and who agreed to it"] },
      { name: "build", detail: "pipeline, not a laptop", tone: "primary", adds: ["provenance: this artifact came from that", "commit, reproducibly"] },
      { name: "scan", detail: "dependencies, image", adds: ["no known-critical vulnerability at build", "time; an SBOM exists"] },
      { name: "sign", detail: "pipeline identity", adds: ["the digest is attested by the build", "system, not by a person"] },
      { name: "store", detail: "registry", adds: ["an immutable digest and a retention", "and promotion model"] },
      { name: "admit", detail: "policy engine", tone: "accent", adds: ["only signed, scanned images from a", "known registry ever run"] },
      { name: "roll out", detail: "progressive", adds: ["a bad version reaches a fraction of", "traffic before it reaches all"] },
      { name: "observe", detail: "telemetry on by default", adds: ["you learn it is broken without a", "customer telling you"] },
    ]}
  />
);

/** New diagrams from the docs rewrite. Every key is prefixed "npe-". */

/* The five properties of a platform, each mapped to the Adhar feature that provides it. */
const PlatformProperties = () => (
  <Ladder
    label="The five properties that make something a platform, and the Adhar feature behind each: an interface (the adhar CLI, the Console and namespaced Kubernetes APIs), self-service (Crossplane composes each request with no ticket), opinionated defaults (golden-path templates and profiles), operation (packages reconciled by Argo CD and upgraded with adhar upgrade), and an exit (everything generated is ordinary Kubernetes and Git)."
    heading={["a platform has", "in Adhar"]}
    width={800}
    boxW={240}
    caption="Take one row away and you have shared tooling, not a platform."
    rungs={[
      { name: "an interface", detail: "stable, defined", adds: ["adhar CLI · Adhar Console ·", "namespaced Kubernetes APIs"], tone: "primary" },
      { name: "self-service", detail: "no human in the loop", adds: ["Crossplane composes a Database, Cache", "or Bucket from one request"] },
      { name: "opinionated defaults", detail: "one supported route", adds: ["golden-path templates; local and", "production profiles"] },
      { name: "operation", detail: "versioned, upgradable", adds: ["packages reconciled by Argo CD;", "adhar upgrade"] },
      { name: "an exit", detail: "leaving is allowed", adds: ["generated output is ordinary", "Kubernetes and Git"], tone: "accent" },
    ]}
  />
);

/* DevOps, SRE and platform engineering each answer a different question. */
const ThreeDisciplines = () => (
  <Ladder
    label="Three disciplines that work together. DevOps asks how to stop throwing software over a wall and supplies the principles: shared ownership, automation and fast feedback. SRE asks how reliable a service should be and supplies SLOs, error budgets and toil reduction. Platform engineering asks how to make end-to-end ownership affordable for every team and supplies a self-service product with one supported route to production."
    heading={["discipline", "the question it answers, and what it supplies"]}
    width={800}
    boxW={220}
    caption="An organisation can practise all three at once; a large one usually has to."
    rungs={[
      { name: "DevOps", detail: "principles", adds: ["How do we stop throwing software over a wall?", "shared ownership · automation · fast feedback"] },
      { name: "SRE", detail: "reliability discipline", adds: ["How reliable should this be, and at what cost?", "SLOs · error budgets · toil reduction"] },
      { name: "Platform engineering", detail: "foundation", adds: ["How does every team afford end-to-end ownership?", "a self-service product · one supported route"], tone: "primary" },
    ]}
  />
);

/* An Adhar golden path from template to a running, reconciled service. */
const GoldenPathFlow = () => (
  <Flow
    label="An Adhar golden path: a template from the adhar-templates collection is rendered by adhar application deploy or the Console into the application's own Gitea repository. Every push runs the app-ci pipeline, which builds, scans and signs the image and pushes it to Harbor. Argo CD syncs the manifests from Git and keeps them in sync, and the service runs with an HTTPRoute, a ServiceMonitor and the cluster's Kyverno policies already applied."
    caption="The template is day 0. Everything to its right is the platform, and it keeps working after the scaffold."
    nodes={[
      { title: "Template", lines: ["adhar-templates", "CLI or Console"], tone: "primary" },
      { title: "Gitea repo", lines: ["owned by the team"] },
      { title: "app-ci", lines: ["build · scan · sign", "push to Harbor"] },
      { title: "Argo CD", lines: ["sync from Git", "self-heal on"] },
      { title: "Running service", lines: ["HTTPRoute · ServiceMonitor", "Kyverno policies"], tone: "accent" },
    ]}
    edges={[{ label: "renders" }, { label: "git push" }, { label: "writes back" }, { label: "deploys" }]}
  />
);

/* The paved road as Adhar builds it: which component adds which guarantee. */
const AdharRoad = () => (
  <Ladder
    label="The paved road in Adhar, stage by stage. A push to Gitea triggers the Tekton app-ci pipeline. It builds the image with Cloud Native Buildpacks, runs tests, gitleaks, Trivy and a Syft SBOM, signs the digest with Cosign and pushes it to Harbor, then writes the new version back to Git. Kyverno verifies the signature at admission. Argo CD syncs the change and Argo Rollouts shifts traffic in steps. Kargo promotes the same artifact to the next environment, and production waits for approval. Prometheus and Grafana provide telemetry without per-service setup, and the production profile adds Loki, Tempo and Mimir."
    heading={["stage", "Adhar component and what it does"]}
    width={800}
    boxW={220}
    caption="No stage is a person. Each one either runs or refuses."
    rungs={[
      { name: "commit", detail: "git push to Gitea", adds: ["a webhook starts the Tekton app-ci pipeline"], tone: "primary" },
      { name: "build", detail: "Cloud Native Buildpacks", adds: ["the platform owns the base image, not a", "Dockerfile in every repository"] },
      { name: "scan", detail: "tests · gitleaks · Trivy · Syft", adds: ["source and image scanned; an SBOM is attached"] },
      { name: "sign and store", detail: "Cosign → Harbor", adds: ["the digest is signed by the pipeline,", "then written back to Git"] },
      { name: "admit", detail: "Kyverno", adds: ["unsigned Harbor library/* images are", "rejected in workload namespaces"], tone: "accent" },
      { name: "roll out", detail: "Argo CD · Argo Rollouts", adds: ["synced from Git; traffic shifts in steps"] },
      { name: "promote", detail: "Kargo", adds: ["the same artifact moves on;", "production waits for approval"] },
      { name: "observe", detail: "Prometheus · Grafana", adds: ["telemetry without per-service setup; Loki,", "Tempo and Mimir in the production profile"] },
    ]}
  />
);

/* Audit before enforce, as two Adhar policy packs. */
const AuditThenEnforce = () => (
  <Flow
    label="Audit before enforce with Adhar's supply-chain policy packs: enable the audit pack, read the Kyverno PolicyReports it produces, fix the common violations in the golden path so teams become compliant by upgrading, then enable the enforce pack, which rejects what the audit pack only reported."
    caption="The same three policies ship twice. Only the action differs."
    nodes={[
      { title: "Audit pack", lines: ["violations recorded", "nothing blocked"], tone: "primary" },
      { title: "PolicyReports", lines: ["what the fleet", "really looks like"] },
      { title: "Fix at the source", lines: ["golden path, pipeline", "or the rule itself"] },
      { title: "Enforce pack", lines: ["violations rejected", "at admission"], tone: "accent" },
    ]}
    edges={[{ label: "produces" }, { label: "shows" }, { label: "then enable" }]}
  />
);

/* The product loop a platform team runs. */
const ProductLoop = () => (
  <Flow
    label="The platform product loop: discover what slows teams down through interviews and support themes, decide what to build and what not to build on a published roadmap, ship the capability with docs, a version and release notes, then measure voluntary adoption and churn. What the measurement shows feeds the next round of discovery."
    caption="The loop repeats. Adoption and churn from one round are the research for the next."
    nodes={[
      { title: "Discover", lines: ["interviews", "support themes"], tone: "primary" },
      { title: "Decide", lines: ["published roadmap", "including the no's"] },
      { title: "Ship", lines: ["docs · version", "release notes"] },
      { title: "Measure", lines: ["voluntary adoption", "and churn"], tone: "accent" },
    ]}
    edges={[{}, {}, {}]}
  />
);

/* Four families of measurement and where Adhar supplies the data. */
const MeasurementFamilies = () => (
  <Ladder
    label="Four families of platform measurement and where the data comes from in Adhar. Delivery uses the four DORA metrics, read from pipeline runs, Argo CD syncs and Kargo promotions. Developer experience uses SPACE dimensions and flow measures, which come from surveys and wait times. Adoption is a funnel ending in production services on the paved road, with scorecards grading each service's production-readiness. Qualitative signal comes from surveys, office hours and support themes, which no tool collects for you."
    heading={["family", "what to read, and where it comes from"]}
    width={800}
    boxW={220}
    caption="Read all four together. Any one alone can be improved by making another worse."
    rungs={[
      { name: "Delivery", detail: "DORA", adds: ["frequency · lead time · failure rate · recovery", "from pipeline runs, syncs and promotions"], tone: "primary" },
      { name: "Experience", detail: "SPACE", adds: ["satisfaction, flow, waiting time", "from surveys and build or environment waits"] },
      { name: "Adoption", detail: "funnel", adds: ["awareness → first use → repeat → production", "scorecards grade each service's production-readiness"] },
      { name: "Qualitative", detail: "why it changed", adds: ["surveys · office hours · support themes", "collected by people, not by a tool"], tone: "accent" },
    ]}
  />
);

export const PLATFORM_DIAGRAMS: Record<string, ComponentType> = {
  "write-path": WritePath,
  "layer-stack": LayerStack,
  "paved-road": PavedRoad,
  "config-layers": ConfigLayers,
  "npe-platform-properties": PlatformProperties,
  "npe-three-disciplines": ThreeDisciplines,
  "npe-golden-path-flow": GoldenPathFlow,
  "npe-adhar-road": AdharRoad,
  "npe-audit-then-enforce": AuditThenEnforce,
  "npe-product-loop": ProductLoop,
  "npe-measurement-families": MeasurementFamilies,
};
