---
title: "Configuration"
section: "Getting Started"
order: 5
path: "/docs/getting-started/configuration"
---

# Configuration

A local platform needs no configuration: `adhar up` works with its defaults. A cloud platform needs one file, `config.yaml`. **That file describes the cluster, not the platform**: where it runs, how big it starts and how big it may grow. Read this page when you move off the laptop. Prepare the account first (credentials, DNS zone, quota), as in [Set up a cloud platform](/docs/getting-started/installation#set-up-a-cloud-platform).

```diagram
ds-config-boundary
```

What gets installed on the cluster (Cilium, the Gateway, Argo CD, Gitea, Crossplane and the packages) comes from the platform stack in Git, never from this file.

## At a glance

| | |
|---|---|
| **File** | `config.yaml` (any name works), used as `adhar up -f <file> --env <name>` |
| **Parts** | `globalSettings` → `providers` → `environmentTemplates` → `environments` |
| **Required** | `environmentTemplates` and `environments`. `globalSettings` and `providers` get defaults, but always set them |
| **Providers** | In practice **one** cloud provider, marked `primary: true` (see [providers](#providers)) |
| **Check the file** | `adhar config validate ./config.yaml` |
| **See the merged result** | `adhar config export --file <file> --resolve` · `adhar up -f <file> --env <name> --dry-run` |
| **Secrets** | Never in this file. Use environment variables, credential files, workload identity or External Secrets |

## A minimal cloud config

This file builds one DigitalOcean cluster for an environment called `dev`:

```yaml
globalSettings:
  adharContext: adhar-mgmt
  defaultHost: platform.example.com   # your domain; delegate it to this cloud before you run
  defaultHttpPort: 80
  defaultHttpsPort: 443               # 443 keeps the port out of every URL
  enableHAMode: true                  # run the basic parts with extra copies
  email: admin@example.com            # your Let's Encrypt account address

providers:
  digitalocean:
    type: digitalocean
    region: blr1
    primary: true                     # the provider every environment uses by default
    useEnvironment: true              # read the token from DIGITALOCEAN_TOKEN
    config:
      droplet_size: s-8vcpu-16gb
      image: ubuntu-24-04-x64

environmentTemplates:
  nonprod-defaults:                   # settings several environments can share
    clusterConfig:                    # must not be empty; this key does nothing (see below)
      - key: autoScale
        value: "true"
    coreServices:                     # required, but only recorded, not used;
      cilium:                         # the real Cilium version is built into the binary
        chart:
          repoURL: https://helm.cilium.io/
          name: cilium
          version: 1.15.7

environments:
  dev:                                # the name you pass to --env
    type: non-production
    provider: digitalocean
    template: nonprod-defaults
    clusterConfig:
      - { key: name,                    value: adhar-mgmt }
      - { key: nodeSize,                value: s-8vcpu-16gb }    # worker machine size
      - { key: nodeCount,               value: "2" }             # workers to start with
      - { key: controlPlaneMachineType, value: g-8vcpu-32gb }    # control-plane machine size
    autoscaling:
      enabled: true
      minWorkers: 2                   # never fewer than this
      maxWorkers: 4                   # never more than this (your spending limit)
```

**Check:** `adhar config validate` accepts it and prints the size it will build, with no warning:

```terminal
$ adhar config validate ./config.yaml
  ▸ Validating configuration: ./config.yaml
  ● Configuration is valid
    dev (digitalocean): control plane g-8vcpu-32gb, 2 × s-8vcpu-16gb workers
```

Without `controlPlaneMachineType`, the control plane would also use `droplet_size`. Validation would then warn that a 16 GiB control plane is too small for production.

## How the layers merge

The four parts are layers. Each answers a different question. When you pick an environment with `--env`, they combine from the outside in:

```diagram
config-layers
```

Only templates and environments overlap. So the real question is: when both set something, which wins?

| Field | How `--env dev` gets its value |
|---|---|
| `provider` | `env.provider` → else the provider with `primary: true` → else any provider in the list. Which one is not guaranteed, so always set one of the first two |
| `region` | `env.region` → else `providers.<name>.region` |
| `type` | `env.type`. Required: validation rejects an environment without one |
| `clusterConfig` | `[ …template entries… , …environment entries… ]`. Joined in that order, **both kept** |
| `coreServices` | The environment's block for each service; the template fills gaps. Recorded, not used |
| `addons` | `[ …template addons… , …environment addons… ]`. Shown by `--dry-run`, not installed by `adhar up` |
| `autoscaling` | The environment's **whole block**, else the template's. Fields are not mixed |
| `batchPool` | The environment's **whole block**, else the template's |

Check the result instead of guessing:

| Command | Shows |
|---|---|
| `adhar config view --file ./config.yaml` | The file as loaded, with defaults filled in and the built-in `kind` provider added. Templates are not merged in |
| `adhar config export --file ./config.yaml --resolve` | The same, plus `resolvedEnvironments`: each environment's merged `resolvedClusterConfig`, provider and region |
| `adhar up -f config.yaml --env dev --dry-run` | The chosen provider, region, type and `clusterConfig` list in order, then stops without creating anything |

### Set each `clusterConfig` key at one layer

`clusterConfig` is a *list* of `{key, value}` pairs, not a map. Merging adds the environment's entries after the template's. So if both set the same key, the list has it twice:

```yaml
environmentTemplates:
  nonprod-defaults:
    clusterConfig:
      - key: kubeVersion
        value: v1.36.0          # the shared default

environments:
  dev:
    type: non-production
    provider: digitalocean
    template: nonprod-defaults
    clusterConfig:
      - key: kubeVersion
        value: v1.37.0          # this environment wants a newer version
```

Two readers of that list then disagree:

```diagram
nst-clusterconfig-readers
```

The cluster runs the version you asked for, but the record inside the cluster says something else, and nothing reports an error. The recorded worker `size` is not affected.

> **Warning:** Set each `clusterConfig` key at exactly one layer. Put shared values in the template. Put anything an environment changes *only* in the environment, and remove it from the template.

Spelling matters too. The provisioner ignores case and separators, so `node_count`, `nodeCount` and `NodeCount` are the same key. But the recorded `kubernetesVersion` only matches the exact spellings `kubeVersion` and `version`. Use one spelling per file.

## globalSettings

One flat block. **Set every key yourself.** A missing key gets a default without any warning, and `adhar config validate` still passes:

| Key | Default if missing | Meaning |
|---|---|---|
| `adharContext` | `adhar-mgmt` | A name for the platform. Checked and recorded. It does not name the kube-context; that comes from the cluster name |
| `defaultHost` | `platform.adhar.io` | Your domain. Every URL is `<app>.<defaultHost>`, and the wildcard certificate covers `*.<defaultHost>` |
| `defaultHttpPort` | `80` | Use `80` behind a cloud load balancer |
| `defaultHttpsPort` | `8443` | Use `443` behind a cloud load balancer, so URLs have no port |
| `email` | `admin@adhar.io` | The Let's Encrypt (ACME) account address |
| `enableHAMode` | `false` | Two Argo CD application controllers with HA Redis (×3) and PDBs, a two-instance database for Gitea, two Crossplane copies |
| `dnsProvider` | — | Who runs public DNS, for external-dns and wildcard certificates. Empty means the environment's cloud. One of `none`, `digitalocean`, `aws`, `gcp`, `azure`, `civo`, `cloudflare` |
| `productionProvider` / `nonProductionProvider` | — | Stored, and readable with `adhar config get`. Not used to build anything: an environment's provider comes from `provider` or `primary` |

Things to know:

- A missing `email` puts someone else's address on your certificate account. A missing `defaultHttpsPort` puts `:8443` in every URL.
- Validation rejects an empty `email`, and ports outside 1–65535.
- `dnsProvider` is not checked. A typo quietly means no public DNS.
- `dnsProvider: none` turns public DNS off and leaves TLS self-signed. That suits an offline or internal cluster, not one people open in a browser.

## providers

| Key | Meaning |
|---|---|
| `type` | One of `aws`, `azure`, `gcp`, `digitalocean`, `civo`, `custom`, `kind` |
| `region` | Required, except with `clusterMode: provided` |
| `primary` | The provider for any environment that does not name one |
| `useEnvironment` | Read credentials from the provider's environment variables, not the file |
| `credentials_file` | Path to a credentials file you already have (a GCP service-account key, an Azure or DigitalOcean credentials file). AWS ignores this key and uses the AWS SDK's default chain, which already finds `~/.aws/credentials`. Civo ignores it too |
| `clusterMode` | `compute` (default: plain machines set up with kubeadm), `managed` (the cloud's own Kubernetes: EKS, AKS, GKE, DOKS or Civo k3s) or `provided` (a cluster you already have). Everything above the cluster is the same. The old `useManagedK8s` key is rejected |
| `config` | Settings for this provider only: machine sizes (`controlPlaneMachineType`, `workerMachineType`, or an older single size key such as DigitalOcean's `droplet_size`), network ranges, images, disks and firewalls. Its shape differs per provider |

> **Note:** Use one cloud provider per file, marked `primary: true`. The validator allows at most two providers and, with two, needs exactly one `primary`. The loader always adds a built-in `kind` provider, and it counts. So one cloud provider without `primary: true` fails with `with 2 providers, one must be marked as 'primary: true'`, and two cloud providers fail with `maximum of 2 providers allowed`.

## environmentTemplates

A template holds settings that several environments share. The rules:

- At least one template must exist.
- Each template needs a non-empty `clusterConfig` and a non-empty `coreServices`.
- Every environment must set `template`. Validation does **not** check that the template exists: a typo passes, and the environment silently gets no template. Look at `resolvedClusterConfig` in `adhar config export --resolve`.

> **Note:** `coreServices` is recorded, not used. The basic parts are built into the binary, so the chart details in this block are checked and shown by `--dry-run` but change nothing. They are there only because validation requires them. Change the basic parts through the platform stack instead.

## environments

`--env <name>` picks one of these. Each environment needs a `type` (`production` or `non-production`), a `template` and a non-empty `clusterConfig`.

`isolation` decides whether an environment gets its own cluster:

| `isolation` | Result |
|---|---|
| `namespace` (default) | The environment is a namespace on a shared cluster |
| `cluster` | The environment gets a cluster of its own |

> **Warning:** Always pass `--env <name>`. Without it, `adhar up -f config.yaml` acts on *every* environment in the file. You get one shared cluster for all namespace environments (sized from the production one), plus one cluster for each `isolation: cluster` environment. Each one costs money. `adhar down -f config.yaml` without `--env` tears down every environment in the file.

### clusterConfig keys

| Key (and other accepted names) | What it does |
|---|---|
| `name`, `clusterName` | Used as the Cilium Cluster Mesh name when `clusterMeshName` is not set. It does not name the cluster: that is `adhar` (or `--name`), with `-<env>` added only when one run builds several clusters |
| `nodeCount`, `numNodes`, `workerReplicas` | How many workers to start with. The autoscaler grows from here |
| `nodeSize`, `machineType`, `workerMachineType`, `instanceType`, `nodeInstanceType` | Worker machine size. Overrides the provider's size |
| `controlPlaneMachineType`, `controlPlaneInstanceType`, `masterMachineType` | Control-plane machine size. Overrides the provider's size |
| `controlPlaneReplicas` | How many control-plane machines. In the default `compute` mode only `1` is accepted; use `clusterMode: managed` for a cloud-run HA control plane |
| `kubeVersion`, `version` | The Kubernetes version for this environment |
| `podCIDR`, `podNetworkCIDR` | Move off the default `10.244.0.0/16`. Required if the cluster will join a Cilium Cluster Mesh |
| `clusterMeshId`, `clusterMeshName`, `clusterMeshApiServer`, `clusterMeshServiceType`, `clusterMeshNodePort` | Cilium Cluster Mesh settings |

Two sets of keys do not do what their names suggest:

- **`oidcAuth: "true"` is rejected on purpose**, and so are `oidcAuthentication` and `kubeOIDC`. At cluster creation it would point the Kubernetes API server at a Keycloak that does not exist yet, so the API server would not start. Install stops with an error that says so. Turn on OIDC later, once the platform is running.
- **`autoScale`, `minNodes` and `maxNodes` do nothing.** `adhar config create` writes them, but nothing reads them. Use the `autoscaling:` block.

### autoscaling

| Field | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Turn the node autoscaler on |
| `minWorkers` | `1` | The fewest workers you keep |
| `maxWorkers` | `5` | The most workers you pay for |
| `nodeGroup` | `workers` | The provider node group to scale |
| `scaleDownUtilizationThreshold` | `"50%"` | Cluster CPU **and** memory must both stay below this before a worker is removed |
| `scaleDownDelay` | `"10m"` | How long they must stay below it before a worker is drained |
| `scaleUpCooldown` | `"3m"` | The shortest gap between two added workers |

> **Warning:** `autoscaling` is all or nothing. If the environment has the block at all, the template's block is ignored completely. Fields the environment left out fall back to the defaults above, not to the template's values. Wherever you write the block, write all of it.

### batchPool

A group of machines only batch jobs use, so a big nightly run never squeezes the platform. See [Batch Jobs](/docs/core-concepts/batch#a-batch-node-pool).

| Field | Default | Meaning |
|---|---|---|
| `machineType` | the provider's worker size | The machine size for the pool |
| `minNodes` | — | The fewest machines, and the number it starts with. At least `1` |
| `maxNodes` | — | The most machines, at least `minNodes`. The pool grows only for waiting runs that may add machines (`scaleUp: true`, prod), and only while `autoscaling.enabled` is on |

`batchPool` is not allowed on `kind`, on `custom` or with `clusterMode: provided`.

### Kubernetes version order

The first one set wins: `adhar up --kube-version` (only if you pass it) → the environment's `kubeVersion`/`version` → the built-in default, `v1.37.0`.

The flag replaces only the first `kubeVersion`/`version` entry in the merged `clusterConfig` list. So if the template and the environment both set one, the environment's value still wins. One more reason to set each key at one layer.

Workers that join later get the version the cluster already runs.

## From a file to a cluster

```diagram
nst-config-workflow
```

1. **Write the file.** Start from [A minimal cloud config](#a-minimal-cloud-config), or let the CLI write a starting `./config.yaml` for your cloud (or the path in `--name`). It never overwrites a file unless you pass `--force`.

   ```bash
   adhar config create --provider digitalocean --region blr1
   ```

   The generated file is set up for a laptop, so change these values for a cloud:

   | Key | It writes | Set it to |
   |---|---|---|
   | `defaultHost` | `adhar.localtest.me` | A domain you have delegated to the cloud |
   | `defaultHttpsPort` | `8443` | `443` |
   | `email` | `you@example.com` | Your own address |
   | `useEnvironment` (on the provider) | — | `true` |

   Then set the environment's `clusterConfig` and `autoscaling`, as in the minimal config. You can remove the unused `autoScale`/`minNodes`/`maxNodes` keys, but the template still needs one `clusterConfig` entry. For fuller examples, see `examples/digitalocean-config.yaml` and `examples/aws-config.yaml` in the platform repository.

   **Check:** `config.yaml` exists and names your provider and region.

2. **Check it.** This runs the same rules the platform uses when it loads the file, then prints what each environment will build and any size warning.

   ```bash
   adhar config validate ./config.yaml
   ```

   **Check:** `● Configuration is valid`, with no `⚠` line under it. A failure prints `✖ invalid configuration:` and the problems. Some checks run only after others pass, so fix and run it again until it is clean.

3. **Read the merged result.** Look at what the file turns into, not just what you wrote.

   ```bash
   adhar config export --file ./config.yaml --resolve     # resolvedEnvironments: the merged lists
   adhar config view --file ./config.yaml -o json         # the loaded file with defaults, for jq
   ```

   **Check:** under `resolvedEnvironments.dev.resolvedClusterConfig`, no key appears twice, and `globalSettings` shows the host, port and email you set.

4. **Preview the environment.** This prints the provider, region, type and the merged `clusterConfig` list, then stops without creating anything.

   ```bash
   adhar up -f config.yaml --env dev --dry-run
   ```

   **Check:** the provider is the one you meant, and your quota covers the region.

5. **Build it.** The folder you run from does not matter: `adhar up` uses the stack built into the binary.

   ```bash
   adhar up -f config.yaml --env dev
   ```

   **Check:** the run ends with the `✓  Platform ready` panel. Then check DNS and TLS as in [Installation](/docs/getting-started/installation#5-verify-dns-and-tls).

6. **Check the cluster matches the file.** The CLI saves the provider details it used inside the cluster, and the autoscaler reads the same details.

   ```bash
   kubectl config current-context                                   # adhar (or adhar-<name> with --name)
   kubectl get nodes -o wide                                        # how many nodes, which versions
   kubectl -n adhar-system get configmap adhar-cluster-spec -o yaml # provider, region, size, version
   ```

   **Check:** `size` and `kubernetesVersion` in `adhar-cluster-spec` are the values you asked for.

## Keep secrets out of this file

`config.yaml` is meant to live in Git next to the code it builds. Treat it as public. Give credentials to the platform one of these ways instead:

| Need | Use |
|---|---|
| Cloud credentials while building | `useEnvironment: true` plus the provider's variables, listed in [Export credentials](/docs/getting-started/installation#1-export-credentials). For Cloudflare DNS, `CLOUDFLARE_API_TOKEN` |
| Credentials already on disk | `credentials_file`: a path, not a value. AWS and Civo do not read it (see [providers](#providers)) |
| No long-lived credential at all | Workload identity: `useManagedIdentity` / `useAzureCLI` (Azure), `useApplicationDefault` / `useComputeMetadata` (GCP). On AWS, rely on the SDK's default chain (an instance role or `AWS_PROFILE`); the `useInstanceRole` key is accepted but AWS does not read it |
| Secrets your apps need while running | External Secrets, reading from the platform's secret store. Git holds a pointer; the store holds the value |

The inline credential fields (`token`, `accessKeyId`, `secretAccessKey`, `clientSecret`, …) are for quick experiments only. They are removed before the provider settings are saved in the cluster as the `adhar-cluster-spec` ConfigMap. Most credential file paths, such as `credentials_file`, are removed too.

> **Warning:** Two things are not removed: Azure's `clientSecretFile` and `certificatePath`, and anything inside the nested `config:` block. Keep secrets out of `config:`.

## Changing what the platform ships

This file sets the cluster's shape, not what runs on it. To turn a package on or off, edit a copy of the stack and run `adhar upgrade`, as in [Quick Start, step 6](/docs/getting-started/quick-start#6-change-the-platform-the-gitops-way). [Customization](/docs/operations/customization) covers chart values and your own packages.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `adhar up -f` built a cluster you did not want | `--env` was left out, so every environment in the file was built | Always pass `--env <name>`. Remove the extras with `adhar down -f <file> --env <name>` |
| `⚠ environment dev: control plane … has 16 GiB` from `config validate` | No control-plane size is set, so it uses the provider's single size or default | Set `controlPlaneMachineType` to a size with 4+ vCPU and 32+ GiB |
| `adhar-cluster-spec` shows a different `kubernetesVersion` from the one running | The template and the environment both set `kubeVersion` | Set each key at exactly one layer |
| URLs have `:8443`, or certificates go to `admin@adhar.io` | A `globalSettings` key was left out and got its default | Set `defaultHttpsPort: 443`, `email` and the other keys yourself |
| `with 2 providers, one must be marked as 'primary: true'` with only one provider in the file | The built-in `kind` provider counts as the second | Add `primary: true` to your cloud provider |
| `maximum of 2 providers allowed` | Two cloud providers plus the built-in `kind` | Use one cloud provider per file. Use two files for two clouds |
| The autoscaler ignores `minWorkers` from the template | The environment has its own `autoscaling` block, which replaces the template's | Write the whole block wherever you write it |
| `autoScale: "true"` in `clusterConfig` does nothing | Nothing reads that key | Use the `autoscaling:` block |
| Install stops with an error about `oidcAuth` | Rejected on purpose: Kubernetes would wait for a Keycloak that does not exist yet | Remove it. Turn on OIDC once the platform runs |
| An environment ignores its template | The `template` name has a typo; validation does not catch it | Fix the name, then check `adhar config export --resolve` |
| Certificates never arrive; URLs show the self-signed certificate | `defaultHost` is not delegated to the cloud, or `dnsProvider: none` | Delegate the domain before you build. Check with `dig NS <zone> +short` |
| Changing `coreServices` versions does nothing | That block is recorded, not used | Change the basic parts through the platform stack or a newer CLI |

## Next steps

- **[Cloud Providers](/docs/providers/overview)**: credentials, quotas, DNS and complete configs for each cloud
- **[Your First Service](/docs/getting-started/first-service)**: deploy an application once the platform is up
- **[Customization](/docs/operations/customization)**: packages, chart values, and ways to extend the platform
- **[Production](/docs/operations/production)**: HA sizing, TLS, backups and upgrades
