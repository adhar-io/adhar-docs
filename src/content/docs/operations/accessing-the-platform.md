---
title: "Accessing the Platform"
section: "Operations"
order: 2
path: "/docs/operations/accessing-the-platform"
---

# Accessing the Platform

This page shows how to reach every Adhar service: the Console, Argo CD, Gitea, Keycloak, Harbor and the rest. Each service gets its own web address, built from one base domain you choose. It lists the addresses and the logins, walks you through your first sign-in, and shows how to find the problem when a page does not load.

## At a glance

| | |
|---|---|
| **URLs** | `https://<service>.<defaultHost>` (cloud, port 443) · `https://<service>.adhar.localtest.me:8443` (local Kind) |
| **Front door** | One Cilium Gateway, `adhar-gateway` in `adhar-system`, GatewayClass `adhar` |
| **TLS** | Handled at the Gateway, using the certificate in `Secret/adhar-cert` |
| **kubeconfig** | `~/.adhar/clusters/<cluster>/kubeconfig` (mode `0600`), merged as context `adhar-<cluster>` (plain `adhar` for the default cluster name) |
| **Credentials** | `adhar get secrets [-p <provider>]`. Never dig them out of pods |
| **Console login** | Keycloak single sign-on, realm `adhar`. No password to paste |
| **DNS and certificates** | external-dns creates the DNS records; cert-manager gets the wildcard certificate through DNS-01 |
| **Fallback** | `kubectl port-forward` while DNS or a certificate is still settling |

## How a request reaches a service

The **Gateway** is the platform's single front door. Every request from a browser goes through it. The diagram shows the path. Each arrow is a step you can test on its own.

```diagram
gd-request-path
```

Two things follow from this path:

- **Certificates live at the Gateway, not in your app.** Services inside the cluster speak plain HTTP. So a certificate problem never looks like an app problem.
- **A service has a URL only if its package ships an `HTTPRoute`.** An `HTTPRoute` tells the Gateway which hostname goes to which service. A healthy pod with no route has no URL.

Programs inside the cluster use the same path. On Kind, CoreDNS sends `*.adhar.localtest.me` to `cilium-gateway-adhar-gateway.adhar-system.svc.cluster.local`. So when Argo CD looks up Keycloak for sign-in, it uses the same address a browser does. That is why the local Gateway has a third listener on `:8443`. From outside, your machine's port 8443 maps to the Gateway's 443 node port. Inside the cluster, callers reach the Service on 8443 directly.

## One domain drives every URL

You never write a hostname, port or cloud name into a package. You set the base domain once, in `config.yaml`:

```yaml
globalSettings:
  defaultHost: platform.example.com    # every service URL is <service>.platform.example.com
  defaultHttpsPort: 443                # the standard HTTPS port on a cloud
  email: admin@platform.example.com    # used to register for certificates
```

```diagram
ngb-access-domain
```

`adhar up` stores these settings on the `AdharPlatform` resource. When the platform fills its Git repositories, the controller swaps the local domain in every stack file for your host.

| Service | URL |
|---|---|
| Console | `https://console.<defaultHost>` |
| Argo CD | `https://argocd.<defaultHost>` |
| Gitea | `https://gitea.<defaultHost>` |
| Keycloak | `https://keycloak.<defaultHost>` |
| OpenBao (secrets) | `https://openbao.<defaultHost>` |
| Harbor | `https://harbor.<defaultHost>` |
| Nexus | `https://nexus.<defaultHost>` |

The table shows the main services. OpenBao is on in the production profile only. The local profile also serves Grafana, Tekton, Kargo and RustFS at `grafana.`, `tekton.`, `kargo.` and `rustfs.`. To list every URL your platform serves, run `kubectl get httproute -A`.

On a cloud the port is the standard 443. So sign-in addresses such as `https://keycloak.<defaultHost>/realms/adhar` have no port number to keep in step.

### Local Kind versus cloud

| | Local (Kind) | Cloud / on-prem |
|---|---|---|
| Base domain | `adhar.localtest.me` (public DNS points it at 127.0.0.1) | `globalSettings.defaultHost`, a DNS zone you hand to your DNS provider |
| Reaching the Gateway | Your port `8443` → node port `30443` | A cloud load balancer on 443. Where there is none (Civo compute mode, `custom` hosts), the Gateway listens on 80/443 on every node |
| Gateway Service | `NodePort`, fixed at 30080/30443 | `LoadBalancer` with an external address |
| Certificate | Signed by a local CA that `adhar up` makes this machine trust, so browsers show no warning | A Let's Encrypt wildcard `*.<defaultHost>` through DNS-01 |
| DNS setup | None needed, and none possible | Hand the zone to your DNS provider **before** `adhar up` |

`adhar up --port 9443` moves the local HTTPS port (default `8443`). The HTTP port is *port − 363*, so `9443` gives `9080`. If a port is taken, Kind moves up to the next free one and tells you. Read the output; do not assume 8443.

## kubeconfig

A **kubeconfig** is the file `kubectl` reads to know which cluster to talk to and who you are. `adhar up` writes one to `~/.adhar/clusters/<cluster>/kubeconfig` (mode `0600`). It also adds the cluster to `~/.kube/config` as context `adhar-<cluster>` and makes it current. A cluster with the default name `adhar` gets the context `adhar`, not `adhar-adhar`.

```bash
kubectl config current-context      # adhar-dev
kubectl get nodes

# or use the standalone file (scripts, CI, another shell):
export KUBECONFIG=~/.adhar/clusters/dev/kubeconfig
```

- Running `adhar up` again for the same cluster **replaces** those entries. If the same name now points at a different API server, the old entry is kept as `<name>@<old host>`, and the old file as `kubeconfig.<old host>` beside the new one.
- Every `adhar` command finds its cluster in this order: `--kubeconfig`, then `$KUBECONFIG`, then `~/.kube/config`.

## Credentials

Do not copy passwords out of pods or YAML. The CLI reads the platform's labelled login Secrets from the cluster your kubeconfig points at:

```bash
adhar get secrets                 # the logins you need to sign in: Argo CD, Gitea, the Keycloak admin
adhar get secrets -p argocd       # one set: the ArgoCD admin login
adhar get secrets -p gitea
adhar get secrets -p keycloak
adhar get secrets --all           # every credential in the cluster
```

`-p` is short for `--provider`. Despite the name, it picks a *credential set*, not a cloud:

- The built-in sets are `argocd`, `gitea`, `keycloak`, `adhar-console`, `openbao`, `vault`, `postgres`, `redis`, `harbor` and `rustfs`.
- A package with its own login can publish a Secret labelled `adhar.io/cli-secret=true` and `adhar.io/package-name=<package>`. Then `-p <package>` works for it too.

The **Console** uses Keycloak single sign-on (SSO): one login for every platform UI. Sign in at `https://console.<defaultHost>` with your Keycloak user. There is no secret to paste.

Where does a Keycloak user come from?

- **On the local profile**, two test users exist: `user1@noreply.com` (a platform admin) and `user2@noreply.com` (a developer). `adhar get secrets -p keycloak` prints their passwords.
- **On every other profile** there are no test users, so `adhar get secrets` prints none. Anyone can sign up on the Keycloak page; a new account belongs to `base-user` and can do nothing until someone adds it to a group. The Keycloak admin (`adhar get secrets -p keycloak`) can also create users and add them to `platform-admin` or another group. See [Security Best Practices](/docs/security/security-best-practices#sign-up).

### The secrets backend

A **secrets backend** is a safe that stores passwords and keys outside Git.

| Profile | Backend |
|---|---|
| Production | **OpenBao** (`security/openbao`), an open-source fork of HashiCorp Vault |
| Local | None. A single Kind node does not need one; the platform falls back to Kubernetes-backed stores |

The `vault` package ships turned off. Only one of `openbao` and `vault` may be on, because both claim the same objects.

OpenBao speaks Vault's API, and the platform keeps Vault's names. So nothing that reads secrets needs to know which one runs:

- The External Secrets provider is still `vault:`.
- The `ClusterSecretStore` is still named `vault`.
- A Service named `vault` answers on `vault.adhar-system.svc.cluster.local:8200`. The store itself points at `openbao.adhar-system.svc.cluster.local:8200`.

That store serves `adhar-system` only. App namespaces read OpenBao through their own `SecretStore`. See [Manage Secrets End to End](/docs/guides/manage-secrets).

### Credential rotation

The `adhar-credential-rotation` package replaces the day-0 `gitea_admin` and Argo CD `admin` passwords with random ones. It is on in the production profile and off locally, so the local passwords in these docs keep working.

- It updates the Secrets that `adhar get secrets` reads.
- When a secrets backend is installed, it also writes **break-glass** copies (emergency-access copies) to `secret/adhar/bootstrap-credentials`. With no backend, it skips that copy.

## Sign in for the first time

The day-0 passwords exist so you can get in before SSO works. Your first session has one goal: prove SSO works, then let the platform replace those passwords.

```diagram
do-credential-lifecycle
```

1. **Make sure you are on the right cluster.**

   ```bash
   kubectl config current-context        # adhar-<cluster>
   adhar get status                      # Ready, with package health
   ```

   **Check:** the context is the cluster you mean, and the platform says Ready.

2. **Read the day-0 logins** for Argo CD and Gitea. Sign in to each once as the local admin.

   ```bash
   adhar get secrets -p argocd
   adhar get secrets -p gitea
   ```

   **Check:** both UIs load over HTTPS at `https://argocd.<defaultHost>` and `https://gitea.<defaultHost>` (locally, add `:8443`).

3. **Sign in through Keycloak as a normal (non-admin) user.** Open the Console at `https://console.<defaultHost>` with your Keycloak user in realm `adhar`. On a cloud platform, create that user first, as above, and add it to `platform-developer`. Then sign in to Argo CD with *Log in via Keycloak*.

   **Check:** the Argo CD application list is **not** empty. An empty list after a good SSO login is a permissions (RBAC) bug, not a missing cluster. See [Troubleshooting](/docs/reference/troubleshooting). Fix it before you go on, or rotation will lock you out.

4. **Turn on rotation.** In the production profile it is already on. Elsewhere, set the package's stack entry to `enabled: "true"`. For break-glass copies, enable `openbao` the same way, because the local profile has no secrets backend.

   ```yaml
   - name: "adhar-credential-rotation"
     enabled: "true"                 # a quoted string, not a boolean
     namespace: "adhar-system"
     category: "security"
     manifestPath: "security/adhar-credential-rotation/manifests"
   ```

   `adhar stack enable adhar-credential-rotation` makes this edit for you, then `adhar upgrade` applies it. You need an editable copy of the stack first; see [Customization](/docs/operations/customization).

   **Check:** the marker Secret exists, and the old `gitea_admin` / `admin` passwords no longer work.

   ```bash
   kubectl -n adhar-system get secret bootstrap-credentials-rotated
   ```

5. **Know where the break-glass copies are.** The new passwords are at `secret/adhar/bootstrap-credentials` in the secrets backend. Teams cannot reach them:

   - `ClusterSecretStore/vault` serves only `adhar-system`.
   - A team's own `SecretStore` reads only `secret/tenants/<namespace>/`.
   - OpenBao's `platform-developer` and `platform-viewer` policies deny `secret/adhar/*`.

   To read them you need `platform-admin` in OpenBao, the root token, or rights in `adhar-system`. See [Security Best Practices](/docs/security/security-best-practices). On a platform built before these limits existed, run `adhar upgrade` before you rely on the copies.

To rotate again, delete the `bootstrap-credentials-rotated` marker Secret.

## Tokens for the CLI and scripts

Scripts cannot click through a browser login. Instead, the CLI signs in to Keycloak (through the `adhar-cli` client) and hands you a token.

```diagram
ngb-access-token
```

```bash
adhar auth login alice \
  --issuer https://keycloak.platform.example.com/realms/adhar   # locally: --insecure, no --issuer
adhar auth whoami                       # who you are and your groups
TOKEN=$(adhar auth token)
curl -H "Authorization: Bearer $TOKEN" https://<service>.<defaultHost>/…
```

`adhar auth token` prints only the token. Services behind the platform's oauth2-proxy in bearer mode accept it as is. That is how scripts reach API services.

## DNS and TLS are automatic

On a cloud, DNS records and the wildcard certificate appear without manual steps. You only need to hand the zone `<defaultHost>` to your DNS provider first.

```diagram
ngb-access-dns-tls
```

| Piece | What it does |
|---|---|
| **DNS provider** | Taken from the environment's cloud. To use another, set `globalSettings.dnsProvider` to `digitalocean`, `aws`, `gcp`, `azure`, `civo`, `cloudflare` (common for on-prem), or `none` to turn it off |
| **Credentials** | The CLI writes them into the `adhar-dns-provider` Secret in `adhar-system`. They never go into Git |
| **external-dns** | Runs with `--domain-filter=<defaultHost>` and an owner id per cluster. Creates one record per platform `HTTPRoute` hostname, pointing at the Gateway's load balancer |
| **cert-manager** | Gets `*.<defaultHost>` through the DNS-01 issuer `adhar-letsencrypt-dns` and stores it in `Secret/adhar-cert`. Without a DNS-01-capable provider, the Gateway keeps `adhar-selfsigned` |

**DNS-01** means Let's Encrypt checks you own the domain by asking you to create a special DNS record. That is why cert-manager needs DNS credentials.

> **Warning:** On AWS the Route 53 solver **needs a region**. Without one, the challenge stays pending and no `_acme-challenge` TXT record is written. Every URL then fails TLS, while DNS, the load balancer and the Gateway all look healthy.

> **Warning:** Short-lived cloud credentials (SSO sessions, assumed roles) work until they expire. Then certificate renewal stops without warning. Use a long-lived key for the platform's DNS identity.

## Check each layer

Go down the request path in order. The first command that fails tells you which layer to fix.

| # | Layer | Command | Expect |
|---|---|---|---|
| 0 | Cluster | `kubectl config current-context` | The cluster you mean |
| 1 | Platform | `adhar get status` | Ready, packages healthy |
| 2 | Gateway | See below | `PROGRAMMED=True` |
| 3 | Gateway Service | `kubectl get svc -n adhar-system cilium-gateway-adhar-gateway` | Cloud: `LoadBalancer` with an address. Local: `NodePort` 30080/30443 |
| 4 | DNS | `dig +short console.<defaultHost>` | Gives that address |
| 5 | Certificate | `kubectl -n adhar-system get secret adhar-cert` | The Secret exists |
| 6 | Route | `kubectl get httproute -A \| grep console` | A route claims the hostname |
| 7 | End to end | `curl -sI https://console.<defaultHost> \| head -1` | An HTTP status line: 200, or a redirect to sign-in |

The Gateway check in full:

```bash
kubectl get gateway -n adhar-system adhar-gateway \
  -o custom-columns=NAME:.metadata.name,PROGRAMMED:'.status.conditions[?(@.type=="Programmed")].status'
```

Two more checks the table does not cover:

- **Crossplane can create resources.** `adhar get status` does not check this. The list must not be empty:

  ```bash
  kubectl get clusterproviderconfigs.kubernetes.m.crossplane.io
  ```

- **SSO gives the right permissions.** Sign in to Argo CD **through Keycloak**, not as the local admin, and check you see the full application list.

## Find the broken layer

When a URL does not answer, take these steps in order. Each step skips one more layer.

```diagram
ngb-access-debug-ladder
```

1. **Is anything answering?**

   ```bash
   curl -sk -o /dev/null -w 'HTTP %{http_code}\n' https://<svc>.<host>
   ```

   `000` means `curl` got no HTTP response at all: the name did not resolve, the connection was refused or timed out, or it opened and nothing answered. With DNS and the load balancer in place, the usual cause is a Gateway that is not Programmed. A TLS error means the Gateway is fine and the certificate is not.

2. **Skip DNS.** This sends the request straight to the load balancer address, with the right hostname. If it works, only DNS is wrong.

   ```bash
   curl -k --resolve <svc>.<host>:443:<LB-IP> https://<svc>.<host>
   ```

3. **Skip the Gateway.** Port-forward the service and open it directly. If this works, the problem is the Gateway, route or certificate, not the app.

   ```bash
   kubectl port-forward -n adhar-system svc/argo-cd-argocd-server 8443:443
   # https://localhost:8443
   kubectl port-forward -n adhar-system svc/console 3000:80
   # http://localhost:3000
   ```

4. **Skip the Service.** If this works but step 3 did not, the Service's selector or endpoints are wrong.

   ```bash
   kubectl port-forward -n adhar-system pod/<pod> <port>:<port>
   ```

5. **Read the pod.**

   ```bash
   kubectl -n adhar-system logs <pod>
   kubectl -n adhar-system describe pod <pod>
   ```

### The local certificate

A new local platform does not show a browser warning. `adhar up` signs the platform certificate with a local certificate authority (CA) and makes this machine trust that CA:

- The CA is created once, in `~/.adhar/ca`. If you already use mkcert, its CA is used instead.
- Trust is added once per machine, for your user only, with no `sudo`: the login keychain on macOS, the CurrentUser Root store on Windows, and Chrome's and Firefox's certificate databases on Linux (this needs `certutil`). macOS and Windows show their own confirmation window once.
- A run with no terminal, such as CI, skips the trust step. The certificate is still signed by the CA.
- The certificate is chosen when the cluster is created. A cluster made by an older CLI keeps its self-signed certificate until `adhar up --recreate`.
- `ADHAR_LOCAL_TLS=self-signed adhar up` keeps the old self-signed certificate.

On a cluster that still has a self-signed certificate, you can save that certificate and trust it in your operating system or browser yourself:

```bash
kubectl -n default get secret adhar-cert \
  -o jsonpath='{.data.ca\.crt}' | base64 -d > adhar-ca.crt
```

This copy lives in the `default` namespace. The `adhar-cert` Secret in `adhar-system` is the Gateway's serving certificate and has no `ca.crt` key.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `HTTP 000` on every URL | The Gateway never became Programmed | Run `adhar up` again; see [Troubleshooting](/docs/reference/troubleshooting) |
| Browser TLS warning locally | The cluster was created before local CA signing, or the trust confirmation was declined | `adhar up --recreate`, and accept the confirmation. See [The local certificate](#the-local-certificate) |
| DNS works, TLS fails | No DNS-01 provider, or an expired cloud credential | Check `adhar-dns-provider` and the cert-manager logs |
| `adhar get secrets -p <name>` prints nothing | `-p` (`--provider`) takes a credential-set name, and nothing has that name | Use a name from `adhar get secrets --help`, e.g. `-p argocd` |
| Locked out after rotation | Rotation ran before SSO worked for a normal user | Read the break-glass copy at `secret/adhar/bootstrap-credentials` as `platform-admin` or with the OpenBao root token |
| `adhar cluster list` says "No clusters found" | Without `--file` it knows no cloud; it lists only local Kind clusters | `adhar cluster list --file config.yaml` |
| `adhar up -f config.yaml` built everything | Without `--env`, **every** environment in the file is built: those with `isolation: namespace` (the default) as namespaces on one shared cluster, each `isolation: cluster` one as its own cluster | Pass `--env <name>` to act on one |

## Next steps

- [Troubleshooting](/docs/reference/troubleshooting): find the fix from the symptom, for each layer above.
- [CLI Reference](/docs/reference/cli): every command and flag.
- [Production](/docs/operations/production): hardening the front door, backups and disaster recovery.
- [Local (Kind)](/docs/providers/local-kind): the local setup in full.
