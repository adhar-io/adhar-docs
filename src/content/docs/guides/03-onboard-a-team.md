---
title: "Onboard a Team"
section: "Guides"
order: 3
path: "/docs/guides/onboard-a-team"
---

# Onboard a Team

This guide gives a new app team its own space on the platform. When you finish, the team can deploy to its own dev and test environments, look at (but not change) its prod environment, and reach nothing that belongs to another team. Steps 1–6 are for the platform engineer doing the setup; [Step 7](#step-7--the-new-engineers-first-day-kubectl-through-oidc) is for the new engineer.

## What you'll build

A team called `payments` in the platform's own organisation, `adhar`. The team owns one project, also called `payments`:

```diagram
ha-team-objects
```

Each level is a YAML object in `platform.adhar.io`. Each is a Crossplane composite: one request that the platform turns into many real resources. Everything they create carries the same labels: `adhar.io/organisation`, `adhar.io/team`, `adhar.io/project` and `adhar.io/environment`. So one label search answers "what does team payments own?".

Who is *in* the team is kept in Keycloak, the platform's login service. What the team is *allowed to do* comes from the objects that name its group.

> **Note:** An **organisation** is a tenant: a company or department with its own Gitea organisation, Harbor project, object-store user and credentials. This guide uses the built-in organisation `adhar`. A new tenant starts with its own `Organisation` object, made by the Console's sign-up and onboarding flow or by `adhar organisation create <name>` (see the [CLI reference](/docs/reference/cli#adhar-organisation-and-adhar-team)). The new tenant then follows the same steps with its own name in place of `adhar`.

```diagram
nga-onboard-steps
```

## Prerequisites

- A running platform with Keycloak, which is on in every profile. Check with `adhar stack status keycloak`.
- Full admin rights (`cluster-admin`, or membership of `platform-admin`): `kubectl auth can-i '*' '*'`.
- Keycloak admin access, to make the group and add people: `adhar get secrets -p keycloak`.
- The built-in organisation: `kubectl -n adhar-system get organisations.platform.adhar.io` lists `adhar`.
- For quotas: the `adhar-tenant-quotas` package (on in production, off locally) and cert-manager (on in both). Check with `adhar stack status adhar-tenant-quotas`.
- For promotion: Kargo, on in both profiles. Check with `adhar stack status kargo`.

## How access is granted

Read this first. It explains every check below.

**Groups come from Keycloak.** Three groups matter for an app team:

| Keycloak group | Who is in it |
|---|---|
| `org-adhar` | Everyone in organisation `adhar` |
| `org-adhar-admin` | The organisation's admins |
| `ws-team-<organisation>.<team>` (here `ws-team-adhar.payments`) | The team's members, who must also be in the organisation |

The group name includes the organisation because two organisations can each have a team called `payments`. Neither name can contain `.`, so the group can only mean one pair.

**Kubernetes sees those groups with an `oidc:` prefix.** OIDC is the standard way Keycloak tells other services who you are. Every login token lists your groups in its `groups` claim. The Kubernetes API server runs with `--oidc-groups-claim=groups` and `--oidc-groups-prefix=oidc:`. So a member of `ws-team-adhar.payments` arrives as group `oidc:ws-team-adhar.payments`. The prefix keeps these groups apart from Kubernetes' own `system:` groups.

**The Project and its Environments give that group access, one namespace at a time.** A **namespace** is like a folder in the cluster, and access is granted per folder with a RoleBinding. An app team gets nothing cluster-wide:

```diagram
ha-team-access
```

| Namespace | Created by | Team role | Also bound |
|---|---|---|---|
| `adhar` (organisation home) | Organisation | — | `oidc:org-adhar-admin` → `admin`, `oidc:org-adhar` → `view` |
| `payments` (project home, Kargo project) | Project | `admin` | `oidc:org-adhar-admin` → `admin` |
| `payments-dev` | Environment | `admin` | `oidc:org-adhar-admin` → `admin` |
| `payments-test` | Environment | `admin` | `oidc:org-adhar-admin` → `admin` |
| `payments-prod` | Environment | **`view`** | `oidc:org-adhar-admin` → `admin` |

`view` in prod is on purpose. Prod changes arrive through a `Release` committed to Git, not through `kubectl`. Each environment can change this with `access: admin | edit | view`.

**The platform team's groups are separate and cluster-wide.** The `keycloak` package grants them with ClusterRoleBindings:

| Group | ClusterRole |
|---|---|
| `platform-admin`, `platform-engineer` | `cluster-admin` |
| `platform-developer` | `edit` |
| `platform-viewer` | `view` |

People who sign themselves up land in `base-user`, which grants nothing. Their access comes only from an organisation or team group.

> **Warning:** Do not put app engineers in `platform-developer` to "give them access". The built-in `edit` role can read Secrets in every namespace.

## Step 1 — Create the team's Keycloak group and add people

Access is given to a group, so the team needs a group with its people in it. There is no YAML for this step: Keycloak holds the group.

**In the Console** (the usual way), as an organisation admin:

1. **Settings → Members** adds people: an existing Keycloak account, or a new one. For a new account, Keycloak emails a set-password link. That needs mail turned on in **Settings → Email**; the realm picks the setting up within five minutes.
2. **Settings → Teams** creates the team and its group `ws-team-adhar.payments`, and adds organisation members to it.

The Console writes only to Keycloak. It keeps no member list of its own.

**From the CLI**, you need a login that may manage the `adhar` realm. Your own session works if your user has realm-management rights. If not, pass a Keycloak admin token with `--admin-token`.

```bash
# Locally the defaults point at https://keycloak.adhar.localtest.me:8443.
# On a cloud, add: --issuer https://keycloak.<host>/realms/adhar --admin-url https://keycloak.<host>
adhar auth group create ws-team-adhar.payments -d "Payments team"

# A new user. The email address is also the username.
adhar auth user create alice@example.com --email alice@example.com --group org-adhar
adhar auth group add-member ws-team-adhar.payments alice@example.com
adhar auth user reset-pwd alice@example.com --prompt --temporary

# An existing user.
adhar auth group add-member org-adhar bob@example.com
adhar auth group add-member ws-team-adhar.payments bob@example.com
```

**Check:**

```bash
adhar auth group get ws-team-adhar.payments
```

The output shows the group (path `/ws-team-adhar.payments`) with `alice@example.com` and `bob@example.com` as members.

> **Warning:** Spell the group exactly. The platform builds the name `oidc:ws-team-<organisation>.<team>` from the Team. A group called `payments`, `ws-team-payments` or `ws-team-adhar.Payments` matches nothing: the user signs in and sees nothing.

## Step 2 — Declare the Team

The Team object tells the platform the team exists, and gives it a team in Gitea for its code.

```yaml
# team-payments.yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Team
metadata:
  name: payments
  namespace: adhar-system
spec:
  parameters:
    name: payments           # Keycloak group ws-team-adhar.payments; Gitea team payments
    organisation: adhar      # required: the organisation whose Gitea org holds the team's repos
    displayName: Payments
    description: Payment capture, settlement and reconciliation
    giteaPermission: write   # read | write | admin on the repositories granted to the team
```

Commit it to the repository your platform team syncs, or apply it with `kubectl apply -f team-payments.yaml`. A Team needs no `compositionSelector`: the kind has a default composition.

Or let the CLI write it:

```bash
adhar team create payments --org adhar --display-name Payments \
  --description "Payment capture, settlement and reconciliation" --wait
```

The CLI names the object `<organisation>-<team>` (here `adhar-payments`), as the Console does, and refuses an organisation that does not exist. If the Keycloak group from Step 1 does not exist yet, the Console creates it within a minute of the Team being accepted.

A Team creates the Gitea team `payments` in organisation `adhar`, and records which Keycloak group it expects. It has no namespace or quota of its own; its projects have those. `owners`, `members` and `delivery` are reserved team names.

**Check:**

```bash
kubectl -n adhar-system get teams.platform.adhar.io payments \
  -o jsonpath='{.status.group}{"  "}{.status.giteaTeam}{"  "}{.status.phase}{"\n"}'
```

If the CLI made the Team, the object is called `adhar-payments`: use that name, or run `adhar team status payments --org adhar`. The output is `ws-team-adhar.payments  adhar/payments  Provisioned`. While the Gitea team is being made, the phase is `Provisioning` and the `GiteaTeamReady` condition says why.

## Step 3 — Set the team's quota ceiling

Each environment namespace has its own `ResourceQuota`, a limit on how much CPU and memory it may use. That stops *one* namespace from using up the cluster. It does not stop a team from making many small projects. The `adhar-tenant-quotas` package adds a limit for the whole team:

```diagram
nga-quota-ceiling
```

The package checks every `Project` when it is created or changed. It adds up what the team already has and refuses a project that would take the team over its allowance.

A team is identified by **organisation and team together**, because two organisations can each have a team called `payments`. So the team's entry is keyed `<organisation>.<team>`: here `adhar.payments`.

| Behaviour | Detail |
|---|---|
| What it limits | `cpu`, `memory`, `pods`, and `projects` (how many) |
| What it adds up | The `Project` parameters `cpuQuota`, `memoryQuota` and `podQuota`, across every Project of this organisation and team. A project being changed is not counted twice |
| A limit you leave out | Unlimited, not zero. You can cap memory without picking a CPU number |
| Which entry applies | `<organisation>.<team>` first, then `default`. With neither, nothing is limited. An old bare `<team>` key still works, but only for teams of the platform organisation `adhar` |
| The checker is down, or an entry does not parse | Projects are let through. This is a budget control, not a security wall |

The allowances live in the ConfigMap `adhar-tenant-quotas` in `adhar-system`. It ships empty, so nothing is limited until you add an entry. Argo CD manages it, so edit the file in your platform stack, not the live object:

```yaml
# platform/stack/packages/security/adhar-tenant-quotas/manifests/allowances.yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: adhar-tenant-quotas
  namespace: adhar-system
  annotations: {argocd.argoproj.io/sync-wave: "0"}
  labels:
    adhar.io/component: tenant-quotas
    app.kubernetes.io/part-of: adhar
data:
  default: |              # any team without its own entry
    cpu: "16"
    memory: 32Gi
    projects: 5
  adhar.payments: |       # <organisation>.<team>
    cpu: "32"
    memory: 64Gi
    pods: "200"
    projects: 10
```

Apply it with `adhar upgrade`. On a local platform, turn the package on first (cert-manager, which it needs, is already on):

```bash
adhar stack enable adhar-tenant-quotas
```

**Check:**

```bash
kubectl -n adhar-system get configmap adhar-tenant-quotas -o jsonpath='{.data.adhar\.payments}'
kubectl get validatingwebhookconfiguration adhar-tenant-quotas
```

The first command prints the allowance. The second shows the checker is installed. Step 4 proves it works.

## Step 4 — Create the team's Project

The Project creates the team's environments, access rules and delivery setup. Put it in `adhar-system`, where the platform's pipelines look for projects:

```yaml
# project-payments.yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Project
metadata:
  name: payments
  namespace: adhar-system
spec:
  parameters:
    organisation: adhar       # the team's organisation; the Team must exist in it
    team: payments            # → access for oidc:ws-team-adhar.payments; counted by the team quota
    name: payments            # the home namespace, the Argo CD project and the Kargo project
    description: Payment capture and settlement
    cpuQuota: "4"             # per namespace, unless an environment sets its own (default "16")
    memoryQuota: 8Gi          # default 32Gi
    podQuota: 30              # default 100
    createRepository: true    # creates the Gitea repo adhar/payments
    environments:             # leave out for the default dev → test → prod
      - name: dev
        autoPromote: true
      - name: test
        autoPromote: true
      - name: prod
        autoPromote: false    # prod waits for a Release
        access: view          # the team can only look in payments-prod
        cpuQuota: "8"
        memoryQuota: 16Gi
```

Commit it, or apply it with `kubectl apply -f project-payments.yaml`. The shortcut `adhar project create --org adhar --team payments --name payments --cpu 4 --memory 8Gi --pods 30` makes the same object with the default environments.

**Check:** the namespaces, their limits, and the list of environments.

```bash
kubectl get ns -l adhar.io/project=payments
kubectl -n payments-dev get resourcequota,limitrange,networkpolicy
kubectl -n payments-prod get rolebindings
kubectl -n adhar-system get projects.platform.adhar.io payments \
  -o jsonpath='{range .status.environments[*]}{.name}={.namespace}{"\n"}{end}'
kubectl -n adhar-system get appprojects.argoproj.io payments
```

- Four namespaces: `payments`, `payments-dev`, `payments-test` and `payments-prod`.
- In each environment: a `<ns>-quota` ResourceQuota, a `<ns>-limits` LimitRange and a `<ns>-default-deny` NetworkPolicy. There is also a `<ns>-allow-gateway` CiliumNetworkPolicy that lets the Gateway reach your pods. The LimitRange gives containers default limits of 500m / 512Mi and default requests of 100m / 128Mi.
- In prod: the RoleBindings `payments-prod-team-view` and `payments-prod-org-admin`.
- The status lists `dev=payments-dev`, `test=payments-test`, `prod=payments-prod`.
- The Argo CD project (AppProject) `payments`.

If the Project stays not ready, read its `TenancyReady` condition. The condition is `False`, and names what is missing, when the organisation or the team does not exist in `adhar-system`, or when the team belongs to another organisation. Everything is still created, but the Project stays not ready until both exist.

**Check the team limit.** The allowance is `cpu: "32"`. Try a project that asks for more CPU than is left. `--dry-run=server` asks the cluster to check it without creating it:

```bash
kubectl apply --dry-run=server -f - <<'EOF'
apiVersion: platform.adhar.io/v1alpha1
kind: Project
metadata: { name: payments-big, namespace: adhar-system }
spec:
  parameters: { organisation: adhar, team: payments, name: payments-big, cpuQuota: "64" }
EOF
```

It is refused:

```text
project exceeds the "adhar/payments" team's tenant quota — cpu: 64 requested + 4 already committed = 68, over the team's 32. Raise the team's entry "adhar.payments" in the adhar-tenant-quotas ConfigMap, or reduce this project's quotas.
```

The message lists every limit the project breaks, so one attempt tells you everything to change.

> **Note:** The team limit counts each project's own numbers once. Each environment copies those numbers unless it sets its own, so one project's namespaces together can hold several times `cpuQuota`. Size allowances with that in mind.

## Step 5 — Prove the boundary

Test the access by pretending to be a team member, not by reading YAML. For group access the username does not matter; the group does.

```bash
AS="--as=oidc:alice@example.com --as-group=oidc:ws-team-adhar.payments"

kubectl auth can-i create deployments -n payments-dev  $AS   # yes
kubectl auth can-i create deployments -n payments-test $AS   # yes
kubectl auth can-i get pods          -n payments-prod $AS   # yes  (view)
kubectl auth can-i create deployments -n payments-prod $AS   # no   (view)
kubectl auth can-i get secrets       -n payments-prod $AS   # no   (view excludes Secrets)
kubectl auth can-i get pods          -n adhar-system  $AS   # no
kubectl auth can-i get pods          -n other-team-dev $AS  # no
```

**Check:** every line answers as its comment says. If a "yes" comes back "no", the group name in Keycloak and the Team name do not match. Go back to Step 1.

## Step 6 — Give the team its tools

Most tools follow the team's Keycloak group by themselves. Only repositories need a decision from you:

| Tool | What a team member gets | What you do |
|---|---|---|
| Console (`https://console.<host>`) | Their namespaces, with read-only prod; nothing else | Nothing |
| Gitea (`https://gitea.<host>`) | An account, and membership of the Gitea team `payments` | Grant the team its repositories |
| Argo CD | The project's applications: view all, sync where the team may change the environment | Nothing |
| OpenBao | The `default` policy, which reads no secrets | Nothing; workloads read secrets through a `SecretStore` |

**Console.** It signs people in through Keycloak and talks to Kubernetes *as that person*. So a team member sees exactly what Step 5 allows.

**Gitea.** A job in the `keycloak` package keeps Gitea in step with Keycloak every five minutes:

- It creates a Gitea account for every Keycloak user, so nobody has to sign in to Gitea first.
- It maps groups to Gitea teams: `ws-team-adhar.payments` → team `payments`, `org-adhar-admin` → `Owners` (Gitea's built-in owners team, which it spells with a capital), `org-adhar` → `members` (a team with no repositories). Gitea applies the map at the person's next Gitea sign-in. Someone who leaves the group is taken out of the team too.

Membership of the Gitea team does not give access to every repository. A repository is granted to its owning team only. The repository a Project creates (`createRepository: true`) is **not** granted to the team, and it is created readable by every Gitea user. To own a repository properly, declare a `Repository` for it. This object makes the repository if it is missing, keeps it private, and grants it to the team and the organisation's delivery bot:

```yaml
# repository-payments.yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Repository
metadata:
  name: payments-api
  namespace: payments          # a namespace of the team's organisation
spec:
  parameters:
    description: Payment capture service
    team: payments             # the Gitea team granted this repository
    project: payments
    private: true              # the default
    defaultBranch: main
```

In a team namespace the organisation comes from the namespace, and naming another one is refused. The shortcut `adhar repo create payments-api -n payments --team payments` makes the same object. Deleting a `Repository` keeps the Gitea repository and its images.

**Argo CD.** The Project's AppProject carries three roles, matched against the Keycloak groups:

| Role | Group | May |
|---|---|---|
| `team` | `ws-team-adhar.payments` | See every application in the project and its logs. Sync and run actions only in environments where the team has `admin` or `edit` (dev and test by default) |
| `org-admin` | `org-adhar-admin` | See, sync and run actions on every application in the project |
| `member` | `org-adhar` | See the project's applications |

Prod changes still arrive through a `Release`, not an Argo CD sync button.

**OpenBao.** It maps only `platform-admin`, `platform-developer` and `platform-viewer` to policies. The team's workloads read their secrets through a `SecretStore` in their own namespace, which OpenBao limits to `secret/tenants/<namespace>/`. The platform's `ClusterSecretStore/vault` does not serve team namespaces. See [Manage Secrets End to End](/docs/guides/manage-secrets).

## Step 7 — The new engineer's first day: kubectl through OIDC

This step is for the engineer who was just added. In it, you set up `kubectl` to use your own Keycloak login.

1. **Make sure Kubernetes trusts Keycloak.** If it doesn't, ask your platform team; nothing on your side can fix it. See [Security Best Practices](/docs/security/security-best-practices) for the settings.

   | Platform | OIDC on the API server |
   |---|---|
   | Local Kind | Set when the cluster is created |
   | Cloud, built with kubeadm | Turned on by the platform team once Keycloak is running |
   | Managed control plane (EKS, AKS, GKE, DOKS) | The cloud's own OIDC setting, with the same claims and prefixes |

2. **Sign in.** The CLI logs you in to Keycloak, saves the session and keeps it fresh.

   ```bash
   # Local:
   adhar auth login alice@example.com --insecure
   # Cloud:
   adhar auth login alice@example.com --issuer https://keycloak.<host>/realms/adhar

   adhar auth whoami
   adhar auth token --show
   ```

   `--show` prints who the token is for, its groups and when it expires. The groups include `org-adhar` and `ws-team-adhar.payments`.

3. **Point kubectl at the cluster.** Ask your platform team for the API server address and its CA certificate; both are in any admin kubeconfig.

   ```bash
   kubectl config set-cluster adhar --server=https://<api-server> \
     --certificate-authority=<ca.crt> --embed-certs
   kubectl config set-context payments-dev --cluster=adhar --namespace=payments-dev
   kubectl config use-context payments-dev

   kubectl --token "$(adhar auth token)" get pods
   ```

   Pass the token on every call. `adhar auth token` renews an expired token; a token pasted into a kubeconfig cannot renew itself.

**Check:**

```bash
kubectl --token "$(adhar auth token)" auth whoami
kubectl --token "$(adhar auth token)" auth can-i create deployments -n payments-dev
```

The first command shows username `oidc:alice@example.com` with groups `oidc:org-adhar` and `oidc:ws-team-adhar.payments`. The second answers `yes`.

## Offboarding

When someone leaves, remove them in the Console: **Settings → Members → Remove** takes them out of the organisation's groups and every team group in it. Or remove them from the groups yourself:

```bash
adhar auth group remove-member ws-team-adhar.payments alice@example.com
# Out of the organisation altogether:
adhar auth group remove-member org-adhar alice@example.com
```

Their next token has no team group, so Kubernetes, the Console and every single-sign-on service stop giving team access. A token they already have keeps working until it expires.

Gitea follows the groups too: the person leaves the Gitea team `payments` at their next Gitea sign-in, or within five minutes through the sync job.

To stop them signing in at all, disable the user in Keycloak: `adhar auth user update alice@example.com --status inactive`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| User signs in everywhere but sees no namespaces | The Keycloak group name is not `ws-team-<organisation>.<team>` (for example an old `ws-team-payments`) | Add them to the right group (**Settings → Teams**); check `adhar auth token --show` |
| `kubectl` returns `Unauthorized` with a valid token | OIDC is not on for the API server, or `--oidc-client-id` is not `kubernetes` | Ask the platform team; the audience is `kubernetes`, not `adhar-cli` |
| `Forbidden` for a member who should have access | The token is older than their group membership | `adhar auth login … --force` for a new token |
| Project refused: `exceeds the … team's tenant quota` | The team's allowance is used up | Raise the `<organisation>.<team>` entry in `allowances.yaml`, or lower the project's quotas |
| Team quota never refuses anything | The package is off; there is no `<organisation>.<team>` entry and no `default`; the entry is keyed by the bare team name for a team outside `adhar`; cert-manager is missing; or the checker is down (it lets everything through) | `adhar stack status adhar-tenant-quotas`; `adhar stack status cert-manager`; check the ConfigMap keys |
| Project `READY=False`, `TenancyReady=False` | The organisation or team it names does not exist in `adhar-system`, or the team is in another organisation | Create the Team (Step 2), or fix `organisation` / `team` |
| Project `READY=False`, events name `kargo.akuity.io` kinds | Kargo is not installed or not healthy yet, for example after it was turned off | Namespaces, quotas and access are still created; `adhar stack enable kargo` for promotion |
| Team member sees nothing in Argo CD | Their token has no `ws-team-…` group, or the Project's AppProject has not been updated yet | `adhar auth token --show`; check `kubectl -n adhar-system get appproject payments -o yaml` lists the `team` role |
| Member is not in the Gitea team | Gitea applies the group map at the next Gitea sign-in | Sign out of Gitea and in again; the sync job runs every five minutes |
| Member cannot push to a repository | The repository is not granted to the team | Declare a `Repository` with `team: payments` for it |
| A Service in `payments-dev` can't be reached from another team's namespace | By default only the same namespace, `adhar-system` and the Gateway may connect | Add a NetworkPolicy in the target namespace that allows that source |
| Argo CD refuses to deploy a repository into the project | The AppProject allows only the organisation's Gitea repositories (`adhar/*`) | Add the source to `allowedSourceRepos` on the Project |

## Next steps

- **[Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service)** — the team's first service with a database
- **[Promote Across Environments](/docs/guides/promote-across-environments)** — how the dev, test and prod environments you made are used
- **[Manage Secrets End to End](/docs/guides/manage-secrets)** — how the team gets credentials without seeing the secret store
- **[Security Best Practices](/docs/security/security-best-practices)** — the full login model and API server OIDC settings
