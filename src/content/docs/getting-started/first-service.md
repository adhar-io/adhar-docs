---
title: "Your First Service"
section: "Getting Started"
order: 4
path: "/docs/getting-started/first-service"
---

# Your First Service

On this page you build a real Java service, `orders`, on the platform and follow it through a developer's whole day. You create it from the **Spring Boot template**, read what it gave you, run it on your machine, change it through a pull request, use Adhar Kit in the code, give it a database and a secret, watch it in Grafana, ship it to `prod`, and clean up.

**You never change a running app by hand.** You describe what you want in a file, and the platform makes it happen. To change what runs, you change what is committed.

```diagram
nst-journey-first-service
```

> **You are here: page 3 of 4.**
> **What you do:** create the Spring Boot service `orders`, see it go live in `dev`, develop it locally and through pull requests, add the database `orders-db`, promote it to `test` and `prod`, then remove it all.
> **What you need:** the local platform from [Quick Start](/docs/getting-started/quick-start), `kubectl` and `git`. To build on your own machine: JDK 25 and Maven 3.9, or the repository's dev container.
> **What comes next:** [Configuration](/docs/getting-started/configuration) builds the same platform in your cloud.

```diagram
nst-service-steps
```

## At a glance

| | |
|---|---|
| **Start with** | Console → **Create** → *Spring Boot Service (Adhar Kit)*, or `adhar application deploy orders --template springboot-web-service` |
| **What it creates** | A Git repository `adhar/orders` in Gitea, and an `Application` object in `adhar-system` |
| **What's inside** | A Spring Boot app on Adhar Kit, API tests, a dev container, and the deploy files in `deploy/` |
| **What builds it** | The `app-ci` pipeline, on every push to `main` and on pull requests labelled `preview` |
| **What deploys it** | Kargo moves each signed image forward; Argo CD keeps the cluster matching Git |
| **Where it lands** | `https://orders.dev.adhar.localtest.me:8443` first. `test` follows by itself. `prod` needs a `Release` |
| **Watch it with** | `adhar application status orders --detailed`, and the Grafana dashboard `orders · application` |

## Before you start

You need the running local platform from [Quick Start](/docs/getting-started/quick-start). On a cloud platform only the address changes (`orders.dev.<your-domain>`, no port). The local profile has everything the main path uses: the build pipeline, Harbor, Nexus (where Adhar Kit is published), Kargo, Argo Rollouts, cert-manager and CloudNativePG.

A few steps use packages that are on in the production profile and off on a laptop: previews, PR-Agent, Coder, OpenBao, Loki, Tempo, Alloy and scorecards. Each step says so, and shows how to turn the package on.

**Check:** the platform and the delivery packages are healthy.

```bash
adhar get status                  # Overall Status: ● Healthy
adhar stack status kargo          # Synced, Healthy
adhar stack status argo-rollout   # Synced, Healthy
```

## The words on this page

| Word | What it means |
|---|---|
| **Template** (or *golden path*) | A ready-made starting point for a new service: code, build settings and deploy files |
| **Adhar Kit** | The platform's Java libraries. They give a Spring Boot app logging, metrics, tracing, security, resilience and health checks that already fit the platform |
| **Application** | One small Kubernetes object (`platform.adhar.io/v1alpha1`) that says where your code is and which project it belongs to |
| **Project** | Owns a list of environments and the order a build moves through them. The default project, `adhar`, has `dev`, `test` and `prod`. Each is a namespace with the same name |
| **Image** | The saved, ready-to-run copy of your app. Harbor stores it |
| **Freight** | Kargo's name for one build of your app (one image) |
| **Promotion** | Moving a build to the next environment |
| **Release** | A file you write to send one build to one environment, usually `prod` |
| **Rollout** | An Argo Rollout: like a Kubernetes Deployment, but it moves traffic to a new version step by step |
| **Pull request (PR)** | A request to merge your branch into `main`, where others can review it first |

From the one `Application` object, the platform sets up everything needed to run your app in each environment:

```diagram
nst-app-environments
```

> **Note:** Argo CD also has a kind called `Application`. In commands, call the platform's one by its full name, `applications.platform.adhar.io`. The old name `CompositeApplication` is rejected.

## Step 1 — Create orders from the Spring Boot template

**Why:** the template gives you a working service, its tests, its build and its deploy files, all set up the platform's way.

**In the Console.** Open `https://console.adhar.localtest.me:8443`, choose **Create**, and pick **Spring Boot Service (Adhar Kit)**. Fill in the form: the name `orders`, and the repository `adhar/orders` on `adhar.localtest.me:8443`. Leave the rest as it is.

**From the CLI.** The same template, with the same defaults:

```bash
adhar application templates springboot-web-service           # show every setting it takes
adhar application deploy orders --template springboot-web-service
```

The Console and the CLI create the same objects, so use whichever you prefer. To change a setting from the CLI, add `--param key=value` (repeat it for more). The main settings:

| Setting | Default | What it does |
|---|---|---|
| `name` | (you choose) | The app's name: lowercase letters, digits and dashes, up to 40 characters |
| `replicas` | `1` | How many copies run (1–5). The `test` and `prod` overlays set their own count |
| `withAuth` | `true` | Every endpoint needs a sign-in token from the platform's Keycloak, except `/` and `/actuator/**` |
| `withDatabase` | `false` | Also create a PostgreSQL database and connect Spring to it |
| `withCache` | `false` | Also create a Valkey cache, used by Spring's `@Cacheable` (TTL from `cacheTtl`, default `10m`) |
| `withKafka` | `false` | Also create a Kafka cluster with a first topic (`kafkaTopic`, default `events`) |
| `inServiceBatch` | `false` | Batch jobs inside the service, on Adhar Kit's clustered Quartz scheduler. Turns the database on too |
| `lifecycle`, `tier`, `owner` | `experimental`, `standard`, none | Written to `catalog-info.yaml`; the catalogue and the scorecard read them |
| `sloTarget`, `latencyTargetMs` | `99.9`, `500` | The availability goal and the p95 latency goal the alerts and load test use |
| `enableAlerts`, `enablePdb`, `enableHpa` | `true`, `true`, `false` | Ship alert rules, a PodDisruptionBudget (keeps one copy up during node maintenance), an autoscaler |
| `chaosTesting` | `true` | The platform breaks things in `test` on purpose and scores whether the service kept answering. Never in `prod` |

The port is always `8080`. This page keeps every default, so `orders` starts with no database. You add one in [Give your app a backing service](#give-your-app-a-backing-service).

**What you should see** from the CLI: three progress lines.

```text
▸ Rendering template springboot-web-service into adhar/orders
▣ Committed <n> files to <repository URL>
Application orders registered in project adhar: its environments and promotion chain come from the project
```

**Behind the scenes:**

1. **Scaffold.** The template is filled in and committed to a **new repository, `adhar/orders`**, as one commit on `main` named `scaffold orders from springboot-web-service`.
2. **Declare.** An `Application` named `orders` is created in `adhar-system`. It points at that repository.
3. **Set up.** Crossplane (the part of the platform that turns small request objects into real resources) creates the Kargo Warehouse, the three Argo CD Applications shown above, and a Grafana dashboard.

This is the `Application`. Once the repository exists, this object is all the platform needs:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Application
metadata:
  name: orders
  namespace: adhar-system                   # applications live next to the project
  labels:
    adhar.io/managed-by: adhar-cli
    adhar.io/project: adhar
    adhar.io/application: orders
    adhar.io/scaffolded: "true"
    adhar.io/dashboard-type: backend-jvm    # the Grafana dashboard for a JVM service
spec:
  parameters:
    project: adhar                          # the project: environments dev → test → prod
    displayName: orders
    source:
      repoURL: <platform Gitea URL>/adhar/orders.git   # the new repository
      path: deploy                                      # the deploy files
      targetRevision: main                              # the branch to follow
```

Other flags with `--template`: `--project <name>` puts the app in another project (default `adhar`; the project must exist), and `--wait` waits until the app is healthy (`--timeout` defaults to `10m`). Leave `--path` off: a path with no `envs/` folder is refused. `--namespace`, `--dest-namespace`, `--dest-server` and `--version` do nothing with a template, and the CLI warns you if you pass them.

> **Note:** The repository must be new or empty. The CLI never overwrites a repository that has files. Delete it, or pick another name.

**Check:** the `Application` exists, and so do its three Argo CD Applications.

```bash
kubectl get applications.platform.adhar.io orders -n adhar-system
kubectl get applications.argoproj.io -n adhar-system | grep orders    # adhar-orders-dev, -test, -prod
```

## Step 2 — Tour the generated repository

**Why:** you will work in this repository every day, so it helps to know what each file is for and who reads it.

### Get a copy

Git talks to the local Gitea over HTTPS, so it must trust the platform's certificate first. These commands save the platform CA to a file and tell Git to use it for Gitea:

```bash
kubectl -n default get secret adhar-cert -o jsonpath='{.data.ca\.crt}' | base64 -d > adhar-ca.crt
git config --global http.https://gitea.adhar.localtest.me:8443/.sslCAInfo "$PWD/adhar-ca.crt"
```

Clone the repository. Sign in as `gitea_admin` with the password from `adhar get secrets -p gitea`:

```bash
git clone https://gitea.adhar.localtest.me:8443/adhar/orders.git
cd orders
```

### What is in it

```text
orders/
├── pom.xml                     # the build: Adhar Kit parent + starter
├── settings.xml                # Maven downloads everything through the platform's Nexus
├── project.toml                # build settings for the image: JDK 25, use settings.xml
├── src/main/java/io/adhar/service/
│   ├── Application.java        # starts Spring Boot
│   └── HelloController.java    # GET / answers {"service": "orders", "status": "ok"}
├── src/main/resources/application.properties
├── src/test/                   # API tests (Karate) that run against the real app
├── api/openapi.yaml            # the HTTP contract; the Console shows it under Design → API & Spec
├── catalog-info.yaml           # the catalog entry: owner, lifecycle, tier, SLO, dashboard link
├── compose.yaml                # local copies of backing services, for running on your machine
├── .devcontainer/              # a ready-made development container (VS Code, IntelliJ, Coder)
├── perf/                       # the load test the platform runs against latencyTargetMs
├── docs/                       # the service's own docs, shown in Gitea and the catalog
└── deploy/                     # what runs: Argo CD and Kargo read this
    ├── base/                   # shared by every environment
    └── envs/{dev,test,prod}/   # what is different in each environment
```

### The Adhar Kit dependencies

The `pom.xml` gets Adhar Kit from the platform's Nexus. Each piece gives you something you would otherwise wire by hand:

| In `pom.xml` | What it gives you |
|---|---|
| Parent `com.adhar.kit:adhar-kit-parent` `0.1.0` | Spring Boot and plugin versions, the JDK 25 rule, and a test-coverage rule: `mvn verify` fails below 80% |
| `com.adhar.kit:adhar-kit-starter` | Web, health checks, tracing, metrics, structured logging, security and resilience, all switched on |
| `io.micrometer:micrometer-registry-prometheus` | Serves `/actuator/prometheus`, the metrics Prometheus reads |
| `karate-junit5`, `spring-boot-testcontainers` (test only) | API tests against the running app, with real backing services in containers |

> **Warning:** Leave the `<exclusions>` and `<dependencyManagement>` blocks in `pom.xml` alone. They hold back or pin a few libraries so the image scan finds no high or critical vulnerabilities. Removing them can stop your build at the scan.

[Adhar Kit Overview](/adhar-kit) and [Quickstart](/adhar-kit/quickstart) explain the kit itself.

### application.properties

This is the app's configuration. The important lines, as created for `orders`:

```properties
# Your app's name in logs, metrics and traces
spring.application.name=orders
# The Rollout sets PORT; 8080 otherwise
server.port=${PORT:8080}

# Health checks for Kubernetes: /actuator/health/liveness and /readiness
management.endpoints.web.exposure.include=health,info,metrics,prometheus
management.endpoint.health.probes.enabled=true

# Errors such as 404 and 405 answer with their real status, not 500
spring.mvc.problemdetails.enabled=true

# Sign-in (withAuth=true): tokens are checked against Keycloak's realm adhar
adhar.security.jwt.jwk-set-uri=${ADHAR_JWT_JWK_SET_URI:http://keycloak.adhar-system.svc.cluster.local:8080/realms/adhar/protocol/openid-connect/certs}
# Paths open without a token
adhar.security.authorization.permit-all=/,/actuator/**

# Latency buckets, so dashboards can draw p50 and p95
management.metrics.distribution.percentiles-histogram.http.server.requests=true
```

The Kit pages show settings as `application.yaml`. The same keys work here, written as `a.b.c=value`.

> **Warning:** In a `.properties` file a `#` starts a comment only at the beginning of a line. Text after a value, such as `ddl-auto=update # comment`, becomes part of the value and breaks the setting. Put comments on their own line.

### The tests

| Command | What runs |
|---|---|
| `mvn -s settings.xml test` | Unit tests only. Fast |
| `mvn -s settings.xml verify` | Also `ApiIT`: it starts the real app on a random port and runs every Karate file in `src/test/resources/karate/` against it. Needs Docker for Testcontainers |

With `withAuth` on, `ApiIT` plays the part of Keycloak: it signs its own tokens and serves the matching public key, so the tests go through the app's real token check. `app-ci` runs `verify` on every build.

### deploy/

| File | What it is |
|---|---|
| `base/rollout.yaml` | The Argo Rollout: the signed image, health probes, resources, and the steps for a new version (25% → wait 30 s → 50% → wait 30 s → 100%) |
| `base/service.yaml`, `base/httproute.yaml` | The in-cluster address, and the route from the Gateway to it |
| `base/rbac.yaml` | A ServiceAccount and the read access Adhar Kit's Kubernetes module needs. Without it the pod never becomes Ready |
| `base/podmonitor.yaml` | Tells Prometheus to read `/actuator/prometheus` every 30 seconds |
| `base/pdb.yaml`, `base/alerts.yaml`, `base/resilience.yaml` | The PodDisruptionBudget, the alert rules, and the chaos tests for `test` |
| `base/database.yaml`, `base/cache.yaml`, `base/kafka.yaml` | Backing services. Empty here, because `orders` was made without them |
| `envs/<env>/kustomization.yaml` | The namespace, the replica count (1 in `dev`, 2 in `test` and `prod`), `ADHAR_ENVIRONMENT`, the hostname, and the `images:` block Kargo fills in |

The Rollout also sets the OpenTelemetry variables (`OTEL_SERVICE_NAME=orders`, `OTEL_EXPORTER_OTLP_ENDPOINT` pointing at Alloy) that Adhar Kit uses to send traces.

> **Note:** The memory limit is `2Gi` and the request `512Mi` on purpose. The JVM's memory calculator sizes itself from the limit, and a much lower limit stops the app from starting.

### Who reads what

| File | Read by | For |
|---|---|---|
| `pom.xml`, `project.toml`, `settings.xml` | `app-ci` (Cloud Native Buildpacks) | Building the image |
| `src/test/**` | `app-ci` | The test step |
| `deploy/envs/<env>/` | Kargo, then Argo CD | What runs in each environment |
| `catalog-info.yaml`, `api/openapi.yaml` | The Console's catalogue | The service page, its links, its API, its scorecard |

**Check:** the `dev` overlay builds, and names the right namespace and image.

```bash
kubectl kustomize deploy/envs/dev | grep -E 'namespace: dev|image:'
```

## Step 3 — The first build and deploy to dev

**Why:** the scaffold commit counts as a push to `main`, and every push to `main` builds and deploys. You only watch.

`app-ci` is a Tekton pipeline (a list of build steps):

```diagram
gd-ci-pipeline
```

1. **Build.** Buildpacks run Maven with `settings.xml` and JDK 25, make the image, and push it to Harbor as `library/orders:<commit sha>` and `:latest`.
2. **Check, all at once.** Tests (`verify`, so the API tests too), a secret scan (gitleaks), a dependency and manifest scan, an image scan (Trivy), and an SBOM (Syft). An **SBOM** is the list of every library inside the image.
3. **Sign.** Only when every check passes, Cosign signs the image and attaches the SBOM, then checks the signature with the same key the cluster uses.

**Unsigned images are blocked.** The Kyverno policy `verify-supply-chain-images` rejects a Pod in a workload namespace that uses a Harbor `library/*` image without a valid signature. Two limits: it does not check `adhar-system`, and if Kyverno itself is down, Pods are let through.

Follow along:

```bash
tkn -n adhar-system pipelinerun logs -f --last       # the build, if you have the Tekton CLI
adhar application status orders --detailed           # sync, health, version, each environment
```

You can also watch the build in the Tekton dashboard (`https://tekton.adhar.localtest.me:8443`) and see the image arrive in Harbor under `library/orders`.

**Behind the scenes:** Kargo records the signed image as *Freight*. The `dev` Stage takes every new Freight: Kargo writes `deploy/envs/dev`, with the exact image digest, into the branch `stage/dev`. Argo CD syncs that branch into the `dev` namespace, and the Rollout starts the new version. A JVM starts slower than a Go binary, so the startup probe allows up to 100 checks, 3 seconds apart, before Kubernetes restarts it.

**Check:** each layer, top to bottom, then open the app.

```bash
kubectl -n adhar get freights.kargo.akuity.io                  # one Freight per build
kubectl get rollout,pods,svc,httproute -n dev                  # the running app
curl -sk https://orders.dev.adhar.localtest.me:8443/           # the landing page
curl -sk https://orders.dev.adhar.localtest.me:8443/actuator/health
```

**What you should see:** `/` answers with a small JSON reply holding `"service": "orders"` and `"status": "ok"`. `/actuator/health` reports `"status": "UP"`. Both are open without a token. Any other path answers `401` until you send one (see [Security](#security-who-may-call-what)).

## Step 4 — Develop on your machine

**Why:** you want to run the app and its tests right away, before anything reaches Git.

You can do this in four ways. All four build against the same Adhar Kit from the platform's Nexus.

### On your laptop

You need JDK 25 and Maven 3.9. `settings.xml` sends Maven to `nexus.adhar-system.svc.cluster.local`, a name only the cluster knows. So forward Nexus to your machine and point that name at it:

```bash
kubectl -n adhar-system port-forward svc/nexus 8081:8081      # leave this running
echo "127.0.0.1 nexus.adhar-system.svc.cluster.local" | sudo tee -a /etc/hosts
```

Then run the app and its tests. Always pass `-s settings.xml`:

```bash
mvn -s settings.xml spring-boot:run     # the app on http://localhost:8080
curl -s localhost:8080/                 # {"service": "orders", "status": "ok"}, in some key order
mvn -s settings.xml verify              # unit tests, API tests and the coverage rule
```

`compose.yaml` starts local copies of the backing services the app uses, with `docker compose up -d`. For `orders` it is empty for now. The app's settings fall back to those local copies when the cluster's variables are missing.

### In the dev container

`.devcontainer/` describes a ready-made environment: JDK 25, Maven, `kubectl`, `adhar`, `kustomize`, and the same scanners `app-ci` uses. VS Code (*Dev Containers: Reopen in Container*) and IntelliJ IDEA (open `devcontainer.json`) both build it. Before you push, run the pipeline's checks on your own files:

```bash
bash .devcontainer/app-ci.sh            # tests, secrets, dependencies, manifests, e2e
bash .devcontainer/app-ci.sh secrets    # just one check
```

Each check runs the same command `app-ci` runs, with the same scanner versions and the same threshold (`HIGH,CRITICAL`). The image scan and the signature still happen on the platform after you push.

### In a Coder workspace

**Coder** gives each developer a workspace that runs inside the platform and opens in the browser or your IDE. A workspace opened on this repository builds the same dev container, and Nexus works there with no extra setup. It has no Docker engine, so run `mvn test` there and let `app-ci` run the API tests. The `coder` package is on in the production profile and off locally (`adhar stack enable coder`, then `adhar upgrade`).

### `adhar dev`

`adhar dev` runs your working folder on the cluster and restarts it on every save. There is no image build and no commit in the loop, so you see a change in seconds, next to the platform's real services.

From the repository folder:

```bash
adhar dev orders --port 8080
```

**What it does:**

1. It creates your own namespace, `dev-orders`, labelled as a development space so the platform's policies and quotas apply.
2. It starts a pod there from a Java 25 Maven image (`maven:3.9-eclipse-temurin-25-alpine`), the Java version Adhar Kit needs.
3. It copies your folder into the pod. Because the project has a `settings.xml`, every Maven command uses it, so Maven downloads the Kit from the platform's Nexus.
4. It runs `mvn -q -s settings.xml spring-boot:run`, and forwards `http://localhost:8080` to the app.
5. On every save it copies the folder again and restarts the app. A change to `pom.xml` or `settings.xml` downloads dependencies again first.

Press **Ctrl-C** to stop. The namespace is removed unless you pass `--keep`.

**Things to know:**

- The app runs as the namespace's default identity, not as `orders`. So `adhar dev` turns off Spring's Kubernetes discovery (`SPRING_MAIN_CLOUD_PLATFORM=none`), as the template's own API tests do. Everything else in the Kit works as normal.
- `dev-orders` is a separate namespace, so it has no `orders-db-app` Secret. Once `orders` has a database (Step 7), the app looks for one at `localhost:5432`. Run `docker compose up -d` and develop on your laptop instead, or use your Coder workspace.
- The first start downloads every dependency into the pod, so it is the slowest one. Later saves only restart the app.

**Check:** `curl -s localhost:8080/` answers with `"service":"orders"`. Change the message in `HelloController.java`, save, and the next `curl` shows the new text.

**Check:** `mvn -s settings.xml verify` ends with `BUILD SUCCESS`.

## Step 5 — The daily workflow

**Why:** this is how every change reaches users: a branch, a pull request, a review, a merge. No one edits the cluster.

```diagram
nst-dev-loop
```

### 1. Make a branch and change the code

```bash
git switch -c add-message
```

Open `src/main/java/io/adhar/service/HelloController.java` and add a `message` to the reply:

```java
@GetMapping("/")
public Map<String, String> index() {
    return Map.of("service", "orders", "status", "ok", "message", "my first change");
}
```

The API test checks this reply exactly, so change it too, in `src/test/resources/karate/service.feature`:

```text
    And match response == { service: 'orders', status: 'ok', message: 'my first change' }
```

> **Tip:** Change the code and its test in the same commit. If you forget the test, `app-ci` stops at the test step and nothing deploys. That is the point.

### 2. Check, commit and push the branch

```bash
mvn -s settings.xml verify
git commit -am "Add a message to the landing page"
git push -u origin add-message
```

A push to a branch builds nothing. Only `main` and pull requests labelled `preview` are built.

### 3. Open a pull request

In Gitea, open `https://gitea.adhar.localtest.me:8443/adhar/orders` and choose **New Pull Request** from `add-message` into `main`.

### 4. Get a preview environment (optional)

A **preview environment** is a running copy of the app built from one pull request, at its own URL. Reviewers can try the change before it merges. It needs two packages that are off locally:

```bash
adhar stack enable adhar-preview-environments adhar-preview-environments-kyverno
adhar upgrade
```

The template does not ship a preview folder. Add one to `main` once (a PR that adds it does not get a preview itself):

```yaml
# preview/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - ../deploy/base                    # the same app as every environment
  - namespace.yaml                    # owned by the preview, so closing the PR deletes it
patches:
  - target: {kind: Rollout, name: orders}
    patch: |-
      - op: replace
        path: /spec/replicas
        value: 1                      # one copy is enough for a review
      - op: add
        path: /spec/template/spec/containers/0/env/-
        value: {name: ADHAR_ENVIRONMENT, value: "preview"}
      # Run without Kubernetes discovery, as the API tests do. The read access in
      # deploy/base/rbac.yaml names the dev namespace, not the preview's.
      - op: add
        path: /spec/template/spec/containers/0/env/-
        value: {name: SPRING_MAIN_CLOUD_PLATFORM, value: "none"}
```

```yaml
# preview/namespace.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: orders-preview                # renamed to preview-orders-<PR number>
  labels:
    adhar.io/plane: preview           # the preview quota policy looks for these
    adhar.io/preview: "true"
```

Then add the label **`preview`** to your pull request. `app-ci` builds the PR's latest commit as `library/orders:<commit sha>`. The platform looks for labelled PRs every 60 seconds, and Argo CD then deploys it to the namespace `preview-orders-<number>` at `https://orders-pr-<number>.adhar.localtest.me:8443`. Every push to the PR updates it. Closing or merging the PR, or removing the label, deletes it.

The preview builds from `deploy/base`, so once `orders` has a database (Step 7) each preview also gets its own small database, in its own namespace. It fits inside the preview's quota (2 CPU and 4 GiB requested, 2 volumes).

> **Warning:** Previews have no login. Give them made-up data only.

[Preview Environments per Pull Request](/docs/guides/preview-environments) explains the quota, the cleanup and the limits.

### 5. Get an AI review (optional)

**PR-Agent** reviews pull requests for you. When the `pr-agent` package is on, it describes, reviews and suggests improvements on each pull request in Gitea. It also answers comments that start with `/review`, `/describe`, `/improve` or `/ask`. It is a read-only bot: it comments, it never pushes. It is on in the production profile and off locally, and it needs the AI gateway (`agentgateway`) for its model calls.

### 6. Merge

Merge the pull request in Gitea. The merge is a push to `main`, so the loop from Step 3 runs again: `app-ci` builds and signs a new image, Kargo records a new Freight and moves it to `dev`, and Argo CD syncs it. The Rollout moves traffic to the new version in steps, so the app keeps answering while it changes.

```diagram
gd-sync-states
```

Three Argo CD states are worth knowing:

- **`OutOfSync`**: Git and the cluster differ. Normal right after a commit or a promotion.
- **`Progressing`**: applied, and waiting for pods or images.
- **`Healthy` + `Synced`**: done. The URL serves the new version.

**Check:** one more Freight, and `dev` serves your change.

```bash
kubectl -n adhar get freights.kargo.akuity.io
curl -sk https://orders.dev.adhar.localtest.me:8443/     # now includes "message": "my first change"
```

> **Warning:** Do not fix a running app with `kubectl edit`. Argo CD puts managed objects back the way Git says. Commit to the repository instead.

## Step 6 — Use Adhar Kit in your code

**Why:** the starter is already on, so each feature below takes a few lines and shows up in the platform's tools with no extra setup.

Each example is short. The linked Kit page has the full settings.

### Structured logging

Every log line is structured and carries the app name, the environment and the trace ID. Add your own fields for the length of one call:

```java
import com.adhar.adharkit.logging.util.AdharLogger;
import org.springframework.stereotype.Service;
import java.util.Map;

@Service
public class OrderService {
    private final AdharLogger log;

    public OrderService(AdharLogger log) { this.log = log; }

    public void ship(String orderId) {
        // orderId is on every line logged inside the lambda, then removed again
        log.withContext(Map.of("orderId", orderId), () ->
                log.info(OrderService.class, "Shipping order {}", orderId));
    }
}
```

More: [Logging](/adhar-kit/modules/logging) (masking, audit and business events).

### Metrics

HTTP request metrics are automatic. Count your own events with a small, fixed set of tags (never an ID):

```java
import com.adhar.kit.metrics.MetricsFacade;

MetricsFacade.getInstance().increment("orders.created", "region", region);
```

More: [Metrics](/adhar-kit/modules/metrics) (timers, business metrics, SLOs).

### Tracing

Every request gets a trace. Add a span of your own around important work, with tags you can search by:

```java
import com.adhar.kit.tracing.annotation.NewSpan;
import com.adhar.kit.tracing.annotation.SpanTag;

@NewSpan("order.place")
public Order place(@SpanTag("order.sku") String sku) {
    return repository.save(new Order(sku));
}
```

More: [Tracing](/adhar-kit/modules/tracing) (sampling, async work, baggage).

### Security: who may call what

With `withAuth` on, every path except `/` and `/actuator/**` needs a Keycloak token. Require a role on a method:

```java
import com.adhar.kit.security.annotation.RequiresRole;

@RequiresRole("ADMIN")
public void cancelAll() { /* … */ }
```

Call a protected path with a token from the CLI. Locally, sign in once with `--insecure`:

```bash
adhar auth login <user> --insecure
curl -sk -H "Authorization: Bearer $(adhar auth token)" https://orders.dev.adhar.localtest.me:8443/orders
```

More: [Security](/adhar-kit/modules/security) (permissions, token relay to other services).

### Resilience

Wrap a call to another service, so a slow or failing service does not take yours down:

```java
import com.adhar.kit.resilience.annotation.CircuitBreaker;
import com.adhar.kit.resilience.annotation.Retry;

@Retry(name = "inventory")
@CircuitBreaker(name = "inventory", fallbackMethod = "unknownStock")
public StockLevel check(String sku) {
    return http.getStock(sku);
}

private StockLevel unknownStock(Throwable cause) {   // exactly one Throwable parameter
    return StockLevel.unknown();
}
```

```properties
# 3 tries in total
adhar.resilience.retry.inventory.max-attempts=3
# Open the circuit when half the calls fail
adhar.resilience.circuit-breaker.inventory.failure-rate-threshold=50
```

More: [Resilience](/adhar-kit/modules/resilience) (time limits, bulkheads, chaos).

### Health checks

The probes in `rollout.yaml` already use `/actuator/health/liveness` and `/readiness`. Add a check of your own:

```java
import com.adhar.kit.health.indicator.AdharHealthIndicator;
import com.adhar.kit.health.model.Health;
import org.springframework.stereotype.Component;

@Component
public class InventoryHealth implements AdharHealthIndicator {
    private final InventoryClient client;

    public InventoryHealth(InventoryClient client) { this.client = client; }

    @Override
    public Health check() {
        return client.ping()
                ? Health.up().build()
                : Health.down().withDetail("inventory", "unavailable").build();
    }

    @Override
    public String getName() { return "inventory"; }
}
```

More: [Health](/adhar-kit/modules/health) explains how to make a check count for readiness.

> **Note:** Do not add your own `GET /healthz`. A library inside the Kit already registers one, and two handlers for the same path stop the app at startup with `Ambiguous mapping`.

**Check:** `mvn -s settings.xml verify` still passes. Then ship the change through Step 5.

## Give your app a backing service

**Step 7.** Most apps need a database, a cache or file storage. You ask for one with a small file, and the platform creates it.

**For a new service, let the template do it.** Tick *PostgreSQL database* in the Console, or pass `--param withDatabase=true`. The template then adds every piece below for you, plus a `/db` endpoint that checks the connection.

**For `orders`, which already exists,** add the same pieces yourself.

### Ask for a database

**Why:** your app gets a real PostgreSQL database without a ticket, and every environment gets its own.

Write this into `deploy/base/database.yaml`. The file is already listed in `deploy/base/kustomization.yaml`; it is empty because `orders` was made without a database:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Database                         # "I want a database"
metadata:
  name: orders-db                      # no namespace: each overlay sets dev, test or prod
  labels:
    app: orders
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local                # aws or gcp on a cloud
        feature: database
        engine: postgresql
  parameters:
    engine: postgresql
    engineVersion: "16"                # the PostgreSQL major version
    storageSize: 1Gi                   # disk size
```

**Behind the scenes:** Crossplane reads the `provider` label and picks how to build it. Locally, you get a CloudNativePG cluster `orders-db` in the same namespace as the app, with scheduled backups. Its connection details go in the Secret `orders-db-app`. On a cloud, the same file becomes a managed cloud database, and the Secret is called `orders-db-db` instead. [Control Plane](/docs/core-concepts/control-plane) lists every kind of service you can ask for and where each puts its connection details.

### Connect orders to it

**Why:** Spring reads its database address from `SPRING_DATASOURCE_*` variables, so the code never holds a hostname or a password.

1. In `deploy/base/rollout.yaml`, add these to the container's `env:` list. They read the Secret the database made. (On a cloud the Secret is `orders-db-db`, so use that name there.)

   ```yaml
               - name: SPRING_DATASOURCE_URL
                 valueFrom:
                   secretKeyRef: {name: orders-db-app, key: jdbc-uri}   # a ready-made JDBC address
               - name: SPRING_DATASOURCE_USERNAME
                 valueFrom:
                   secretKeyRef: {name: orders-db-app, key: username}
               - name: SPRING_DATASOURCE_PASSWORD
                 valueFrom:
                   secretKeyRef: {name: orders-db-app, key: password}
   ```

2. In `pom.xml`, add the Kit's database module and the PostgreSQL driver to `<dependencies>`, and a test database:

   ```xml
   <dependency>
     <groupId>com.adhar.kit</groupId>
     <artifactId>adhar-kit-persistence</artifactId>
   </dependency>
   <dependency>
     <groupId>org.postgresql</groupId>
     <artifactId>postgresql</artifactId>
     <scope>runtime</scope>
   </dependency>
   <dependency>
     <groupId>org.testcontainers</groupId>
     <artifactId>testcontainers-postgresql</artifactId>
     <scope>test</scope>
   </dependency>
   ```

3. In `application.properties`, add the database settings. The fallbacks after `:` are for your laptop:

   ```properties
   spring.datasource.url=${SPRING_DATASOURCE_URL:jdbc:postgresql://localhost:5432/app}
   spring.datasource.username=${SPRING_DATASOURCE_USERNAME:app}
   spring.datasource.password=${SPRING_DATASOURCE_PASSWORD:app}
   # Create and update tables from your entities
   spring.jpa.hibernate.ddl-auto=update
   ```

4. In `src/test/java/io/adhar/service/TestcontainersConfiguration.java`, start a PostgreSQL for the API tests. `@ServiceConnection` points Spring at it:

   ```java
   import org.testcontainers.postgresql.PostgreSQLContainer;

   @Bean
   @ServiceConnection
   PostgreSQLContainer postgres() {
       return new PostgreSQLContainer("postgres:17-alpine");
   }
   ```

### Use it from Spring

Add an entity, a repository and an endpoint. Put them in `src/main/java/io/adhar/service/orders/`:

```java
package io.adhar.service.orders;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "orders")
public class Order {
    @Id @GeneratedValue
    private Long id;
    private String item;

    protected Order() { }                       // for JPA
    public Order(String item) { this.item = item; }
    public Long getId() { return id; }
    public String getItem() { return item; }
}
```

```java
package io.adhar.service.orders;

import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.web.bind.annotation.*;

interface OrderRepository extends JpaRepository<Order, Long> { }

// The Kit does not switch on your repositories for you, so say where they are.
@Configuration
@EnableJpaRepositories("io.adhar.service.orders")
class OrdersJpaConfig { }

@RestController
@RequestMapping("/orders")
class OrderController {
    private final OrderRepository orders;

    OrderController(OrderRepository orders) { this.orders = orders; }

    @PostMapping
    Order create(@RequestBody Map<String, String> body) { return orders.save(new Order(body.get("item"))); }

    @GetMapping
    List<Order> all() { return orders.findAll(); }
}
```

Add an API test, `src/test/resources/karate/orders.feature`. The test token is sent for you:

```text
Feature: Orders

  Background:
    * url baseUrl

  Scenario: create an order, then find it in the list
    Given path 'orders'
    And request { item: 'book' }
    When method post
    Then status 200
    And match response.item == 'book'
    Given path 'orders'
    When method get
    Then status 200
    And match response[*].item contains 'book'
```

To run it on your laptop too, add the `postgres` service to `compose.yaml` (`postgres:17`, database, user and password `app`, port `5432`), then run `docker compose up -d`.

Run `mvn -s settings.xml verify`, then ship it through Step 5. The database reaches `test` and `prod` with the next promotion into each, because each overlay builds from `deploy/base`.

**Check:** follow the request down to what it made, then use it.

```bash
kubectl get databases.platform.adhar.io orders-db -n dev     # the request: READY True
kubectl get clusters.postgresql.cnpg.io orders-db -n dev     # what it created locally
kubectl get secret orders-db-app -n dev                      # the connection details
curl -sk -H "Authorization: Bearer $(adhar auth token)" \
  -H 'Content-Type: application/json' -d '{"item":"book"}' \
  https://orders.dev.adhar.localtest.me:8443/orders           # the saved order, with its id
```

Until the Secret exists, the pod waits in `CreateContainerConfigError`. That is the intended order: the app never starts without its database.

[Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service) goes deeper, and [Persistence](/adhar-kit/modules/persistence) covers the Kit's base entities, soft delete and outbox.

### Shortcut commands

The CLI can write the same requests for you. Use them for a quick test; a file in Git is what lasts:

```bash
adhar database create --name orders-db --engine postgresql --version 16 --size 1Gi --namespace dev
adhar cache create sessions --engine valkey --replicas 2 --namespace dev
adhar bucket create uploads --size 100Gi --namespace dev
```

On `adhar database`, `-n` means `--name`, not namespace, and `--version` is required. `adhar cache` and `adhar bucket` default to `adhar-system`. So write `--namespace` in full on all three.

### `adhar application bind`

`bind` connects a service to an app that runs as a **Deployment** named after the app, such as one deployed with `--repo`:

```bash
adhar application bind my-app orders-db -n dev
```

```diagram
ds-bind-flow
```

It adds the connection Secret (`<service>-app` by default) as `envFrom` on the Deployment's first container. A cache's Secret is `<name>-cache` and a bucket's is `<name>-bucket`, so name those with `--secret`. It changes the live Deployment only, so Git does not record it. Template services such as `orders` run as Argo Rollouts and list their Secrets in Git instead, as above.

**Check:** `kubectl get deploy my-app -n dev -o jsonpath='{.spec.template.spec.containers[0].envFrom}'` names the Secret.

## Step 8 — Configuration and secrets

**Why:** each environment needs its own settings, and passwords must never be in Git.

### Settings per environment

Anything that differs in one environment goes in that environment's overlay. Spring reads environment variables as settings (`LOGGING_LEVEL_IO_ADHAR_SERVICE` is `logging.level.io.adhar.service`). The example below turns on debug logs in `dev` only. Add the operation to the Rollout patch in `deploy/envs/dev/kustomization.yaml`:

```yaml
patches:
  - target: {kind: Rollout, name: "orders"}
    patch: |-
      # … the operations already here stay as they are …
      - op: add
        path: /spec/template/spec/containers/0/env/-
        value: {name: LOGGING_LEVEL_IO_ADHAR_SERVICE, value: "DEBUG"}
```

The same place holds the replica count (`/spec/replicas`), resource limits and hostnames. Two rules:

1. **Never edit the `images:` block.** Kargo rewrites it on every promotion.
2. **Changes reach an environment with its next promotion.** Argo CD syncs `stage/<env>`, which Kargo builds from `main` when it promotes. A change to `deploy/envs/prod` reaches `prod` only with the next Release.

**Check:** `kubectl kustomize deploy/envs/dev | grep -A1 LOGGING_LEVEL` shows the variable.

### Secrets

Secrets live in **OpenBao**, the platform's secret store. Git holds only a pointer, an `ExternalSecret`: External Secrets reads the value from OpenBao and makes a normal Kubernetes Secret. OpenBao is on in the production profile; locally, turn it on first (`adhar stack enable openbao`, then `adhar upgrade`).

1. **Store the value.** This is the one step with no YAML, on purpose: the value must not reach Git. Sign in to OpenBao as a developer, then run:

   ```bash
   bao kv put secret/tenants/dev/orders/config api-key=<api-key>
   ```

2. **Let the namespace log in to OpenBao, once.** Add this to `deploy/envs/dev/` and list it under `resources:` in that overlay. Nothing in it is secret:

   ```yaml
   # deploy/envs/dev/secrets.yaml
   apiVersion: v1
   kind: ServiceAccount
   metadata:
     name: adhar-secrets               # exactly this name: OpenBao trusts only it
   ---
   apiVersion: external-secrets.io/v1
   kind: SecretStore                   # for this namespace only
   metadata:
     name: openbao
   spec:
     provider:
       vault:
         server: "http://openbao.adhar-system.svc.cluster.local:8200"
         path: "secret"
         version: "v2"
         auth:
           kubernetes:
             mountPath: "kubernetes"
             role: "tenant"            # can read only secret/tenants/<this namespace>/
             serviceAccountRef:
               name: "adhar-secrets"
   ---
   apiVersion: external-secrets.io/v1
   kind: ExternalSecret
   metadata:
     name: orders-config
   spec:
     secretStoreRef:
       kind: SecretStore
       name: openbao
     refreshInterval: 15m              # read OpenBao again every 15 minutes
     target:
       name: orders-config             # the Kubernetes Secret it makes
       creationPolicy: Owner
     dataFrom:
       - extract:
           key: tenants/dev/orders/config   # each field becomes a key: api-key
   ```

3. **Give it to the app.** Add to the Rollout patch in the same overlay:

   ```yaml
         - op: add
           path: /spec/template/spec/containers/0/env/-
           value:
             name: PAYMENT_API_KEY
             valueFrom: {secretKeyRef: {name: orders-config, key: api-key}}
   ```

   Read it in Spring like any setting: `@Value("${PAYMENT_API_KEY}") String apiKey`.

Commit and push. Every `app-ci` run also scans for committed secrets with gitleaks, and a committed password stops the build.

**Check:** the Secret exists. These commands do not print the value.

```bash
kubectl -n dev get externalsecret orders-config     # STATUS SecretSynced
kubectl -n dev get secret orders-config -o jsonpath='{.data}' | jq 'keys'
```

[Manage Secrets End to End](/docs/guides/manage-secrets) covers who may write values, rotation and refresh.

## Step 9 — See it running

**Why:** once real traffic arrives, you need to see what the app does: its logs, its numbers and the path of each request.

Locally, Prometheus and Grafana are on. Logs in Loki and traces in Tempo need three more packages, which are on in the production profile:

```bash
adhar stack enable alloy loki tempo
adhar upgrade
```

### Logs

```bash
kubectl -n dev logs -l app=orders --tail 50          # straight from the pods
```

With Loki on, open Grafana (`https://grafana.adhar.localtest.me:8443`) → **Explore** → Loki and query `{namespace="dev", app="orders"}`. Each line carries the Kit's fields, such as the app name, the environment and the trace ID.

### Metrics and the dashboard

Prometheus reads `/actuator/prometheus` through the `PodMonitor`. The platform also made a Grafana dashboard for `orders`, of the type `backend-jvm`: requests, errors and latency, the JVM, its dependencies, resources, logs, traces and deploys, with an environment picker. Find it in the **Applications** folder as `orders · application`, or open `https://grafana.adhar.localtest.me:8443/d/app-orders`. The Console's catalogue links to it too.

**Check:** Prometheus has the app's request metrics.

```bash
kubectl -n adhar-system port-forward svc/prometheus-kube-prometheus-prometheus 9090:9090 &
adhar metrics list --query 'http_server_requests_seconds_count{application="orders"}' --prometheus-url http://localhost:9090
```

### Traces

Adhar Kit sends a trace for every request to Alloy, which stores it in Tempo. In Grafana, a trace links to its log lines and back.

```bash
kubectl -n adhar-system port-forward svc/tempo 3200:3200 &
adhar traces search --tags 'service.name=orders' --tempo-url http://localhost:3200
```

### Scorecards

The Console grades every service from 0 to 100 (A to F) on how ready it is for production: Argo CD health, probes, resource requests and limits, no `:latest` tag, policy results, its route and its backups. The template starts you with most of these, and your answers to the *Operations* questions (owner, tier, runbook, on-call) fill in the rest. The `adhar-scorecards` package is on in the production profile and off locally. It scores every 30 minutes. To score now:

```bash
kubectl -n adhar-system create job --from=cronjob/adhar-scorecard-scorer scorecard-now
kubectl -n adhar-system get configmap adhar-scorecards -o jsonpath='{.data.summary\.json}' | jq .
```

[Observability](/docs/operations/observability) covers alerts, dashboards of your own and retention.

## Step 10 — Promote to test and prod, and roll back

**Promotion** follows the project's order, **`dev` → `test` → `prod`**, and always moves the same signed image. You never rebuild for `test` or `prod`.

```diagram
ha-promotion-chain
```

### test follows by itself

**Why:** `test` should always run the latest build that worked in `dev`. Once a build runs Healthy in `dev`, Kargo checks it and moves the same Freight to `test`. Until then, `test` and `prod` run nothing.

**Check:**

```bash
kubectl -n adhar get stages.kargo.akuity.io       # dev, test, prod and their Freight
curl -sk https://orders.test.adhar.localtest.me:8443/
```

### prod needs a Release

**Why:** `prod` never updates by itself. A person decides, and the `reason` field records why.

Find the build to release. Copy the Freight name: the 40-character hash in the `NAME` column, not its alias.

```bash
kubectl -n adhar get freights.kargo.akuity.io
```

Write a **Release** file:

```yaml
# release-orders-prod-1.yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Release
metadata:
  name: orders-prod-1                # a new Release for every promotion; old ones cannot change
  namespace: adhar-system            # next to the Project and the Application
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: kargo
  parameters:
    project: adhar                   # the Kargo project the Stages live in
    application: orders
    environment: prod                # where it goes: dev, test or prod
    freight: <freight-name>          # which build: the 40-character name
    reason: "first production release of orders"
```

Apply it with `kubectl apply -f release-orders-prod-1.yaml`, or commit it to a repository that Argo CD syncs, so every release is recorded in Git.

**Behind the scenes:** the Release starts a one-time Job, `release-orders-prod-1`, in the Kargo namespace `adhar`. The Job asks Kargo to promote that Freight into the `prod` Stage. Kargo writes `stage/prod`, and Argo CD syncs it into the `prod` namespace, with 2 copies.

**Check:**

```bash
kubectl -n adhar get promotions.kargo.akuity.io -l adhar.io/release=orders-prod-1   # Succeeded
curl -sk https://orders.prod.adhar.localtest.me:8443/
```

### Roll back

**Why:** to undo a bad release, you send the build `prod` ran before. Nothing is rebuilt and nothing is edited by hand.

Find the earlier Freight with `kubectl -n adhar get freights.kargo.akuity.io`, then write a **new** Release that names it:

```yaml
# release-orders-prod-2.yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Release
metadata:
  name: orders-prod-2                # a new name: Releases cannot be changed
  namespace: adhar-system
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: kargo
  parameters:
    project: adhar
    application: orders
    environment: prod
    freight: <previous-freight-name> # the build prod ran before
    reason: "roll back orders to the previous release"
```

**Check:** as above, with `adhar.io/release=orders-prod-2`. The `prod` Rollout runs the earlier image.

> **Warning:** Do not roll back with `kubectl set image` or `kubectl edit`. Argo CD puts back whatever Git says, and the record of what happened is lost.

You can watch every promotion in the Kargo UI at `https://kargo.adhar.localtest.me:8443`. [Promote Across Environments](/docs/guides/promote-across-environments) covers settings per environment and the emergency rollback in Git.

## Clean up

**Step 11. Why:** so you can start again with the same names, and free memory on your laptop.

Close any open pull request labelled `preview`, so its preview goes too. Then delete the app:

```bash
adhar application delete orders            # asks first; --force skips the question
```

**Behind the scenes:** this deletes the `Application`. Crossplane and Argo CD then remove everything it created, in every environment, including the `orders-db` databases that came from `deploy/`. It does not delete the repository `adhar/orders`: delete that in Gitea (the repository's *Settings* page) before you reuse the name. If you used the shortcut commands, delete those objects too.

**Check:** nothing is left.

```bash
kubectl get applications.argoproj.io -n adhar-system | grep orders    # returns nothing
kubectl get databases.platform.adhar.io -A | grep orders              # returns nothing
```

To remove the whole platform, run `adhar down`, as in [Quick Start](/docs/getting-started/quick-start#clean-up).

## Other ways in

### Kubernetes files you already have

If your Kubernetes files are already in Git, write an `Application` that points at them. One Argo CD Application then syncs that folder:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Application
metadata:
  name: my-app
  namespace: dev                       # where the Application object lives
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local                # the local platform
        feature: application           # one Argo CD Application for one folder
  parameters:
    project: adhar                     # must allow the namespace below
    source:
      repoURL: https://github.com/org/repo
      path: manifests                  # the folder with your Kubernetes files
      targetRevision: main
    destination:
      namespace: dev                   # where the app runs
```

Apply it with `kubectl apply -f my-app.yaml`. The project must allow the destination namespace: the default `adhar` project allows only `adhar`, `dev`, `test` and `prod`. The shortcut `adhar application deploy my-app --repo <url> --path manifests/ --dest-namespace <ns> --project <project> --wait` writes the same object, and checks the project first.

### Adopting an existing repo

Add a file called **`.adhar/app.yaml`** to any repository in the `adhar` organisation in the platform's Gitea. The `adhar-services` ApplicationSet scans that organisation and picks it up. The repository then gets an Argo CD Application named `<repo>-bootstrap`, synced from its `.adhar` folder, with prune and self-heal on.

### What `adhar push` does today

You do not need `adhar push` for `orders`: its repository already builds on every push to `main`. `adhar push` (and `adhar routes new`) runs a smaller Tekton pipeline called `new-service`:

```bash
adhar push api --git-url https://github.com/paketo-buildpacks/samples --subpath java/maven --wait
```

That pipeline creates a Deployment and a Service named `api` in `adhar-system`, running `harbor-core.adhar-system.svc.cluster.local/library/api:latest`. It does **not** build the image. The image appears only after `app-ci` has built and pushed it, so until then the pod cannot start. `--wait` waits for the `new-service` run only, not for a healthy pod.

**Check:** `kubectl get deploy,pods -n adhar-system -l app=api`.

## Troubleshooting

Work down the chain: build → Freight → Argo CD → running app → route. Fix the first layer that is wrong.

| Symptom | Cause | Fix |
|---|---|---|
| `repository adhar/orders already exists and is not empty` | An earlier run already created the repository | Delete it in Gitea, or pick another name |
| `project "…" does not exist in adhar-system` | `--project` names a project that is not there | `kubectl get projects.platform.adhar.io -n adhar-system`, then use one that exists |
| `Detected JDK version 21… is not in the allowed range [25,)` | Your JDK is older than the Kit needs | Use JDK 25, or the dev container |
| `Blocked mirror for repositories` | Maven ran without `-s settings.xml` | Always pass `-s settings.xml` |
| `adhar-kit-parent:pom:0.1.0` cannot be found, or Nexus cannot be reached | Your machine cannot reach Nexus | Run the Nexus port-forward and the `/etc/hosts` line from Step 4 |
| `app-ci` fails at the test step after a code change | The API test still expects the old reply | Change `src/test/resources/karate/*.feature` with the code |
| `mvn verify` fails on coverage | Tests cover less than 80% of the code | Add tests for the new code |
| `app-ci` fails at the scan | A library has a high or critical vulnerability | Update that dependency; keep the template's pins in `pom.xml` |
| No Freight appears | The build failed or is still running, or Kargo is not healthy | `tkn -n adhar-system pipelinerun list`; `adhar stack status kargo` |
| `test` or `prod` runs nothing | Nothing has been promoted there yet | Normal: `test` waits for `dev` to pass a build; `prod` waits for a Release |
| Release does not reach `prod` | The Freight name is an alias, or `test` has not passed that Freight | `kubectl -n adhar logs job/release-orders-prod-1`; use the 40-character name of a Freight `test` has passed |
| Pod restarts while starting | The probe ran out before the JVM was up, or memory is too low | `kubectl describe pod -n dev`; keep the template's startup probe and the `2Gi` memory limit |
| `fixed memory regions require … greater than … available` | The memory limit is below what the JVM needs | Put the limit back to `2Gi` |
| `Ambiguous mapping` at startup | You added a `GET /healthz` handler | Use `/actuator/health/*` instead |
| Pod never becomes Ready, `403` in the logs | The ServiceAccount has no read access in this namespace | Keep `deploy/base/rbac.yaml` and the overlay's RoleBinding patch |
| `CreateContainerConfigError` | A Secret the Rollout reads (`orders-db-app`, `orders-config`) does not exist yet | Wait for the database or ExternalSecret; check it is in that namespace |
| `401` from `/orders` | `withAuth` is on and the request has no token | Send `Authorization: Bearer $(adhar auth token)` |
| Pod rejected when created | The image is unsigned, so Kyverno blocks it | Build through the pipeline so the image gets signed |
| `Healthy` but the URL shows nothing | No `HTTPRoute`, or the address does not match | `kubectl get httproute -A -o 'custom-columns=NAME:.metadata.name,HOST:.spec.hostnames[*]'` |
| No preview after labelling the PR | `preview/kustomization.yaml` is not on `main`, or the packages are off | Merge the folder first; `kubectl -n adhar-system get applicationset preview-environments` |
| `git clone` fails with `SSL certificate problem` | Git does not trust the local certificate | Set `http.<url>.sslCAInfo` to the platform CA, as in Step 2 |

[Troubleshooting](/docs/reference/troubleshooting) has more.

## What's next

You built `orders` from the Spring Boot template, developed it locally and through pull requests, used Adhar Kit, gave it a database and a secret, watched it in Grafana, and shipped it to production. **Next: [Configuration](/docs/getting-started/configuration)** explains `config.yaml`, the file that builds this same platform in your cloud.

- [Adhar Kit Quickstart](/adhar-kit/quickstart): every Kit module, and how to add it to a service.
- [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service): a service and its database, in depth.
- [Preview Environments per Pull Request](/docs/guides/preview-environments): previews, their quota and their cleanup.
- [Promote Across Environments](/docs/guides/promote-across-environments): settings per environment and rollback.
