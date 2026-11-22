import type { ComponentType } from "react";
import { Box, Caption, C, Flow, Frame, GroupBox, Ladder, Pipeline, Stack, Split } from "@/components/docs/diagram-kit";
/** Diagrams owned by the howto-a pages. Every key is prefixed "ha-". */

/* ------------------------------------------------------------------ *
 * Guide — Deploy a Database-Backed Service
 * ------------------------------------------------------------------ */

const DbBinding = () => (
  <Flow
    label="adhar application deploy with the go-web-service template and withDatabase=true scaffolds the Gitea repository adhar/orders. Its deploy/base directory declares a CloudNativePG Cluster named orders-db. In each environment CNPG generates the orders-db-app Secret, and the orders Rollout reads its uri key as DATABASE_URL."
    caption="One command scaffolds the database and its wiring into Git; the Secret is generated in the cluster and never committed."
    nodes={[
      { title: "Template", lines: ["go-web-service", "withDatabase=true"], tone: "primary" },
      { title: "Git repo", lines: ["adhar/orders", "deploy/base"] },
      { title: "CNPG Cluster", lines: ["orders-db", "Service orders-db-rw"] },
      { title: "Secret", lines: ["orders-db-app", "uri · host · password"], tone: "accent" },
      { title: "Rollout", lines: ["orders", "DATABASE_URL"], tone: "primary" },
    ]}
    edges={[
      { label: "scaffolds" },
      { label: "declares" },
      { label: "generates" },
      { label: "read by", tone: "primary" },
    ]}
  />
);

const DbGuideSteps = () => (
  <Pipeline
    label="The guide in six stages: scaffold the service with a database, read the wiring in Git, watch it land in dev, verify end to end, change the wiring with a commit, tear down."
    caption="Every stage ends with a check; do not move on until it passes."
    stages={[
      { name: "scaffold", detail: "golden path", guarantee: "repo in Gitea,\nApplication", tone: "primary" },
      { name: "read", detail: "git clone", guarantee: "database and\nenv in deploy/" },
      { name: "dev", detail: "build + sync", guarantee: "Cluster healthy,\nSecret exists", tone: "primary" },
      { name: "verify", detail: "psql + curl", guarantee: "app talks\nto Postgres" },
      { name: "change", detail: "git commit", guarantee: "new env from\nthe Secret" },
      { name: "teardown", detail: "delete", guarantee: "nothing\norphaned", tone: "muted" },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Guide — Promote Across Environments
 * ------------------------------------------------------------------ */

const PromotionChain = () => (
  <Pipeline
    label="A push to main runs app-ci, which publishes a signed image to Harbor. The Kargo Warehouse turns it into Freight. The project's Stages dev and test promote automatically; Stage prod promotes only through a Release. Each Stage renders its environment to the stage/<env> branch that ArgoCD syncs."
    caption="One build, one digest — the same artifact moves from dev to prod. Each promotion renders a new commit on that environment's stage branch."
    stages={[
      { name: "app-ci", detail: "build·scan·sign", guarantee: "signed image\nin Harbor" },
      { name: "Warehouse", detail: "Kargo", guarantee: "Freight =\nimage digest", tone: "primary" },
      { name: "dev", detail: "Stage · auto", guarantee: "renders\nstage/dev" },
      { name: "test", detail: "Stage · auto", guarantee: "after dev\nis Healthy" },
      { name: "prod", detail: "Stage · manual", guarantee: "a Release\nobject", tone: "accent" },
    ]}
  />
);

const PromotionSteps = () => (
  <Ladder
    width={760}
    label="What one Kargo promotion does: check out main and the environment's stage branch, pin the image digest in the environment's overlay, clear the stage branch, render the overlay into it, commit, push to stage/<env>, then wait for ArgoCD to sync that commit and report Healthy."
    heading={["promotion step", "what it changes"]}
    caption="A promotion is a commit on stage/<env>. Kargo never writes to the cluster, and the digest edit never reaches main."
    rungs={[
      { name: "git-clone", detail: "main → ./src · stage/<env> → ./out", adds: ["Checks out the source and the environment's rendered branch"] },
      {
        name: "kustomize-set-image",
        detail: "deploy/envs/<env>",
        tone: "primary",
        adds: ["Pins the image by digest in Kargo's working copy only", "the artifact cosign signed"],
      },
      { name: "git-clear", detail: "./out", adds: ["Empties the rendered branch's working tree"] },
      { name: "kustomize-build", detail: "→ ./out/manifests.yaml", adds: ["Renders the overlay into one manifest file"] },
      { name: "git-commit", detail: "promote(<env>): <app> sha256:…", adds: ["One commit per promotion — your audit trail"] },
      { name: "git-push", detail: "targetBranch: stage/<env>", adds: ["The commit lands; nothing has deployed yet"] },
      {
        name: "argocd-update",
        detail: "<project>-<app>-<env>",
        tone: "accent",
        adds: ["Waits for ArgoCD to sync that exact commit", "and for the Rollout to report Healthy"],
      },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Guide — Onboard a Team
 * ------------------------------------------------------------------ */

const TeamObjects = () => (
  <Stack
    label="The tenancy hierarchy for a new team: the Organisation adhar, a Team named payments, a Project named payments, and the three environments the Project composes — each a namespace with quota, network policy and the team's access."
    sideLabel="composes"
    caption="You create the Team and the Project. The environments are composed for you, one per entry."
    layers={[
      { id: "Org", name: "Organisation adhar", items: "seeded by adhar up · Gitea organisation adhar" },
      { id: "Team", name: "Team payments", items: "Keycloak group ws-team-adhar.payments · Gitea team payments", tone: "primary" },
      { id: "Proj", name: "Project payments", items: "namespace payments · AppProject · Kargo Project · quota", tone: "primary" },
      { id: "Env", name: "payments-dev · payments-test · payments-prod", items: "admin · admin · view   (ResourceQuota, LimitRange, default-deny ingress)", tone: "accent" },
    ]}
  />
);

const TeamAccess = () => (
  <Frame
    width={760}
    height={300}
    label="How a person gets access: membership of the Keycloak group ws-team-adhar.payments puts groups in their token; the API server prefixes it to oidc:ws-team-adhar.payments; RoleBindings composed by the Project and its Environments grant admin in payments, payments-dev and payments-test, and view in payments-prod."
  >
    <Box x={8} y={40} w={150} h={58} title="Keycloak" lines={["ws-team-adhar.payments"]} tone="primary" />
    <Box x={218} y={40} w={150} h={58} title="token" lines={["groups claim"]} />
    <Box x={428} y={40} w={150} h={58} title="kube-apiserver" lines={["prefix oidc:"]} />

    <line x1={158} y1={69} x2={212} y2={69} stroke={C.primary} strokeWidth={1.5}
      markerEnd="url(#dk-arrow-primary)" />
    <Caption x={185} y={60} anchor="middle" color={C.primary} weight={600}>login</Caption>
    <line x1={368} y1={69} x2={422} y2={69} stroke={C.strong} strokeWidth={1.5}
      markerEnd="url(#dk-arrow)" />
    <Caption x={395} y={60} anchor="middle">bearer</Caption>

    <GroupBox x={8} y={140} w={744} h={120} label="RoleBindings composed by Project + Environments (subject: Group oidc:ws-team-adhar.payments)" />
    <Box x={24} y={172} w={168} h={58} title="payments" lines={["admin"]} />
    <Box x={204} y={172} w={168} h={58} title="payments-dev" lines={["admin"]} />
    <Box x={384} y={172} w={168} h={58} title="payments-test" lines={["admin"]} />
    <Box x={564} y={172} w={172} h={58} title="payments-prod" lines={["view"]} tone="accent" />

    <path d="M 503 98 L 503 120 L 380 120 L 380 140" fill="none" stroke={C.strong}
      strokeWidth={1.5} markerEnd="url(#dk-arrow)" />
    <Caption x={512} y={116}>RBAC match</Caption>
    <Caption x={8} y={286}>
      Nothing cluster-wide: the team reaches its own namespaces and no others. Production changes arrive through a Release.
    </Caption>
  </Frame>
);

/* ------------------------------------------------------------------ *
 * Guide — Manage Secrets End to End
 * ------------------------------------------------------------------ */

const SecretFlow = () => (
  <Flow
    label="A value is written to OpenBao's KV v2 mount under secret/tenants/payments-dev/. A SecretStore in the payments-dev namespace authenticates as ServiceAccount adhar-secrets with Kubernetes auth role tenant, whose policy reads only that namespace's path. An ExternalSecret committed to Git names the path; External Secrets materialises a Kubernetes Secret, which the pod reads as environment variables or a volume."
    caption="Git carries the SecretStore and ExternalSecret — pointers. The namespace in the login decides which path is readable."
    nodes={[
      { title: "OpenBao", lines: ["tenants/payments-dev/", "orders/config"], tone: "primary" },
      { title: "SecretStore", lines: ["in payments-dev", "role tenant", "SA adhar-secrets"] },
      { title: "ExternalSecret", lines: ["in Git", "refreshInterval"], tone: "accent" },
      { title: "Secret", lines: ["orders-config", "owned by ESO"] },
      { title: "Pod", lines: ["env / volume"], tone: "primary" },
    ]}
    edges={[
      { label: "read" },
      { label: "resolves" },
      { label: "writes" },
      { label: "mounted", tone: "primary" },
    ]}
  />
);

const SecretRotation = () => (
  <Ladder
    width={760}
    label="Rotating an OpenBao-backed secret: write a new version in OpenBao, let External Secrets refresh or force a sync, confirm the Kubernetes Secret changed, then restart the consumers, because a running process keeps the value it read at start-up."
    heading={["rotation step", "what actually changes"]}
    caption="Step 4 is the one people skip — environment variables are read once, at process start."
    rungs={[
      { name: "1. bao kv put", detail: "new version", tone: "primary", adds: ["OpenBao keeps the old version; KV v2 is versioned"] },
      { name: "2. ESO refresh", detail: "interval or force-sync", adds: ["refreshInterval elapses, or annotate force-sync"] },
      { name: "3. Secret updated", detail: "same name, new data", adds: ["Kubernetes Secret now holds the new value", "Running pods do not notice"] },
      { name: "4. rollout restart", detail: "consumers", tone: "accent", adds: ["New pods read the new value", "volume mounts update on their own; env vars never do"] },
    ]}
  />
);

/** New diagrams from the docs rewrite. Every key is prefixed "nga-". */

/* ------------------------------------------------------------------ *
 * Guide — Deploy a Database-Backed Service
 * ------------------------------------------------------------------ */

const BindVsCommit = () => (
  <Split
    width={760}
    label="Two ways to give an orders Deployment you maintain yourself the orders-db-app Secret. adhar application bind patches the live Deployment with envFrom on its first container and leaves Git unchanged. Committing secretKeyRef entries to manifests/deployment.yaml records the wiring in Git, and ArgoCD applies and keeps it."
    caption="Both read the same generated Secret. Only the commit survives the next sync and the next reader."
    left={{
      heading: "adhar application bind",
      tone: "plain",
      items: [
        "Patches the live Deployment",
        "envFrom on the first container",
        "Every Secret key, under its own name",
        "Git does not record the change",
      ],
      note: "Use for a quick experiment.",
    }}
    right={{
      heading: "Commit secretKeyRef",
      tone: "primary",
      items: [
        "Edits manifests/deployment.yaml",
        "Named keys, in the container you choose",
        "Rename keys to what your code reads",
        "ArgoCD applies it and keeps it",
      ],
      note: "Use for anything that lasts.",
    }}
  />
);

/* ------------------------------------------------------------------ *
 * Guide — Promote Across Environments
 * ------------------------------------------------------------------ */

const PromotionObjects = () => (
  <Split
    width={760}
    label="Which object creates what for promotion. The Project creates, once per project, the environments and their namespaces, the Kargo Project and its ProjectConfig promotion policy, and the shared Stages dev, test and prod. Each Application creates one ArgoCD Application per environment that syncs the stage/<env> branch, one Kargo Warehouse that watches the application's image, and a Job that seeds the stage branches."
    caption="Stages belong to the project; every application in it is promoted through the same three."
    left={{
      heading: "Project — once per project",
      tone: "primary",
      items: [
        "Environments dev · test · prod + namespaces",
        "Kargo Project in namespace <project>",
        "ProjectConfig: dev, test auto · prod manual",
        "Stages dev → test → prod",
      ],
      note: "Decides where, who and in what order.",
    }}
    right={{
      heading: "Application — once per app",
      tone: "accent",
      items: [
        "ArgoCD app <project>-<app>-<env> per env",
        "Each syncs branch stage/<env>",
        "Warehouse <app>: commit-SHA image tags",
        "Job that seeds stage/<env> from main",
      ],
      note: "Decides what gets promoted.",
    }}
  />
);

const ReleaseFlow = () => (
  <Flow
    label="How a Release reaches production. You create a Release in adhar-system naming the project, application, environment and Freight. Its composition runs the Job release-<name> as ServiceAccount adhar-release in the project namespace. The Job creates a Kargo Promotion against the project's prod Stage. Kargo renders the prod overlay and commits it to the stage/prod branch, and ArgoCD syncs that commit into the prod namespace."
    caption="A Release is the reviewable record of one promotion. A rollback is another Release that names older Freight."
    nodes={[
      { title: "Release", lines: ["adhar-system", "freight + reason"], tone: "primary" },
      { title: "Job", lines: ["release-<name>", "SA adhar-release"] },
      { title: "Promotion", lines: ["Kargo", "Stage prod"], tone: "accent" },
      { title: "stage/prod", lines: ["rendered commit", "digest pinned"] },
      { title: "ArgoCD", lines: ["syncs", "<project>-prod"], tone: "primary" },
    ]}
    edges={[
      { label: "composes" },
      { label: "creates" },
      { label: "commits" },
      { label: "applied by", tone: "primary" },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Guide — Onboard a Team
 * ------------------------------------------------------------------ */

const OnboardSteps = () => (
  <Pipeline
    label="Onboarding a team in seven stages: create the Keycloak group and add members, declare the Team, set the team's quota allowance, create the Project, prove the access boundary by impersonation, give the team its tools, and have the new engineer sign in with kubectl through OIDC."
    caption="Identity lives in Keycloak; everything the team is granted is composed from the Team and the Project."
    stages={[
      { name: "group", detail: "Keycloak", guarantee: "ws-team-adhar\n.payments" },
      { name: "Team", detail: "XR applied", guarantee: "Gitea team,\nexpected group", tone: "primary" },
      { name: "allowance", detail: "ConfigMap", guarantee: "ceiling across\nprojects" },
      { name: "Project", detail: "XR applied", guarantee: "namespaces,\nRBAC, quota", tone: "primary" },
      { name: "prove", detail: "can-i --as", guarantee: "own namespaces\nonly" },
      { name: "tools", detail: "Console · Gitea", guarantee: "repo access\ngranted" },
      { name: "first day", detail: "OIDC kubectl", guarantee: "signs in as\nthemselves", tone: "accent" },
    ]}
  />
);

const QuotaCeiling = () => (
  <Flow
    label="How the team quota ceiling is enforced. Creating or updating a Project calls the adhar-tenant-quotas validating webhook. The webhook sums cpuQuota, memoryQuota and podQuota across every Project of the same team, compares the totals and the project count with the team's entry in the adhar-tenant-quotas ConfigMap, or the default entry, and admits or denies the Project."
    caption="The per-namespace ResourceQuota caps one namespace; this ceiling caps the team across all its projects."
    nodes={[
      { title: "Project", lines: ["create / update", "cpu · memory · pods"], tone: "primary" },
      { title: "Webhook", lines: ["adhar-tenant-quotas", "sums the team's Projects"] },
      { title: "Allowance", lines: ["ConfigMap entry", "<team> or default"], tone: "accent" },
      { title: "Decision", lines: ["within: admit", "over: deny"], tone: "primary" },
    ]}
    edges={[
      { label: "admission" },
      { label: "compares" },
      { label: "returns", tone: "primary" },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Guide — Manage Secrets End to End
 * ------------------------------------------------------------------ */

const SecretBoundary = () => (
  <Split
    width={760}
    label="Two kinds of secret store. The platform's ClusterSecretStores vault, platform, keycloak, argocd and gitea can reach every path or every platform Secret, so they serve only platform namespaces (adhar-system, plus adhar-environments for gitea) and refuse ExternalSecrets from tenant namespaces. A tenant's own namespaced SecretStore logs in to OpenBao as ServiceAccount adhar-secrets with role tenant and can read only secret/tenants/<its namespace>/, because OpenBao takes the namespace from the verified token."
    caption="The namespace is the unit of trust: a store reads only the path named after the namespace it lives in."
    left={{
      heading: "Platform stores — ClusterSecretStore",
      tone: "plain",
      items: [
        "vault · platform · keycloak · argocd · gitea",
        "vault uses role external-secrets",
        "Reach every OpenBao path",
        "Serve platform namespaces only",
      ],
      note: "An ExternalSecret from a tenant namespace is refused.",
    }}
    right={{
      heading: "Your store — SecretStore",
      tone: "primary",
      items: [
        "Lives in your namespace, in Git",
        "Logs in as ServiceAccount adhar-secrets",
        "Role tenant, policy tenant-secrets",
        "Reads secret/tenants/<namespace>/ only",
      ],
      note: "OpenBao takes the namespace from the verified token.",
    }}
  />
);

export const howto_a = {
  "ha-db-binding": DbBinding,
  "ha-db-guide-steps": DbGuideSteps,
  "ha-promotion-chain": PromotionChain,
  "ha-promotion-steps": PromotionSteps,
  "ha-team-objects": TeamObjects,
  "ha-team-access": TeamAccess,
  "ha-secret-flow": SecretFlow,
  "ha-secret-rotation": SecretRotation,
  "nga-bind-vs-commit": BindVsCommit,
  "nga-promotion-objects": PromotionObjects,
  "nga-release-flow": ReleaseFlow,
  "nga-onboard-steps": OnboardSteps,
  "nga-quota-ceiling": QuotaCeiling,
  "nga-secret-boundary": SecretBoundary,
} as Record<string, ComponentType>;
