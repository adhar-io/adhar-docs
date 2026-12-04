---
title: "Manage Secrets End to End"
section: "Guides"
order: 4
path: "/docs/guides/manage-secrets"
---

# Manage Secrets End to End

A **secret** is a value your app needs but nobody else should see: an API key, a password, a token. This guide follows one secret through its whole life: you store it once in OpenBao, the platform copies it into your namespace, your app reads it, and later you change it and remove it. The value never goes into Git.

## What you'll build

An app `orders` in namespace `payments-dev` that reads a third-party API key and a webhook signing secret from OpenBao:

```diagram
ha-secret-flow
```

Five pieces, each with one job:

| Piece | Where it lives | What it holds |
|---|---|---|
| OpenBao, a secret store (its KV v2 engine is mounted at `secret/`) | `openbao-0` in `adhar-system` | The **values**, with a history of versions, under `secret/tenants/payments-dev/` |
| `ServiceAccount` `adhar-secrets` | Your namespace, committed to Git | The **identity** OpenBao checks; it proves which namespace is asking |
| `SecretStore` | Your namespace, committed to Git | **How** to reach OpenBao and log in as that ServiceAccount |
| `ExternalSecret` | Your namespace, committed to Git | **Which** path and keys to fetch, and how often |
| `Secret` | Your namespace, made by External Secrets | A **copy** of the values for pods to read |

## Prerequisites

- External Secrets, which is on in every profile. Check with `adhar stack status external-secrets`.
- OpenBao, which is on in the production profile and off locally. Check with `adhar stack status openbao`.
- The `tenant` role in OpenBao. `kubectl -n adhar-system logs job/openbao-bootstrap | grep "role tenant"` shows `creating kubernetes auth role tenant`.
- A namespace your team can deploy to. See [Onboard a Team](/docs/guides/onboard-a-team).

On a local platform, turn OpenBao on first:

```bash
adhar stack enable openbao
adhar upgrade
```

OpenBao cannot run next to the `vault` package, because both claim `ClusterSecretStore/vault` and `Service/vault`. The command offers to turn the other one off.

> **Note:** The namespace limits described here come with the current platform packages. They take effect once those are synced with `adhar upgrade`. A platform that has not been upgraded still lets every namespace use the `vault` store, and has no `tenant` role.

## How it works

**OpenBao holds the real values.** It is the Linux Foundation fork of Vault and works the same way. It runs as a single server with its own disk. A setup Job runs on every Argo CD sync. It starts, unlocks ("unseals") and configures OpenBao, and running it twice is safe:

| What the setup configures | Detail |
|---|---|
| KV v2 secrets engine at `secret/` | Every write makes a new version; old versions are kept |
| `kubernetes` login role `external-secrets` | Only for the External Secrets controller's ServiceAccount (`external-secrets` in `adhar-system`). Reads `secret/data/*` and `secret/metadata/*`: every path. Used by the platform's own store. |
| `kubernetes` login role `tenant` | For a ServiceAccount named `adhar-secrets` in **any** namespace. Its policy `tenant-secrets` allows reading `secret/data/tenants/<namespace>/*`, and reading and listing `secret/metadata/tenants/<namespace>/*`. `<namespace>` is the namespace of the ServiceAccount that logged in. |
| Sign-in for people, through Keycloak (OIDC) | `platform-admin`: everything. `platform-developer`: create, read, update, delete and list under `secret/*`. `platform-viewer`: read and list under `secret/*`. |

Developers and viewers are also explicitly **denied** the platform's own paths `secret/data|metadata/adhar/*`, `adhar-ai/*` and `vllm/*`. A deny beats the broad grant.

**A namespace reads only its own path.** There are two kinds of store, and a team can use only one of them:

```diagram
nga-secret-boundary
```

With the `tenant` role, the caller does not say which namespace it is. OpenBao reads it from the ServiceAccount token it checked at login. A team can only get a token for a ServiceAccount in a namespace it controls. So `payments-dev` reads `secret/tenants/payments-dev/…` and nothing else: not `payments-prod`, not another team's paths, not the platform's.

**The platform's own stores serve only the platform.** These cluster-wide stores can reach everything, so they only serve namespaces with certain **names**. A team cannot create or rename those namespaces.

| ClusterSecretStore | Reaches | Serves namespaces |
|---|---|---|
| `vault` | Every OpenBao path, through role `external-secrets` | `adhar-system` |
| `platform` | Every Secret in `adhar-system` | `adhar-system` |
| `keycloak` | Secrets in `adhar-system` | `adhar-system` |
| `argocd` | Secrets in `adhar-system` | `adhar-system` |
| `gitea` | Secrets in `adhar-system` | `adhar-system`, `adhar-environments` |

If an `ExternalSecret` in any other namespace names one of these stores, External Secrets refuses it before it reaches OpenBao. The `conditions` block does this:

```yaml
# Comes with the openbao package — shown so you can see it; do not copy it.
apiVersion: external-secrets.io/v1
kind: ClusterSecretStore
metadata:
  name: vault
spec:
  conditions:
    - namespaces: [adhar-system]   # only the platform's namespace may use it
  provider:
    vault:
      server: "http://openbao.adhar-system.svc.cluster.local:8200"
      path: "secret"
      version: "v2"
      auth:
        kubernetes:
          mountPath: "kubernetes"
          role: "external-secrets"
          serviceAccountRef: { name: "external-secrets", namespace: "adhar-system" }
```

**Each organisation has one store for its own platform credentials.** Some platform features need a credential inside a team namespace: Kargo needs Git and registry logins, and database backups need object-store keys. No shared store hands out platform admin credentials. Instead, each `Organisation` gets its own ClusterSecretStore, `tenant-<organisation>`:

| | `tenant-<organisation>` |
|---|---|
| Can read | One Secret in `adhar-system`: `tenant-<organisation>-delivery` (RBAC `resourceNames`) |
| What that Secret holds | The organisation's own logins: a Gitea bot, a pull-only Harbor robot, an object-store user limited to its own buckets and backup folder, and messaging users |
| Serves | Only namespaces labelled with that organisation (`adhar.io/organisation`) **and** `adhar.io/plane: workload`. The platform sets both labels; team roles cannot change them |
| Used by | Kargo in a Project namespace (`kargo-git`, `kargo-image`), tenant database backups (`<database>-backup-s3`), Dapr and messaging credentials |

This store is not for app secrets. It is also not a wall between teams of the same organisation. See [What is enforced, and what is not](#what-is-enforced-and-what-is-not).

**External Secrets does the copying.** It watches `ExternalSecret` objects. On a schedule it reads the named paths through a store and writes an ordinary Kubernetes `Secret`. Pods never talk to OpenBao, and OpenBao never needs to know which pods exist.

**Git holds pointers, never values.** The ServiceAccount, the `SecretStore` and the `ExternalSecret` contain only names and paths, so you commit them with the rest of the app. CI checks the other half: every `app-ci` run scans the code with **gitleaks** (`--exit-code=1`), and the image is signed only if all checks pass. A committed password stops the build before anything deploys.

## Step 1 — Choose a path

Decide where the secret lives before you write it, because a namespace can only read under `secret/tenants/<namespace>/`. That first part is fixed. Below it, pick a naming pattern. This guide uses `tenants/<namespace>/<app>/<purpose>`:

```text
secret/
├── adhar/              # platform — emergency admin credentials (denied to developers and viewers)
├── adhar-ai/           # platform — the AI layer's LLM credential (denied)
├── vllm/               # platform — the Hugging Face token (denied)
└── tenants/
    ├── payments-dev/   # readable only from namespace payments-dev
    │   └── orders/
    │       └── config  # api-key, webhook-secret
    └── payments-prod/  # readable only from namespace payments-prod
```

Each environment namespace has its own path, so a dev namespace can never read prod values. If two namespaces need the same key, write it twice.

**Check:** your path starts with `tenants/<the namespace that will read it>/`.

## Step 2 — Write the secret

The value has to be stored in OpenBao first. There is no YAML for this on purpose: YAML goes into Git, and the value must not. Who can write depends on the OpenBao policy their Keycloak group maps to:

| Who | Can write | How |
|---|---|---|
| `platform-developer`, `platform-admin` | Anywhere under `secret/` (developers: except `adhar/`, `adhar-ai/` and `vllm/`) | UI or `bao` CLI |
| App-team groups (`ws-team-<organisation>.<team>`) | Nothing: they get only OpenBao's `default` policy | Ask the platform team, or add a team policy and group mapping |
| Operators with the root token | Everything | Emergencies only |

**In the UI.** Open `https://openbao.<host>`, choose OIDC, and sign in with Keycloak. Under the `secret` engine, create `tenants/payments-dev/orders/config` with the keys `api-key` and `webhook-secret`.

**From the CLI,** signed in as a developer:

```bash
bao kv put secret/tenants/payments-dev/orders/config api-key=<api-key> webhook-secret=<webhook-secret>
```

**In an emergency, as an operator.** The setup saved the root token in the `openbao-keys` Secret. It can do anything, so use it rarely:

```bash
ROOT=$(kubectl -n adhar-system get secret openbao-keys \
  -o jsonpath='{.data.init\.json}' | base64 -d | jq -r .root_token)

# Type the values in; they then stay out of your shell history.
read -rs API_KEY; read -rs WEBHOOK_SECRET

kubectl -n adhar-system exec -i openbao-0 -- env BAO_TOKEN="$ROOT" \
  bao kv put secret/tenants/payments-dev/orders/config \
    api-key="$API_KEY" webhook-secret="$WEBHOOK_SECRET"
```

**Check:** read the details only, never the values.

```bash
kubectl -n adhar-system exec openbao-0 -- env BAO_TOKEN="$ROOT" \
  bao kv metadata get secret/tenants/payments-dev/orders/config
```

You see `current_version` `1` and a `created_time`.

> **Warning:** Do not use `adhar secrets create` for this. It makes a plain Kubernetes Secret directly in a namespace. That is fine for a quick test on a laptop. But the value is then only in the cluster: not in OpenBao, with no versions, and it disappears with the namespace.

## Step 3 — Give the namespace its SecretStore

The namespace needs a way to log in to OpenBao. Do this once per namespace: add the ServiceAccount the `tenant` role trusts, and a `SecretStore` that logs in as it. Both go in the app's repository; neither contains anything secret.

```yaml
# deploy/envs/dev/secretstore.yaml  (or your manifest folder)
apiVersion: v1
kind: ServiceAccount
metadata:
  name: adhar-secrets                 # must be exactly this name: the tenant role trusts only it
  namespace: payments-dev
---
apiVersion: external-secrets.io/v1
kind: SecretStore                     # for this namespace only, not ClusterSecretStore
metadata:
  name: openbao
  namespace: payments-dev
spec:
  provider:
    vault:
      server: "http://openbao.adhar-system.svc.cluster.local:8200"
      path: "secret"                  # the KV mount; keys below are relative to it
      version: "v2"
      auth:
        kubernetes:
          mountPath: "kubernetes"
          role: "tenant"              # the role that limits you to your own path
          serviceAccountRef:
            name: "adhar-secrets"     # the ServiceAccount above
```

Commit it, and Argo CD applies it. The namespace the store is in decides what it can read: here, `secret/tenants/payments-dev/*`.

**Check:**

```bash
kubectl -n payments-dev get secretstore openbao
```

The store shows `READY` `True`. If not, see the first rows of [Troubleshooting](#troubleshooting).

## Step 4 — Commit the ExternalSecret

The ExternalSecret tells External Secrets which values to copy into your namespace. Put it next to the workload. It names a path and keys; the values never appear.

```yaml
# deploy/envs/dev/externalsecret.yaml
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: orders-config
  namespace: payments-dev
spec:
  secretStoreRef:
    kind: SecretStore
    name: openbao                      # the store from Step 3
  refreshInterval: 15m                 # how often to read OpenBao again (0 = never)
  # refreshPolicy: Periodic            # default; OnChange = only when this object changes;
  #                                    # CreatedOnce = write once, never update
  target:
    name: orders-config                # the Kubernetes Secret to make
    creationPolicy: Owner              # delete the Secret when this object is deleted
  data:
    - secretKey: API_KEY               # key in the Kubernetes Secret
      remoteRef:
        key: tenants/payments-dev/orders/config   # path, without the `secret/` mount
        property: api-key              # one field of that entry
    - secretKey: WEBHOOK_SECRET
      remoteRef:
        key: tenants/payments-dev/orders/config
        property: webhook-secret
```

To copy every field of the entry as it is, use `dataFrom` instead of `data`:

```yaml
  dataFrom:
    - extract:
        key: tenants/payments-dev/orders/config   # each field becomes a Secret key
```

Commit and push; Argo CD applies it. The `edit` and `admin` roles may create `ExternalSecret` and `SecretStore`. So a team with `admin` in `payments-dev` can also `kubectl apply` all three objects while testing.

**Check:**

```bash
kubectl -n payments-dev get externalsecret orders-config
kubectl -n payments-dev get secret orders-config -o jsonpath='{.data}' | jq 'keys'
adhar secrets list --external -s payments-dev
```

- The ExternalSecret shows `STATUS` `SecretSynced` and `READY` `True`.
- The Secret has the keys `API_KEY` and `WEBHOOK_SECRET`.
- The CLI shows the same. On `adhar secrets`, the namespace flag is `-s`; `-n` is the name.

## Step 5 — Consume it in the application

Now point the app at the Kubernetes Secret, like any other Secret. Choose how by what should happen when the value changes:

| How the app reads it | Sees a new value without a restart? | Use for |
|---|---|---|
| `env` / `envFrom` | **No**: read once when the process starts | Values that rarely change, where a restart is fine |
| Mounted as a file (no `subPath`) | Yes, after Kubernetes updates the file, if the app reads the file again | Values you want to change without downtime |
| Mounted as a file with `subPath` | **No** | Avoid for secrets that change |

This is the container part of the workload. It works the same in a Deployment and in the Argo Rollout the promotion overlays use. The commands below assume a Deployment called `orders`.

```yaml
# deploy/base/<workload>.yaml — container section
      containers:
        - name: app
          env:
            - name: API_KEY                       # read once, when the app starts
              valueFrom:
                secretKeyRef: { name: orders-config, key: API_KEY }
          volumeMounts:
            - name: webhook
              mountPath: /var/run/secrets/orders  # file: /var/run/secrets/orders/WEBHOOK_SECRET
              readOnly: true
      volumes:
        - name: webhook
          secret:
            secretName: orders-config
            items:
              - { key: WEBHOOK_SECRET, path: WEBHOOK_SECRET }   # only this key becomes a file
```

**Check,** without printing the value:

```bash
kubectl -n payments-dev exec deploy/orders -- sh -c 'test -n "$API_KEY" && echo API_KEY set'
kubectl -n payments-dev exec deploy/orders -- ls /var/run/secrets/orders
```

You see `API_KEY set` and `WEBHOOK_SECRET`.

## Step 6 — Refresh on demand

External Secrets reads OpenBao again every `refreshInterval` and updates the Secret if the value changed. So a change in OpenBao reaches the Secret within one interval: `15m` in the example. The platform's own ExternalSecrets use between `1m` and `1h`.

Shorter intervals mean more reads on OpenBao. With hundreds of ExternalSecrets, keep intervals in minutes, not seconds.

To copy the new value right now, change the `force-sync` annotation:

```bash
kubectl -n payments-dev annotate externalsecret orders-config \
  force-sync="$(date +%s)" --overwrite
```

**Check:**

```bash
kubectl -n payments-dev get externalsecret orders-config \
  -o jsonpath='{.status.refreshTime}{"\n"}'
```

The time shown is now.

## Step 7 — Rotate

To **rotate** a secret is to replace it with a new value, for example because it leaked or is old.

```diagram
ha-secret-rotation
```

First save a fingerprint (hash) of the current value, so you can tell when the Secret changes. Compare hashes, never values.

```bash
kubectl -n payments-dev get secret orders-config \
  -o jsonpath='{.data.API_KEY}' | sha256sum
```

1. **Write the new value.** OpenBao saves it as version 2 and keeps version 1.

   ```bash
   read -rs API_KEY
   kubectl -n adhar-system exec -i openbao-0 -- env BAO_TOKEN="$ROOT" \
     bao kv patch secret/tenants/payments-dev/orders/config api-key="$API_KEY"
   ```

   `kv patch` changes one field and keeps the others; `kv put` replaces the whole entry. A `platform-developer` login can run the same `bao kv patch` without the root token.

2. **Let External Secrets pick it up,** or force it with the annotation from Step 6.

3. **Make sure the Kubernetes Secret changed.** Run the hash command again.

   **Check:** the hash is different from the one you saved.

4. **Restart the apps that use it.** The platform does not restart them for you, and environment variables never change in a running process.

   ```bash
   kubectl -n payments-dev rollout restart deploy/orders
   kubectl -n payments-dev rollout status deploy/orders
   ```

   For an Argo Rollout, use the Argo Rollouts `kubectl` plugin instead: `kubectl argo rollouts restart orders -n payments-dev`.

**Check:** the app works with the new value, by its own health check or a real request. Then cancel the old credential where it was issued. Until you do, you have only *added* a credential.

If the new value is wrong, go back to the old version in OpenBao. It is still there:

```bash
kubectl -n adhar-system exec openbao-0 -- env BAO_TOKEN="$ROOT" \
  bao kv rollback -version=1 secret/tenants/payments-dev/orders/config
```

### `SecretRotation` and `adhar secrets rotate`

The platform also has a `SecretRotation` kind; `adhar secrets rotate --name <secret> -s <namespace>` makes one. Its in-cluster composition, `secretrotation-local`, runs one Job per Secret it names. The Job writes a random value into one key of the **Kubernetes** Secret (`rotationKey`, default `password`) and adds the annotation `adhar.io/rotated-at`. It does not use `rotationSchedule` and does not restart `targetServices`.

So:

- **Do not use it on a Secret that an ExternalSecret owns.** On its next refresh, External Secrets writes the OpenBao value back and quietly undoes the change.
- A random value in a Secret does not change the credential where it was issued. Rotating a database password this way changes what the app *sends*, not what the database *accepts*.

For secrets stored in OpenBao, rotation is the four steps above.

## Step 8 — Clean up

Remove things in this order, so no pod is left pointing at nothing:

1. Remove the `env` and volume lines from the workload, commit, and let it restart.
2. Remove `externalsecret.yaml` from Git. Argo CD deletes it, and with `creationPolicy: Owner` the Kubernetes Secret goes too. Keep the SecretStore and ServiceAccount while other ExternalSecrets use them.
3. Delete the values and their history from OpenBao:

   ```bash
   kubectl -n adhar-system exec openbao-0 -- env BAO_TOKEN="$ROOT" \
     bao kv metadata delete secret/tenants/payments-dev/orders/config
   ```

**Check:**

```bash
kubectl -n payments-dev get externalsecret,secret | grep orders-config
```

Nothing is printed.

## What is enforced, and what is not

**Enforced by the platform as shipped:**

| Limit | How |
|---|---|
| A team namespace cannot use the platform's stores (`vault`, `platform`, `keycloak`, `argocd`, `gitea`) | Each store's `conditions` lists namespaces by name; External Secrets refuses the ExternalSecret |
| A namespace reads only `secret/tenants/<its own name>/` | The `tenant-secrets` policy takes the namespace from the checked ServiceAccount token |
| Developers and viewers in OpenBao cannot read or overwrite the emergency admin credentials | Explicit `deny` on `secret/data\|metadata/adhar/*`, `adhar-ai/*`, `vllm/*` |
| A namespace reads only its own organisation's credentials | `tenant-<organisation>` serves only namespaces labelled with that organisation and `adhar.io/plane: workload`, labels the platform sets and team roles cannot change |

**Risks that remain:**

- **The organisation store is shared inside the organisation.** Any workload namespace of the organisation can write its own `ExternalSecret` against `tenant-<organisation>` and read every key of `tenant-<organisation>-delivery`: the Gitea bot, the Harbor robot and the object-store user. Those are scoped to the organisation, not to one team.
- **OpenBao's people groups see a lot.** `platform-developer` and `platform-viewer` read every path under `secret/` except the denied platform paths, including every team's `tenants/…`. `platform-admin` reads everything.
- **Cluster-wide `edit` is outside this limit.** `platform-developer` has `edit` in every namespace. That role reads Secrets in `adhar-system` and may create External Secrets objects there. The namespace conditions keep teams out; they do not limit cluster-wide roles.
- **Whoever runs a namespace can read its secrets.** The namespace is the unit of trust. Anyone who can create the `adhar-secrets` ServiceAccount and a `SecretStore` in `payments-dev` can read everything under `secret/tenants/payments-dev/`.
- **Unseal key and root token.** The setup keeps both in the `openbao-keys` Secret. In production, set up cloud-KMS auto-unseal, and revoke the root token after creating limited admin tokens. See [Security Best Practices](/docs/security/security-best-practices).
- **etcd encryption.** The last copy is a Kubernetes Secret, which is stored in etcd. Protect etcd to match.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `SecretStore` not Ready; OpenBao says the role does not exist | The platform is older than the `tenant` role, or the setup could not find the kubernetes login method | `adhar upgrade`, or `adhar stack sync openbao`; the setup log then shows `creating kubernetes auth role tenant` |
| `SecretStore` not Ready; the ServiceAccount is not found or login is denied | No ServiceAccount called exactly `adhar-secrets` in the store's namespace, or `serviceAccountRef` names another one | Create `ServiceAccount/adhar-secrets` in that namespace; the role trusts only that name |
| ExternalSecret refused: the store does not serve this namespace | It names a platform `ClusterSecretStore` (`vault`, `platform`, …) from a team namespace, or another organisation's `tenant-<organisation>` store | Use your namespace's own `SecretStore` (`kind: SecretStore`) |
| `permission denied` from OpenBao in the ExternalSecret events | The key is outside `tenants/<this namespace>/`: another namespace's path, or a platform path | Write the value under `secret/tenants/<this namespace>/` and point `remoteRef.key` there |
| `ClusterSecretStore vault` not Ready | OpenBao is off or locked (sealed), or the setup Job has not finished | `adhar stack status openbao`; `kubectl -n adhar-system logs job/openbao-bootstrap` |
| `ExternalSecret` `SecretSyncedError`; events say the secret does not exist | The path or property is wrong, or nothing has been written yet | `bao kv get` the exact path; keys are relative to `secret/` |
| Same error with `secret/tenants/…` as the key | The mount is in the key twice | Use `tenants/payments-dev/orders/config`, not `secret/tenants/payments-dev/orders/config` |
| A developer gets `permission denied` writing `secret/adhar/…` | Platform paths are denied to `platform-developer` and `platform-viewer` | Use a `tenants/…` or team path; platform paths need `platform-admin` |
| An ExternalSecret with a missing path holds up an Argo CD sync wave | It reports Degraded, so the wave never moves on | Write the value first, or move the ExternalSecret to a later wave |
| Value changed in OpenBao, app still uses the old one | Environment variables are read at start, or the refresh has not run yet | Force a sync, then `rollout restart` |
| Value went back after `adhar secrets rotate` | External Secrets wrote the OpenBao value back | Rotate in OpenBao instead |
| Team member cannot see the secret in the OpenBao UI | Team groups (`ws-team-<organisation>.<team>`) get only the `default` policy | The platform team writes it, or adds a team policy |
| Both `vault` and `openbao` on; stores keep flipping | They claim the same `ClusterSecretStore` and `Service` | Turn one off: `adhar stack disable vault` |
| CI fails at the gitleaks stage | A credential is in the code | Remove it, rotate it where it was issued (it has already leaked), and read it through an ExternalSecret |

## Next steps

- **[Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service)** — database passwords the platform makes for you, with no OpenBao entry
- **[Onboard a Team](/docs/guides/onboard-a-team)** — the groups that decide who can write secrets
- **[Security Best Practices](/docs/security/security-best-practices)** — auto-unseal, etcd encryption and the rest of the hardening list
- **[Backup and Restore](/docs/guides/backup-and-restore)** — OpenBao's data needs backups like any other
