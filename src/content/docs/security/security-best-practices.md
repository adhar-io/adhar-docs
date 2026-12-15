---
title: "Security Best Practices"
section: "Security"
order: 1
path: "/docs/security/security-best-practices"
---

# Security Best Practices

This page explains how Adhar protects identity, secrets, the network and the software you run, and what you must turn on yourself. A control that **ships** is not always **on**: some start in a soft mode on purpose, and a few important ones are yours to enable. For each control you get what it stops, its default, and how to check it.

"Production profile" and "local profile" are the two package sets described in [Platform Services](/docs/core-concepts/platform-services#enabled-by-default-and-opt-in). Kind gets the local profile; every other provider gets production.

## At a glance

| Area | What ships and runs | What you must turn on |
|---|---|---|
| **Identity** | Keycloak sign-in (OIDC) for every platform UI; API-server OIDC on Kind | API-server OIDC on kubeadm cloud providers (day-2); rotation outside production |
| **Secrets** | External Secrets everywhere; OpenBao as the safe in production. Never in Git | Cloud-KMS auto-unseal; etcd encryption at rest |
| **Network** | Cilium, with per-team default-deny for incoming traffic; Hubble in production | Network policy for the rest of the cluster; WireGuard |
| **Supply chain** | Signed-image check for platform builds (Harbor `library/*`) in every profile; the full policy pack (Audit + Enforce) in production | Locally, enable the pack yourself if you want it: Audit first, Enforce after the drill passes |
| **Runtime** | Falco + Tetragon (production profile) | Review what they find: they report, they do not block |
| **Workload identity** | Not deployed. SPIFFE/SPIRE is left out on purpose | Nothing; see [Defence in depth](#defence-in-depth) |

## Defence in depth

Think of the platform as rings, from the outside in. Someone who wants a Secret must get through every ring. Each ring assumes the one outside it can fail. The diagram shows which rings are on in the production profile and which ship for you to enable.

```diagram
do-defence-layers
```

Three boundaries matter most:

| Boundary | What holds it | What to know |
|---|---|---|
| **The edge** | The Cilium Gateway is the only public way in. Every platform UI sits behind Keycloak single sign-on (an oauth2-proxy where the app has no built-in OIDC) | The Kubernetes API is not exposed through the Gateway. Limiting where it *is* reachable is your job (step 9 of the checklist) |
| **The platform plane** | `adhar-system`, where the control plane lives, is left out of the supply-chain policies, so switching them to Enforce cannot stop the platform | So those admission policies do not protect that namespace. RBAC and network policy must |
| **The team namespace** | A team's rights come from its `Project` and cover only that project's namespaces. Incoming traffic is allowed only from pods in the same namespace and from `adhar-system` | Outgoing traffic is not limited. Test the boundary by impersonation (see [Identity and access](#identity-and-access)) |

Pod-to-pod identity is **not** a boundary, on purpose. There is no SPIFFE/SPIRE and no platform mutual TLS between pods. So two pods that can reach each other cannot prove who they are. Use network policy to control who can connect, and mutual TLS in the app where you need proof of identity.

## Threat model

Each control stops one specific attack. Knowing the attack tells you what a gap costs.

| Control | What it stops |
|---|---|
| Keycloak OIDC + group RBAC | A stolen day-0 password turning into lasting cluster access |
| Credential rotation | Well-known default passwords surviving into production |
| Per-team RBAC | One team reading another team's Secrets |
| Platform-only ClusterSecretStores + per-namespace `tenant` role | A team reading another namespace's or the platform's secrets through an `ExternalSecret` |
| OpenBao + External Secrets | Passwords in Git, copied to every clone |
| KMS auto-unseal | The unseal key and root token sitting in a Secret an attacker already reached |
| etcd encryption at rest | A stolen disk or snapshot giving up Secrets in plain text |
| Default-deny ingress | An attacker in one pod moving into a team's namespace |
| WireGuard | Someone on a shared network reading pod traffic |
| Registry allowlist, no `:latest` | A look-alike or changed image reaching the cluster |
| Cosign verification | An image that never came out of your pipeline |
| Pod Security Standards (Baseline) | Escape from a container through privileged mode, hostPath or host namespaces |
| Falco / Tetragon | Attacker behaviour after a break-in that no policy covered |
| Read-only AI agents that write only through pull requests | Text planted in a log or an issue steering an AI agent into changing the cluster. See [AI agents](#ai-agents) |
| AI gateway: token check, group rules, prompt masking, budgets | Anyone calling a paid model, a provider key leaking to a laptop or a prompt, and a looping agent running up a bill |

## Identity and access

### Single sign-on

**Keycloak is the one identity provider.** Argo CD, Gitea, Grafana, the Console, Kargo and every other UI sign in against the `adhar` realm. A package gets single sign-on by shipping one ConfigMap in `adhar-system` labelled `adhar.io/keycloak-client=true`. The Keycloak setup job finds it and registers the client.

### Sign-up

Anyone who can reach Keycloak can create an account in the `adhar` realm. That is safe because a new account lands in the group `base-user`, which grants nothing. Rights come only from an organisation group (`org-<org>`, `org-<org>-admin`) or a team group (`ws-team-<org>.<team>`), which the Console assigns when an invitation is accepted.

The realm setup enforces these on every profile:

| Setting | Value | Why |
|---|---|---|
| Username | The email address. One account per address, no renames | Gitea, Argo CD and the Console match people by email |
| Password policy | At least 12 characters, at most 128, not the username or email | Keycloak has none by default |
| Brute-force protection | After 10 failures, a wait that grows from 60 seconds to 15 minutes; never a permanent lock | A permanent lock would let anyone lock someone else out |
| Reserved addresses | `@local.domain` and `*.invalid` are refused | Those addresses belong to Gitea's admin and the delivery bots |
| Email verification and password reset | On only when mail is set up | Neither works without mail. The Console's Settings → Email writes Secret `adhar-system/adhar-smtp`, and the realm follows it within five minutes |

The test users `user1` and `user2` exist only on the local profile. On any other profile, the Keycloak setup job does not create them, disables any an earlier release left with its first password, and `adhar get secrets` does not print them.

### Bootstrap credentials

Replace the day-0 passwords as soon as SSO works. The `gitea_admin` and Argo CD `admin` passwords are well known.

```diagram
do-credential-lifecycle
```

`security/adhar-credential-rotation` (on in the production profile) replaces both with random values. When a secrets backend (OpenBao or Vault) is installed, it also writes break-glass (emergency) copies to `secret/adhar/bootstrap-credentials`. It runs once. It creates a marker Secret, `bootstrap-credentials-rotated`, and stops early if that Secret exists.

### Kubernetes API OIDC

API-server OIDC lets people use their Keycloak login with `kubectl`. Once it is on, Keycloak groups give Kubernetes rights through the bindings in the next table. Whether it is on depends on the provider:

| Provider | API-server OIDC |
|---|---|
| **Kind** | Set when the cluster is created. The issuer hostname points at your own machine, so this is safe |
| **kubeadm cloud providers** (AWS, Azure, GCP, DigitalOcean, Civo, custom) | A **day-2 step, not a creation option**. `oidcAuth: "true"` in `clusterConfig` is rejected with an error |
| **Managed control planes** | Cannot take API-server flags. Use the cloud's own OIDC settings, with the same claims and prefixes |

Why the kubeadm limit? Setting `--oidc-issuer-url` during `kubeadm init` points the API server at a Keycloak that does not exist yet. The API server fails to start, and so does provisioning. An old cloud hostname left in DNS can also make the lookup hang.

Add these flags once Keycloak is running. The platform repository's `docs/DIGITALOCEAN_PROVIDER.md` ("kubectl with your platform identity") has a worked script:

```text
--oidc-issuer-url=https://keycloak.<host>/realms/adhar
--oidc-client-id=kubernetes          # the token AUDIENCE, not adhar-cli
--oidc-username-claim=preferred_username
--oidc-username-prefix=oidc:
--oidc-groups-claim=groups
--oidc-groups-prefix=oidc:
```

### Group bindings

| Keycloak group | Kubernetes binding |
|---|---|
| `platform-admin`, `platform-engineer` | `cluster-admin`, cluster-wide |
| `platform-developer` | `edit`, cluster-wide |
| `platform-viewer` | `view`, cluster-wide |
| `ws-team-<org>.<team>` (e.g. `ws-team-acme.payments`) | `admin` in **that team's project namespaces only** (`view` in prod) |
| `org-<org>-admin` | `admin` in **that organisation's namespaces only** |
| `org-<org>` | `view` in the organisation's home namespace, and membership of the organisation in the Console |
| `base-user` | Nothing. The default group for self-registration |

> **Warning:** The built-in `edit` role **can read Secrets** (get/list/watch). Only `view` cannot. So `platform-developer` can read Secrets in any namespace. If you do not want that, bind a custom role instead of `edit`.

Team rights come from `Project`, per namespace, never cluster-wide. Test a team boundary by impersonation, not by reading manifests:

```bash
kubectl auth can-i get secrets -n team-payments \
  --as=alice@example.com --as-group=oidc:ws-team-acme.payments   # yes
kubectl auth can-i get secrets -n team-search \
  --as=alice@example.com --as-group=oidc:ws-team-acme.payments   # no
```

Give Crossplane cloud access through IRSA, Workload Identity or Managed Identity. Never use long-lived keys.

## Secrets

### The backend

**OpenBao is the secrets backend in the production profile** (`security/openbao`). It is off in the local profile. The `vault` package is the alternative and is off in both profiles. Only one may be on, because both create the `ClusterSecretStore` named `vault` and a `Service/vault`.

Nothing that reads secrets needs to know which one runs. The store keeps the name `vault`, and a `Service/vault` in `adhar-system` points at the OpenBao pods. So anything using `vault.adhar-system.svc.cluster.local:8200` keeps working.

> **Warning:** The two backends do not have the same protections. Only the OpenBao setup creates the `tenant` role, the `tenant-secrets` policy and the deny rules below. On the `vault` backend, none of them exist.

### How a team reads a secret

**Nothing secret goes in Git.** Your manifests hold an `ExternalSecret`, which says where the value lives. External Secrets fetches the value when the app runs and writes a normal Kubernetes Secret.

```diagram
ha-secret-flow
```

The platform does not create the team's store. The team commits three things to its own namespace: a ServiceAccount named exactly `adhar-secrets` (OpenBao's role is tied to this name), a `SecretStore` that signs in to OpenBao with the role `tenant`, and the `ExternalSecret` itself.

```yaml
apiVersion: v1
kind: ServiceAccount
metadata: { name: adhar-secrets, namespace: my-team }   # the name OpenBao trusts
---
apiVersion: external-secrets.io/v1
kind: SecretStore                                        # namespaced, not ClusterSecretStore
metadata: { name: openbao, namespace: my-team }
spec:
  provider:
    vault:
      server: "http://openbao.adhar-system.svc.cluster.local:8200"
      path: "secret"                                     # keys below are relative to this
      version: "v2"
      auth:
        kubernetes:
          mountPath: "kubernetes"
          role: "tenant"                                 # can read only this namespace's path
          serviceAccountRef: { name: "adhar-secrets" }
---
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata: { name: myapp-config, namespace: my-team }
spec:
  secretStoreRef: { name: openbao, kind: SecretStore }   # the namespace's own store
  target: { name: myapp-config }                         # the Kubernetes Secret to create
  data:
    - secretKey: password
      remoteRef: { key: tenants/my-team/myapp/config, property: password }
```

The `tenant` role carries a policy, `tenant-secrets`. It allows read on `secret/data/tenants/<namespace>/*` and read/list on `secret/metadata/tenants/<namespace>/*`. OpenBao fills in `<namespace>` from the ServiceAccount's own verified token. So a namespace can read only its own path. [Manage Secrets End to End](/docs/guides/manage-secrets) walks through it step by step.

### The platform's stores serve the platform only

External Secrets adds `create` on `ExternalSecret` and `SecretStore` to the built-in `edit` and `admin` roles. So every member of a `ws-team-<org>.<team>` group can create one in their team's namespaces. A `ClusterSecretStore` with no `conditions` would serve that ExternalSecret, whatever it asked for. So the shipped stores are limited by namespace name or label:

```diagram
nop-secret-stores
```

| ClusterSecretStore | Can reach | Serves |
|---|---|---|
| `vault` | Every OpenBao path, including `secret/adhar/bootstrap-credentials` | `adhar-system` |
| `platform`, `keycloak`, `argocd` | Secrets in `adhar-system` | `adhar-system` |
| `gitea` | Secrets in `adhar-system` | `adhar-system`, `adhar-environments` |
| `tenant-<org>` | One Secret only: the organisation's own `tenant-<org>-delivery`. It holds a Gitea bot token, a pull-only Harbor robot, a RustFS user limited to `<org>.*` and `adhar-backups/<org>/`, and a RabbitMQ user on the vhost `<org>` | Namespaces of that organisation only |

- **Name-matched stores** (`vault`, `platform`, `keycloak`, `argocd`, `gitea`) match by namespace name. A team cannot create or rename those namespaces. An ExternalSecret anywhere else that names these stores is refused.
- **Organisation stores** (`tenant-<org>`) are created with each `Organisation`. A team `Bucket` or `Secret` of `type: external` reads through its own organisation's store, never another's.
- **No shared store serves team namespaces.** Backups, Kargo's Git and registry logins, buckets and queues in a team namespace all read through their organisation's `tenant-<org>` store. No team namespace can reach a platform admin login such as RustFS's root or the Gitea and Harbor admins.

The platform sets the `adhar.io/plane` label when it creates a namespace. A namespace-level role cannot change that label, because namespaces are cluster-level objects. But whoever controls the manifests Argo CD applies for a namespace can set it. So treat those repositories as part of the boundary.

A platform built before these limits existed gets them with `adhar upgrade`.

### OpenBao policies for people

For people who sign in to OpenBao itself, OpenBao maps Keycloak groups to policies:

| Group | Rights on `secret/*` | Platform-owned paths (`adhar/*`, `adhar-ai/*`, `vllm/*`, `huggingface`) |
|---|---|---|
| `platform-admin` | Full | Full |
| `platform-developer` | create, read, update, delete, list, patch | Explicit `deny` on `secret/data/…` and `secret/metadata/…` |
| `platform-viewer` | read, list | Explicit `deny` on `secret/data/…` and `secret/metadata/…` |

In OpenBao a `deny` beats a broad grant. So neither `platform-developer` nor `platform-viewer` can read or overwrite the break-glass passwords, the AI provider keys or the Hugging Face token.

The setup Job writes these policies only once OpenBao's Keycloak sign-in is configured (it waits for the `openbao-oidc` client secret). If its log says the OIDC prerequisites never arrived, the people policies were not written.

### Verify the boundary

From a team namespace, each attempt should end as shown. Run them again after any change to the stores or policies.

| Attempt | Expected result | Why |
|---|---|---|
| Read the team's own `secret/tenants/<ns>/` path | Synced | `tenant-secrets` policy |
| Read another team's path | Blocked | OpenBao: permission denied |
| Read the break-glass passwords (own store or `vault`) | Blocked | The store refuses the namespace / the policy denies |
| Read an `adhar-system` Secret through `platform` | Blocked | The store refuses the namespace |
| Read a key that is not allowed through a narrow store | Blocked | Kubernetes RBAC `resourceNames` |
| Use a narrow store from an unlabelled namespace | Blocked | The store's namespace selector |
| `root-creds` / `gitea-ci-creds` through the right narrow store | Synced | Intended platform use |

Check what a team can do in its namespace, and that the platform store refuses it:

```bash
kubectl auth can-i create externalsecrets.external-secrets.io -n team-payments \
  --as=alice@example.com --as-group=oidc:ws-team-acme.payments     # yes
kubectl get clustersecretstore vault -o jsonpath='{.spec.conditions}{"\n"}'
# [{"namespaces":["adhar-system"]}]
```

> **Warning:** What the boundary does not cover:
>
> - **Every `workload` and `preview` namespace can use the narrow stores**, PR previews included. `root-creds` is the RustFS **root** login. The suggested next step is a separate, limited object-storage user per database.
> - **`platform-developer` and `platform-viewer` can still read every team's secrets** under `secret/`, `tenants/…` included.
> - **Cluster-wide `edit` is outside it.** `platform-developer` holds `edit` cluster-wide, which already reads Secrets in `adhar-system` directly. External Secrets also adds `create` on `ClusterSecretStore` to `edit`, so anyone with cluster-wide `edit` can create a new, unlimited store.
> - **The namespace is the unit of trust.** Whoever runs a namespace can read everything under `secret/tenants/<that namespace>/`.

### Two hardening steps left to you

1. **Auto-unseal.** OpenBao starts locked ("sealed") and needs a key to open. The setup Job runs `operator init` with one key share. It stores the unseal key *and* the root token in the `openbao-keys` Secret. That is fine for a throwaway platform, not for production. Add a cloud KMS `seal` block (`"awskms"`, `"azurekeyvault"` or `"gcpckms"`) to the server config in `stack/packages/security/openbao/values.yaml`:

   ```yaml
   server:
     standalone:
       config: |
         # ...keep the existing listener, storage and telemetry blocks...
         seal "awskms" {
           region     = "eu-west-1"
           kms_key_id = "alias/openbao-unseal"   # the KMS key that unlocks OpenBao
         }
   ```

   The manifests are pre-rendered, so re-run `generate-manifests.sh`, then `adhar upgrade`. Re-initialise OpenBao, and check no unseal material is left in the cluster.

2. **etcd encryption at rest.** Without it, a stolen disk or snapshot gives up every Secret in plain text. On managed offerings, check the provider's default.

## Network

Cilium is the network layer in every profile. It runs with `enable-policy: default`: a pod that no policy selects can talk to anything. Having Cilium is not the same as having policy.

| What ships | What it covers |
|---|---|
| Per-team isolation for Projects | Incoming only: pods in the same namespace and `adhar-system` |
| Default-deny plus allow-from-Gateway for Environments | Incoming only |
| Observability backends | Prometheus, Alertmanager, Mimir, Loki and Tempo accept connections only from `adhar-system`, so a team pod cannot read another organisation's telemetry or post a fake alert. See [Observability](/docs/operations/observability#tenancy-who-sees-which-data) |
| Egress (outgoing) policy | None. Nothing that ships limits outgoing traffic from team namespaces |
| WireGuard node-to-node encryption | Off by default |
| Hubble (production profile) | Shows flows and policy decisions; does not block |

Write egress policy for app namespaces from Hubble flow data, starting with your most valuable team, and turn on WireGuard.

TLS at the edge: local platforms use a certificate signed by a local CA that `adhar up` adds to your machine's trust store, and production uses cert-manager with Let's Encrypt. The platform **wildcard** (`*.<defaultHost>`) needs a DNS-01-capable provider. See [Accessing the Platform](/docs/operations/accessing-the-platform).

## Supply chain and admission

Kyverno checks each pod against a set of policies before it is admitted to the cluster. Every policy the platform ships is one of Kyverno's **CEL** kinds: `ValidatingPolicy`, `ImageValidatingPolicy`, `MutatingPolicy`, `GeneratingPolicy` or `DeletingPolicy`. CEL is a small expression language that the Kubernetes API server also uses. The policies differ in what they check and where they are on.

```diagram
nop-admission-layers
```

| Policy | Package | Profile | What it does |
|---|---|---|---|
| `verify-supply-chain-images` | `adhar-supply-chain` | Every profile | Rejects unsigned images from Harbor's `library/*` project in app namespaces. Images from other registries are not checked |
| Supply-chain packs (audit and enforce) | `adhar-supply-chain-policies` | Production only | Adds a registry allowlist, a no-`:latest` rule and signature checks for app namespaces |
| Pod Security Standards (Baseline) | `adhar-kyverno-policies` | Production only | Ships in **Audit** (report only). You move each policy to Enforce (block) |
| `adhar-tenant-route-hostnames` | `adhar-kyverno-policies` | Production only | Refuses an `HTTPRoute` in a team namespace whose hostname is not its own. A team may use `<app>.<env>.<domain>` for its own environment, never a platform name such as `keycloak.<domain>` |
| CIS pack (Restricted-level controls) | `adhar-policy-packs` | Off by default | Opt-in |

Three rules of the CEL engine matter when you write or change policies:

- **Old-style policies do nothing.** Kyverno no longer enforces, mutates or reports for a legacy `kyverno.io` `ClusterPolicy` or `Policy`, and refuses to create one. List any left with `kubectl get clusterpolicies.kyverno.io,policies.kyverno.io -A`; migrate each to a CEL kind or delete it. While one is left, the Kyverno upgrade waits.
- **Exceptions live in `adhar-system` only.** A `PolicyException` (`policies.kyverno.io/v1`) anywhere else is ignored. So every exception is a platform change in one place that a security engineer can read.
- **One result per policy.** A policy writes one result per resource, and a refusal names only the first check that failed.

Three things to act on:

- **The allowlist is broad.** It admits the platform Harbor and several public registries: `cgr.dev`, `registry.k8s.io`, `gcr.io`, `ghcr.io`, `quay.io`, `docker.io` and `public.ecr.aws`. Tighten it if you need Harbor-only.
- **The platform namespace is left out.** The `adhar-supply-chain-policies` pack excludes `adhar-system` twice: by name (in a list of system namespaces) and by the `adhar.io/plane: control` label. `verify-supply-chain-images` excludes it by name only. Keep those exclusions when you edit a policy.
- **Prove enforcement with the drill.** `hack/verify-supply-chain.sh` (in the platform repository) signs a test image with a throwaway key. It proves an Enforce policy admits the signed image and denies the unsigned one. Production already ships the Enforce pack. On any other profile, enable it only after the drill passes.

To move a Pod Security policy from Audit to Enforce, name it at the top level of `stack/packages/security/adhar-kyverno-policies/values.yaml`, re-run `generate-manifests.sh`, then `adhar upgrade`:

```yaml
validationFailureActionByPolicy:
  disallow-privileged-containers: Enforce   # one policy at a time; read PolicyReports before the next
```

**Check:** before `adhar upgrade`, that policy in `manifests/install.yaml` reads `validationActions: [Deny]` instead of `[Audit]`.

Falco and Tetragon (production profile) watch what running containers do. They report, they do not block, so someone needs to review what they find.

## AI agents

[Adhar AI](/docs/core-concepts/adhar-ai) is on in the production profile. Its safety does not rest on the model behaving well. It rests on what the agent is *able* to do:

- **No path to apply.** The `adhar-ai` ServiceAccount can only get, list and watch, and cannot read Secrets other than its own two. No tool can apply, patch, delete, restart or sync. The only write is a Gitea pull request opened by `adhar-ai-bot`, in the `packages` or `environments` repository.
- **Writes need an admin.** The gateway lets only `platform-admin` call write tools, and the agent runtime holds everyone else at `read-only`.
- **One door for AI traffic.** Every model call and every shared tool call passes the AI gateway, which checks a token on every request, masks credentials in prompts, and counts budgets.
- **Keys stay server-side.** Provider keys live in OpenBao and reach only the gateway.
- **A backstop policy.** `adhar-ai-guardrails` reports any change the agent's account makes directly. It is in Audit mode.

What to know, and what to do about it:

| Gap | What to do |
|---|---|
| The agent runtime's address, `https://agent.<host>`, answers callers with **no token** at `read-only`, using its cluster-wide read access | On a platform reachable from the internet, set `ADHAR_AI_REQUIRE_AUTH: "true"` on the `adhar-ai-runtime` Deployment (`packages/ai/adhar-ai/manifests/agent-runtime.yaml` in your stack), then `adhar upgrade` |
| The runtime and the shared MCP tools read as one shared account, so every allowed person sees the same cluster-wide view (Secrets excluded). Reads scoped to each person come later | Grant `platform-developer` only to people who may see the whole cluster read-only |
| The guardrails ship lenient: credentials are masked, personal data is only counted, and masking does not apply to streamed answers | Once the dashboards show what fires, change `Mask` to `Reject` and `Audit` to `Mask` in `guardrails.yaml` |
| Budgets count per kind of caller and per gateway replica | Keep the gateway at one replica, or lower the limits to match |
| A program calling the shared MCP write tools directly skips the autonomy ladder | Keep `platform-admin` small. The repository and path allow-list still applies |

## Production hardening checklist

Work through this in order; later steps assume earlier ones. You need cluster-admin access, and a checkout of the platform repository for the scripts it names.

1. **Check SSO** for a non-admin user in Argo CD. If group mapping is broken, step 2 locks you out.
2. **Rotate the day-0 passwords.** Check with `kubectl -n adhar-system get secret bootstrap-credentials-rotated`.
3. **Turn on KMS auto-unseal.** Re-initialise the backend, and check no unseal material is left in `openbao-keys`.
4. **Turn on etcd encryption at rest** (or check the managed provider's default).
5. **Turn on API-server OIDC** as a day-2 change. Test with a kubeconfig that holds only a token. A check that passes with your normal kubeconfig proves nothing.
6. **Replace the cluster-wide `edit` binding** if developers should not read Secrets.
7. **Run the supply-chain drill** (`hack/verify-supply-chain.sh`). Enable the Enforce pack on a non-production profile only after it passes.
8. **Write network policy** from Hubble flow data, starting with your most valuable team.
9. **Turn on WireGuard** and limit API-server access to a VPN or allowlist.
10. **Move the Pod Security Baseline policies** from Audit to Enforce one at a time, reading PolicyReports between each.
11. **Schedule the drills:** quarterly supply-chain and disaster-recovery restore; monthly Keycloak access review; weekly scan review.
12. **Close the agent runtime to callers without a token** (`ADHAR_AI_REQUIRE_AUTH: "true"`). See [AI agents](#ai-agents).

## Verify

```bash
kubectl get validatingpolicies,imagevalidatingpolicies   # which policies exist
kubectl get clusterpolicies.kyverno.io -A  # legacy policies: expect none
kubectl get policyreport -A               # what they found
hack/verify-supply-chain.sh               # signature enforcement, end to end (from the platform repository)
cilium status && cilium connectivity test # network layer
hubble observe --namespace <ns>           # flows and policy decisions
adhar compliance                          # control status from the PolicyReports
```

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| A developer reads another team's Secrets | `edit` can read Secrets, and it is bound cluster-wide | Bind a custom role without `secrets` |
| A team reads a platform password from OpenBao | The platform runs packages from before the store limits: `ClusterSecretStore/vault` has no `conditions` | `adhar upgrade`; check `kubectl get clustersecretstore vault -o jsonpath='{.spec.conditions}'` lists `adhar-system` |
| A team ExternalSecret against `vault` is refused | The `vault` store serves `adhar-system` only, by design | Use a namespaced `SecretStore` with role `tenant` and paths under `secret/tenants/<namespace>/` |
| An ExternalSecret in a team namespace names `platform-object-storage` or `platform-delivery` and fails | Those shared stores were removed. Each organisation now has its own store | Point it at `tenant-<org>`, or recreate the object so its composition does that for you |
| OIDC login works, `kubectl` says `Unauthorized` | The API server has no `--oidc-*` flags | Add them as a day-2 change |
| An OIDC check passes that should not | `kubectl --token` did not replace the context's client certificate | Test again with a token-only kubeconfig |
| Provisioning dies at `kubeadm token create` | OIDC flags set at creation, pointing at a Keycloak that does not exist | Never set `oidcAuth` in `clusterConfig` |
| A package never installs, one `ExternalSecret` Degraded | A missing secret path blocks its whole sync wave | Create the path, or move it to a later wave |
| Switching to Enforce blocks a platform pod | The policy's namespace exclusions were removed | Put them back: for the `adhar-supply-chain-policies` pack, both the namespace names and the `adhar.io/plane: control` selector; for `verify-supply-chain-images`, the `adhar-system` name |
| The signature policy blocks your first deploy | Nothing has built and signed that tag yet | Let CI build and sign once; the writeback pins the signed `:<sha>` |
| "Default-deny is on" but pods reach everything | `enable-policy: default`: a pod no policy selects is unrestricted | Write explicit policies; having Cilium is not having policy |
| Rotation job seems to do nothing | The `bootstrap-credentials-rotated` marker exists | Delete the marker to rotate again |
| A hand-written `ClusterPolicy` has no effect | Kyverno acts only on the CEL kinds now | Rewrite it as a `ValidatingPolicy` (or another CEL kind) |
| A `PolicyException` has no effect | It is not in `adhar-system` | Move it to `adhar-system`; exceptions elsewhere are ignored |
| A team's `HTTPRoute` is refused | Its hostname is a platform name or another environment's (production profile) | Use `<app>.<env>.<domain>`, where `<env>` is the namespace's own environment |
| `user1@noreply.com` cannot sign in on a cloud platform | The test users exist only on the local profile | Sign up, or have the Keycloak admin create an account and add it to a group |

## Next steps

- [Production](/docs/operations/production): HA, backups, the day-2 routine.
- [Manage Secrets End to End](/docs/guides/manage-secrets): the team `SecretStore` and rotation, step by step.
- [Observability](/docs/operations/observability): Hubble, Falco dashboards, alert delivery.
- [Control Plane](/docs/core-concepts/control-plane): how `Project` gives teams their rights.
