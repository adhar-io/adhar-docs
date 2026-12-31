---
title: "Observability"
section: "Operations"
order: 4
path: "/docs/operations/observability"
---

# Observability

Observability means you can see what your services are doing: their numbers (metrics), their messages (logs), the path of each request (traces) and what they cost. Adhar collects all four in one way, stores them in one place and shows them in Grafana. This page shows what you get for free, the two things your service must add, and how to investigate, alert and size storage.

## At a glance

| | |
|---|---|
| **Collection** | Grafana Alloy (takes OTLP, scrapes metrics, reads logs); Hubble for network flows |
| **Storage** | Prometheus (10d, inside the pod), Mimir (long-term), Loki, Tempo, Pyroscope (opt-in) |
| **Where you look** | Grafana: metrics, logs, traces, profiles and cost, linked to each other |
| **Alert delivery** | Alertmanager sends to the Console's Notification Center. Grafana OnCall ships for schedules and paging, but Alertmanager does not send to it by default |
| **Tenancy** | One tenant per organisation in Mimir, Loki and Tempo, and one Grafana organisation each. Platform staff see everything |
| **Fleet (T3)** | Hub-and-spoke: workload clusters send data through Alloy and keep no stores of their own |
| **For your apps** | Free: pod logs, network flows, Kubernetes state. You add: a `ServiceMonitor` or an OTLP exporter |
| **Cost** | OpenCost for who-spends-what; `adhar-cost-governance` records `adhar:namespace_cost_usd:*` from resource requests |

## How it works

```diagram
gd-observability-signals
```

Three choices shape the design:

- **OpenTelemetry (OTLP) is the one way in.** OpenTelemetry is the open standard for sending metrics, logs and traces. Apps never talk to a storage system. They send OTLP to Alloy, or serve `/metrics` for Alloy or Prometheus to read. So the platform can move the data without touching any app.
- **The Grafana LGTM stack stores and shows it.** LGTM is Loki (logs), Grafana (the UI), Tempo (traces) and Mimir (long-term metrics). Pyroscope adds profiles. Loki and Mimir write to object storage, so how long they keep data is a setting, not a disk limit. Tempo, as shipped, keeps traces on local storage for a short time (see [Retention](#retention-and-object-storage-sizing)).
- **Fleets are hub-and-spoke.** Workload clusters (spokes) run no stores. Alloy is their only observability part. Everything flows to the management cluster (the hub), tagged with a cluster name. One query covers the whole fleet.

> **Note:** The local profile turns on only `kube-prometheus` and `metrics-server`. That gives you Prometheus, Grafana and Alertmanager. Alloy, Loki, Tempo and Mimir are production-profile packages. You can turn them on locally (set their stack entries to `enabled: "true"`, or `adhar stack enable`) if your machine has room. See [Customization](/docs/operations/customization).

### Where Alloy sends data

The addresses in the diagram are not built in. Alloy reads them from the `observability-hub` ConfigMap in `adhar-system`. On the management cluster they point at in-cluster services:

| Key | Default on the management cluster |
|---|---|
| `HUB_MIMIR_URL` | `http://mimir-gateway.adhar-system.svc.cluster.local:8080/api/v1/push` |
| `HUB_LOKI_URL` | `http://loki.adhar-system.svc.cluster.local:3100/loki/api/v1/push` |
| `HUB_TEMPO_URL` | `http://tempo-tenant-router.adhar-system.svc.cluster.local:4318` |
| `HUB_CLUSTER_NAME` | `management` |

> **Warning:** Inside the cluster, metrics must go through `mimir-gateway`, never straight to the distributor. The gateway hands every push to `mimir-tenant-router`, which files each series under its organisation (see [Tenancy](#tenancy-who-sees-which-data)). The distributor answers `401 no org id` to a push with no `X-Scope-OrgID` header, and Alloy sends none. Grafana reads through the gateway, so it looks healthy even when every push is being refused.

### Shipping from a workload cluster

```diagram
nop-fleet-telemetry
```

A spoke needs the same four keys, set to the hub's public Gateway addresses and the spoke's own name. For a data plane it manages, the Adhar controller writes this ConfigMap for you. For any other spoke, apply it yourself:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: observability-hub
  namespace: adhar-system
data:
  HUB_MIMIR_URL: https://mimir.platform.example.com/api/v1/push    # the hub's Mimir route
  HUB_LOKI_URL: https://loki.platform.example.com/loki/api/v1/push
  HUB_TEMPO_URL: https://tempo.platform.example.com
  HUB_CLUSTER_NAME: wl-blr1                                         # this spoke's name, added to every sample
```

```bash
# on the SPOKE; ArgoCD ignores fields written by the "adhar" field manager, so it keeps these values
kubectl apply --server-side --field-manager=adhar -f observability-hub.yaml
```

The hub's routes sit behind a Keycloak oauth2-proxy in bearer mode, so a spoke must send an access token. It gets one with `client_credentials` from the `mimir`, `loki` or `tempo` Keycloak client. The proxies admit only tokens whose groups include `platform-admin`, `platform-engineer` or `platform-telemetry-writer`; the Keycloak setup puts those three clients' service accounts in `platform-telemetry-writer`.

## Tenancy: who sees which data

The platform is shared by several **organisations** (see [Tenants](/docs/core-concepts/architecture#tenants-organisations-teams-and-projects)). Each one must see only its own telemetry. So every metric, log line and trace is filed under the organisation that owns the namespace it came from. The platform's own organisation is `adhar`, which also owns `adhar-system` and every namespace with no organisation label.

```diagram
nop-observability-tenancy
```

The organisation always comes from the **namespace label**, never from the data. The label is `adhar.io/org` (set by the Console) or `adhar.io/organisation` (set by the control plane); if a namespace has both, `adhar.io/org` wins. Only the platform writes namespace labels, so a workload cannot claim to be another organisation by setting a label, an OTLP attribute or an `X-Scope-OrgID` header. Those are removed or overwritten before the data is stored.

| Signal | How it is split |
|---|---|
| **Metrics** | Alloy stamps each series with `adhar_organisation`. `mimir-tenant-router` removes the label and pushes each organisation's series to its own Mimir tenant |
| **OTLP** | Alloy's collector deletes any organisation the sender claimed, and any `loki.*` hint, then sets the organisation from the sending pod's namespace. OTLP it cannot tie to a pod is filed under `adhar` |
| **Logs** | Alloy picks the Loki tenant per stream. Loki refuses any request that names no tenant (`401 no org id`) |
| **Traces** | `tempo-tenant-router` sends each organisation's spans to its own Tempo tenant. Spans of a brand-new organisation are dropped for about the first minute, never filed under `adhar` |
| **Rules and alerts** | A `PrometheusRule` in a team namespace only ever sees that namespace: Prometheus pins every selector, and the alert's `namespace` label, to the rule's own namespace. A rule labelled `adhar.io/rules-target: mimir` is loaded into its organisation's Mimir tenant and can query only that tenant |

Who reads what:

| Reader | Sees |
|---|---|
| Platform staff (`platform-admin`, `platform-engineer`, `platform-developer`, `platform-viewer`, `super-admin`) | Grafana's main organisation, whose data sources read every tenant at once. The in-cluster Prometheus is for staff only |
| Members of `org-<org>` (Viewer) and `org-<org>-admin` (Editor) | Only their organisation's Grafana organisation, whose `mimir`, `loki` and `tempo` data sources read only their tenant. Dashboards are provisioned into the main organisation only, so a member starts with Explore. Kubernetes state and container metrics live only in the staff-only Prometheus, so members do not see them |
| Anyone else | Grafana refuses the sign-in |
| Pods outside `adhar-system` | No direct connection to Prometheus, Alertmanager, Mimir, Loki or Tempo. Cilium network policies admit only `adhar-system`, the API server's service proxy and node probes |

Inside an organisation, teams are not separated in Grafana. The Console keeps the team boundary: it reads metrics and logs as the caller's organisation and limits each person's queries to their team's namespaces. Traces in the Console are for staff only, because a trace query cannot be held to a team's namespaces.

A new organisation needs no setup. Its data is routed by the namespace label at once. Its Grafana organisation and rule loader appear within about 30 seconds, and Grafana restarts once to load the new organisation mapping.

> **Note:** Data stored before the split stays in the old shared tenants (`anonymous` in Mimir, `fake` in Loki, `single-tenant` in Tempo), readable by staff only. Loki's and Tempo's copies age out with their normal retention. Mimir's stays until an operator deletes it.

## What ships enabled

The two profiles differ on purpose: the local set keeps a laptop usable.

| Package | Local | Prod | What it gives you |
|---|---|---|---|
| `observability/metrics-server` | on | on | `kubectl top`, input for autoscaling |
| `observability/kube-prometheus` | on | on | Prometheus, Grafana, Alertmanager, and about 30 generated dashboards grouped in folders (the chart's own defaults are off) |
| `observability/alloy` | off | on | OTLP receiver, log shipping, sending to the hub |
| `loki` (`observability/loki-stack`) | off | on | Log storage |
| `observability/tempo` | off | on | Trace storage and span metrics |
| `observability/mimir` | off | on | Long-term metrics |
| `observability/hubble` | off | on | Network flow view |
| `observability/opencost`, `adhar-cost-governance` | off | on | Cost per team and budget alerts |
| `observability/oncall` | off | on | Paging and schedules |
| `application/adhar-scorecards` | off | on | Production-readiness grades (see [Scorecards](#production-readiness-scorecards)) |
| `observability/beyla` | off | off | eBPF auto-instrumentation, opt-in |
| `observability/pyroscope` | off | off | Continuous profiling, opt-in |

## What you get with no setup

- **Pod logs.** Alloy reads every container's output. Before saving to Loki, it labels each stream with `namespace`, `pod`, `container`, `node` and `app`. That is what lets you filter by namespace and see Grafana's log-volume panel.
- **Kubernetes and node metrics**, plus every platform part. Each package ships its own `ServiceMonitor` or `PodMonitor`, and the dashboards cover every area of the platform.
- **Network flows** from Hubble (production profile): every connection and every allow/deny decision.
- **Cost** per namespace, from OpenCost (production profile).
- **Automatic pickup.** Prometheus runs with `serviceMonitorSelector`, `podMonitorSelector` and `ruleSelector` all empty, and `*NilUsesHelmValues: false`. So it finds monitors and rules in any namespace, with no extra label. Grafana's dashboard sidecar uses `searchNamespace: ALL` for the same reason.

## Instrument your service

Your service has two jobs. Each is one object or one environment variable.

### Metrics: ship a ServiceMonitor

A `ServiceMonitor` tells Prometheus "read metrics from this Service". Serve `/metrics` on your Service's port, then commit this next to your Deployment. Argo CD applies it. Services made from the web-service golden-path templates do not need one: they push metrics to Alloy over OTLP, as the next section shows.

```yaml
apiVersion: monitoring.coreos.com/v1
kind: ServiceMonitor
metadata:
  name: checkout
  namespace: checkout
  annotations:
    argocd.argoproj.io/sync-wave: "10"   # apply late: the CRDs may not exist on first boot
  labels:
    app.kubernetes.io/name: checkout
spec:
  jobLabel: app.kubernetes.io/name       # makes the Prometheus `job` label = checkout
  namespaceSelector:
    matchNames: [checkout]               # look in this namespace
  selector:
    matchLabels:
      app.kubernetes.io/name: checkout   # must match your Service's labels exactly
  endpoints:
    - port: http                         # the Service port name
      path: /metrics
      interval: 60s                      # read once a minute
```

### Traces, app metrics and logs: send OTLP to Alloy

Point your OpenTelemetry SDK at Alloy. Alloy splits the three signals out to Tempo, Mimir and Loki. This needs the production-profile packages (Alloy, Tempo, Mimir and Loki are off locally). Add this to your container:

```yaml
env:
  - name: OTEL_EXPORTER_OTLP_ENDPOINT
    value: http://alloy.adhar-system.svc.cluster.local:4318   # Alloy's OTLP HTTP port
  - name: OTEL_SERVICE_NAME
    value: checkout                                           # the name you search by
```

> **Note:** The stock Alloy chart opens only its own port `12345`. Adhar adds `4317` and `4318` to the container and the Service through `alloy.extraPorts`. If you run a stock Alloy chart elsewhere and OTLP does nothing, check the Service ports first.

To skip code changes entirely, turn on `observability/beyla`. It is eBPF auto-instrumentation that creates basic spans, and it is off by default because it runs an agent on every node.

### Check a service end to end

Check from the reading side, with a query that must return data. A config that looks right proves nothing.

1. **The monitor exists and matches your Service.**

   ```bash
   kubectl -n checkout get servicemonitor checkout
   kubectl -n checkout get svc -l app.kubernetes.io/name=checkout   # the selector must match
   ```

2. **Prometheus is reading it.** Port-forward, then ask for the `up` series.

   ```bash
   kubectl -n adhar-system port-forward svc/prometheus-kube-prometheus-prometheus 9090:9090 &
   adhar metrics list --query 'up{job="checkout"}' --prometheus-url http://localhost:9090
   ```

   **Check:** one series per pod, with value `1`. No series means the selector missed. `0` means the target is down.

3. **Traces reach Tempo.** Send one real request, then search for it.

   ```bash
   kubectl -n adhar-system port-forward svc/tempo 3200:3200 &
   adhar traces search --tags 'service.name=checkout' --tempo-url http://localhost:3200 --tenant acme
   ```

   `--tenant` names the organisation that owns the `checkout` namespace (here `acme`). It defaults to `$ADHAR_TRACES_TENANT`, then `adhar`. Staff can search several at once: `--tenant 'adhar|acme'`.

   **Check:** at least one trace for `checkout`. None usually means `OTEL_EXPORTER_OTLP_ENDPOINT` points somewhere other than Alloy on 4318.

4. **Logs carry Kubernetes labels.** In Grafana Explore, query Loki with `{namespace="checkout"}`.

   **Check:** lines appear, and you can filter them by `pod` and `container`.

5. **The links between signals work.** Open a trace from step 3 and follow its link into Loki. The jump filters on `service.name` / `k8s.pod.name` and the trace ID, within ±5 minutes.

   **Check:** matching log lines appear. If nothing shows while both stores have data, check that spans carry `service.name` (set `OTEL_SERVICE_NAME`) and that your log lines include the trace ID.

## Use it

Every UI sits behind Keycloak single sign-on, on the platform host:

```text
https://grafana.<host>      dashboards, Explore, alerting
https://prometheus.<host>   raw PromQL (behind oauth2-proxy)
https://hubble.<host>       live network flows
https://opencost.<host>     cost UI
https://oncall.<host>       schedules and escalation
```

### Investigate in Grafana

In **Explore**, the data sources link to each other. So one investigation follows one path:

```diagram
do-investigation
```

1. Start on a metric spike in `Prometheus` or `Mimir`. Exemplars (sample points tied to a request) carry a `trace_id` and show a **View trace** button into Tempo.
2. From the Tempo trace, `tracesToLogsV2` jumps to the Loki lines for that `service.name` / `k8s.pod.name` within ±5 minutes, filtered by trace ID. From a Loki line, the `TraceID` field links back.
3. Use Tempo's service map and node graph. They work out of the box, because Tempo's metrics generator is on and writes span metrics and service graphs into Mimir.

### Investigate from the CLI

```bash
adhar get status                 # platform conditions + per-package health
adhar metrics list               # every ServiceMonitor the cluster knows
adhar metrics alert              # firing and pending alerts from /api/v1/alerts
adhar metrics dashboard          # dashboards installed in the cluster
adhar traces search --tags 'service.name=checkout http.status_code=500' --tempo-url http://localhost:3200 --tenant acme
adhar logs --namespace checkout --search "timeout" --lines 200
adhar cost                       # spend per namespace, against declared budgets
adhar cost breakdown             # split into CPU and memory
cilium status
hubble observe --since 5m --namespace checkout
```

> **Note:** Two CLI details:
>
> - `adhar metrics` and `adhar traces` default to service addresses that do not exist on an Adhar cluster (a `monitoring` namespace and old service names). Port-forward first, then pass `--prometheus-url` or `--tempo-url`. `adhar cost` needs no flag: it reaches Prometheus through the API server's service proxy, using your own permissions.
> - Filter traces with `--tags 'service.name=<name>'`. The `search` subcommand does not accept the `--service` and `--operation` flags shown in its help examples; it fails with `unknown flag: --service`.

## Add a dashboard

Dashboards are ConfigMaps. Grafana runs with `allowUiUpdates: false`, so anything you save in the UI is lost when the pod restarts. Export the JSON and commit it as a ConfigMap:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: adhar-dashboard-checkout
  namespace: adhar-system
  labels:
    grafana_dashboard: "1"          # Grafana's sidecar loads ConfigMaps with this label
  annotations:
    grafana_folder: "Applications"  # a Grafana folder: Applications, Kubernetes, Data, Delivery, ...
data:
  checkout.json: |
    { "title": "Checkout", "panels": [ ... ] }
```

Point each panel at a fixed data source UID: `prometheus`, `mimir`, `loki`, `tempo`, `pyroscope` or `alertmanager`. A dashboard that uses a generated UID shows "datasource not found".

## Add an alert

An alert is a `PrometheusRule`. Prometheus picks it up from any namespace, and it only sees series from the namespace it lives in. Commit it next to your app.

```diagram
nop-alert-routing
```

```yaml
apiVersion: monitoring.coreos.com/v1
kind: PrometheusRule
metadata:
  name: checkout-slo
  namespace: checkout
  annotations: {argocd.argoproj.io/sync-wave: "10"}
spec:
  groups:
    - name: checkout.slo
      rules:
        - alert: CheckoutErrorBudgetBurn
          expr: |                                   # share of requests that failed with 5xx
            sum(rate(http_requests_total{job="checkout",code=~"5.."}[5m]))
            / sum(rate(http_requests_total{job="checkout"}[5m])) > 0.02
          for: 10m                                  # must stay true for 10 minutes
          labels: {severity: critical}              # critical | warning | info
          annotations:
            summary: checkout is serving >2% 5xx
            runbook_url: https://wiki.example.com/runbooks/checkout-error-budget   # your own runbook
```

Delivery is already set up:

| Behaviour | Shipped setting |
|---|---|
| Grouping | By `namespace` and `alertname` (`group_wait: 30s`, `group_interval: 5m`, `repeat_interval: 12h`) |
| Delivery | The Console's Notification Center, over a webhook that needs a token |
| Heartbeat | `Watchdog` goes to `null` |
| Muting | `critical` mutes `warning` and `info`; `warning` mutes `info`, for the same namespace and alert name |

Grafana OnCall is installed in production for schedules and escalation, but no Alertmanager route sends to it. To page through OnCall, add an OnCall integration and an Alertmanager receiver for it.

## Retention and object-storage sizing

Loki and Mimir write to the platform's S3-compatible object store (RustFS). So growth costs storage, not uptime. The shipped defaults:

| Store | Keeps data for | Where it lives |
|---|---|---|
| Prometheus | `10d` | Inside the pod (`emptyDir`, no PVC by default). A moved pod starts empty; Mimir is the lasting copy |
| Mimir | Object-store lifecycle | Buckets `mimir-blocks`, `mimir-ruler`, `mimir-alertmanager` |
| Loki | `retention_period: 720h` (30d) | Bucket `loki`, plus a 50Gi index/cache PVC on the `adhar-block` StorageClass |
| Tempo | `block_retention: 24h` | `local` backend inside the pod, no PVC: traces are lost when the pod restarts. Point `storage.trace` at the object store to keep more |
| Alertmanager | `120h` | Inside the pod (no PVC by default). Notification state, not telemetry |

> **Warning:** Keep Loki's PVC and its intake limits in step, and raise them together. Loki accepts `ingestion_rate_mb: 32` with 30 days of retention, and its index cache lives on the PVC. A PVC that is too small does not slow Loki down; it stops it. The cache write hits `ENOSPC`, the store fails to start (`err="short write"`), and `loki-0` enters `CrashLoopBackOff`. Grafana then says "no Loki datasource configured" and "Log volume has not been configured". Those sound like config problems, but Loki is down.

## Alerts that predict outages

Alert on early warning signs, not on everything.

| Area | Alert on | Why it comes first |
|---|---|---|
| Argo CD | Apps `Degraded`/`OutOfSync` > 15 min | A stack push briefly flips many apps `OutOfSync`; a state that lasts is a real sync failure |
| Databases | `lastFailedBackup` on any CNPG cluster | Your recovery point is already gone |
| Capacity | PVC usage > 80% (object store, Loki, backup targets) | A full volume stops the store (see the Loki warning above) |
| Capacity | Pods `Pending`; autoscaler `lastReason` at `maxWorkers reached` | The cluster wants to grow and is not allowed to |
| Edge | 5xx rate; certificate expiry < 21 days | Wildcard renewal uses DNS-01 and fails quietly |
| Controllers | Reconcile error rate, workqueue depth | Controllers stop before anything looks unhealthy |
| Cilium | Agent health, unusual policy drops (Hubble) | Policy mistakes look like app bugs |
| Cost | `AdharNamespaceBudgetWarning` at 80% of projected spend | At 100% the money is already spent |

### Cost budgets

Cost alerts are opt-in. `adhar-cost-governance` ships its budget rule group empty, so installing it alerts nobody. Add a budget to the group in `stack/packages/observability/adhar-cost-governance/manifests/rules.yaml`, then run `adhar upgrade`:

```yaml
    - name: adhar.cost.budgets
      interval: 300s
      rules:
        - record: adhar:namespace_budget_usd:monthly
          labels: {namespace: team-payments}   # the team's namespace
          expr: vector(500)                    # its monthly budget in USD
```

The figures are the cost of resource **requests**, not actual use. Requests are what the scheduler sets aside, so they are what other teams cannot use.

## Production readiness scorecards

The `application/adhar-scorecards` package grades every service from 0 to 100 (A to F), using signals in the cluster:

- Argo CD health and sync
- probes
- resource requests and limits
- no `:latest` tag
- Kyverno PolicyReport pass rate
- HTTPRoute exposure
- backup presence

A CronJob scores every 30 minutes. To run it now and read the result:

```bash
kubectl -n adhar-system create job \
  --from=cronjob/adhar-scorecard-scorer scorecard-now
kubectl -n adhar-system get configmap adhar-scorecards \
  -o jsonpath='{.data.summary\.json}' | jq .
```

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| No metrics from my service | No `ServiceMonitor`, or its selector misses the Service labels | `adhar metrics list`; make `spec.selector.matchLabels` match the Service exactly |
| Monitor exists, target `DOWN` | The app does not serve `/metrics` on that port | `kubectl port-forward svc/<svc> 8080:http` then `curl localhost:8080/metrics` |
| Monitor rejected on a fresh cluster | Prometheus Operator CRDs not installed yet | Add `argocd.argoproj.io/sync-wave: "10"` to every monitoring object |
| Traces missing although the app sends OTLP | Wrong address, or Alloy's Service does not open 4317/4318 | Use `http://alloy.adhar-system.svc.cluster.local:4318`; check `kubectl -n adhar-system get svc alloy` lists both ports |
| Spans have no service name | `OTEL_SERVICE_NAME` not set | Set it. Alloy turns `service.name` into the label dashboards use |
| Grafana shows data, Mimir is empty | Pushed to the distributor, not `mimir-gateway` (`401 no org id`) | Fix `HUB_MIMIR_URL` in the `observability-hub` ConfigMap |
| A tool reading Loki or Tempo gets `401 no org id` | It sends no tenant | Send `X-Scope-OrgID: <organisation>`; for `adhar traces`, pass `--tenant` |
| A team's alert never fires | Its rule selects series from another namespace, and Prometheus pins it to its own | Alert on your own namespace's series, or ask platform staff for a rule in `adhar-system` |
| `adhar traces search` finds nothing for a team's service | It searched the default tenant, `adhar` | Pass `--tenant <organisation>` |
| An organisation member sees no dashboards | Dashboards are provisioned into Grafana's main organisation only | Use Explore, or ask staff to look in the main organisation |
| "No Loki datasource configured" | Loki is down, not misconfigured | `kubectl -n adhar-system logs loki-0`; look for `short write`, then grow the PVC |
| Logs have no `namespace`/`pod` labels | The `discovery.relabel "pod_logs"` rules were removed | Put them back in the Alloy config |
| Spoke missing in Grafana | `HUB_*` still point in-cluster, or the token is missing or lacks `platform-telemetry-writer` | Set the ConfigMap; supply a `client_credentials` token for the `mimir`/`loki`/`tempo` client, whose service account is in that group |
| Dashboard edit gone after a restart | `allowUiUpdates: false`: the UI is read-only on purpose | Export the JSON, commit it as a `grafana_dashboard: "1"` ConfigMap |
| Panels show "datasource not found" | The dashboard uses a generated UID | Change it to `prometheus` / `mimir` / `loki` / `tempo` / `pyroscope` |
| Alerts fire but nobody is told | The route ends at `null`, or the webhook token is missing | Check the route tree and `kubectl -n adhar-system get secret alertmanager-console-webhook` |
| Nothing pages through OnCall | No Alertmanager receiver sends to OnCall by default | Add an OnCall integration and a matching receiver |
| `adhar traces search --service` fails with `unknown flag` | The flag does not exist on the `search` subcommand | Use `--tags 'service.name=<name>'` |

## Next steps

- [Platform Services](/docs/core-concepts/platform-services): the full list of observability packages.
- [Production](/docs/operations/production): sizing, high availability, backup and the day-2 routine.
- [Troubleshooting](/docs/reference/troubleshooting): find the fix from the symptom, for the whole platform.
- [CLI Reference](/docs/reference/cli): `adhar metrics`, `adhar traces`, `adhar logs`, `adhar cost`.
