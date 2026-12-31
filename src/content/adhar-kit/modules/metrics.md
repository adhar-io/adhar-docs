---
title: "Metrics"
section: "Modules"
order: 14
path: "/adhar-kit/modules/metrics"
---

# Metrics

`adhar-kit-metrics` adds Micrometer metrics to a service with very little code. You get a timer for every HTTP request, annotations that measure methods, a simple `MetricsFacade` for your own counters, SLO gauges, JVM and container gauges, and ready-made Prometheus and OTLP export settings.

Use it on any service that Prometheus scrapes, or that pushes metrics over OTLP. It keeps label values bounded, so the metrics backend does not fill up with millions of series.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-metrics` |
| Module toggle | `adhar.kit.modules.metrics` (default `true`) controls `adhar.getMetrics()`; when `false`, that call throws `IllegalStateException` |
| Module switch | `adhar.metrics.enabled` (default `true`). `false` removes the module and its default settings |
| Facade | `adhar.getMetrics()` → `MetricsFacade` (also `MetricsFacade.getInstance()`). Beans you can inject: `SloRecorder`, `TagCardinalityLimiter`, `MetricsUtils`, `AdharMetrics`, `PlatformMetrics`, `HttpMetricsFilter` |
| Dependencies | Required: `adhar-kit-commons`, `micrometer-core`. Optional (add them yourself): `spring-boot-starter-actuator`, `spring-boot-starter-aspectj` (annotations), `spring-boot-starter-webmvc` (HTTP filter), `micrometer-registry-prometheus`, `micrometer-registry-otlp`, `opentelemetry-api` (trace ids and exemplars) |
| Frameworks | Spring Boot: everything. Quarkus (4.0+), Micronaut, Helidon, Vert.x: `MetricsFacade` adapters only |

## Use it

A **metric** is a number tracked over time, such as "requests per second". A **tag** (or label) splits it up, such as `region=eu`. Every distinct tag combination is a separate **series**. Too many distinct values (high **cardinality**) overload the backend.

### 1. Add the dependencies

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-metrics</artifactId>
    <version>0.1.0</version>
</dependency>
<!-- Optional dependencies are not transitive: add the ones you use. -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
<dependency>
    <groupId>io.micrometer</groupId>
    <artifactId>micrometer-registry-prometheus</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-aspectj</artifactId>
</dependency>
```

Also add `io.micrometer:micrometer-registry-otlp` if you push metrics over OTLP.

### 2. Configure it

An **SLO** (service level objective) is a target such as "99.9% of checkout requests succeed". The **error budget** is the 0.1% you are allowed to fail.

```yaml
spring:
  application:
    name: orders              # becomes the application tag on every meter
adhar:
  metrics:
    web:
      max-uri-tags: 100       # keep at most 100 different uri values
    slo:
      window-seconds: 3600    # judge the SLO over the last hour
      targets:
        global: 0.99          # reserved name: every HTTP request
        checkout: 0.999       # a uri equal to, ending in, or containing /checkout/
```

### 3. Record your own numbers

```java
package com.example.orders;

import com.adhar.kit.metrics.MetricsFacade;
import com.adhar.kit.metrics.annotation.BusinessMetric;
import com.adhar.kit.metrics.annotation.Timed;
import com.adhar.kit.metrics.slo.SloRecorder;
import java.math.BigDecimal;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class OrderService {

    private final MetricsFacade metrics = MetricsFacade.getInstance();
    private final SloRecorder slo;

    public OrderService(SloRecorder slo) {
        this.slo = slo;
    }

    public String placeOrder(String region) {
        boolean ok = false;
        try {
            String id = metrics.recordTime("order.creation", () -> UUID.randomUUID().toString());
            metrics.increment("orders.created", "region", region); // a small fixed set, never an id
            ok = true;
            return id;
        } finally {
            slo.record("checkout", ok); // work that is not an HTTP request: record it yourself
        }
    }

    @Timed(name = "inventory.check", percentiles = {0.5, 0.95, 0.99})
    public boolean inStock(String sku) {
        return !sku.isBlank();
    }

    // Counter adhar.business.order.value {category, outcome}; summary adhar.business.order.value.value
    @BusinessMetric(name = "order.value", category = "revenue")
    public BigDecimal orderValue(String orderId) {
        return BigDecimal.TEN;
    }
}
```

> **Check:** `curl -s localhost:8080/actuator/prometheus | grep adhar_http_server_requests` shows one line per method, status and `uri` after a few requests.

`MetricsFacade` methods: `counter(name, tags...)`, `timer(name, tags...)`, `gauge(name, supplier, tags...)`, `recordTime(name, supplier)`, `increment(name, tags...)`, `increment(name, amount, tags...)`. Tags are key/value pairs. `AdharMetrics` has the same operations as static methods, plus builders.

## How it works

```diagram
nkc-metrics-http-path
```

- **HTTP.** `HttpMetricsFilter` records the timer `adhar.http.server.requests` (tags `method`, `status`, `outcome`, `uri`). It records even when the request fails; a request whose handler throws is tagged `status=500`. Spring Boot's own `http.server.requests` keeps running next to it.
- **The `uri` tag stays small.** It is the Spring MVC route pattern (`/api/orders/{id}`). Without one (no MVC, a 404, an error page), all-digit and UUID segments become `{id}`, and paths are cut at ten segments plus `/**`. `TagCardinalityLimiter` then keeps the first `max-uri-tags` distinct values and maps every later one to `other`. The request is still counted.
- **Methods and code.** `EnhancedMetricsAspect` handles the annotations. `MetricsInterceptor` handles `@Measured` and `@MonitorPerformance` as `adhar.operation.*`. `MetricsFacade` records into Micrometer's `Metrics.globalRegistry`.
- **SLOs.** The filter calls `SloRecorder.recordHttp(uri, status < 500)` for every request. Each target gets two gauges, tagged `target` and `objective`: `adhar.slo.error_budget.remaining` (share of the budget left, never below 0) and `adhar.slo.burn_rate` (how fast you are using it: observed error rate ÷ allowed error rate). The window is split into 60 buckets. With no traffic they read `1.0` and `0.0`.
- **Default settings.** At startup the module adds settings with the lowest priority, so yours win:
  - `management.metrics.tags.application` (`spring.application.name`, else `OTEL_SERVICE_NAME`) and `management.metrics.tags.environment`.
  - A percentile histogram plus SLO buckets `50ms,100ms,250ms,500ms,1s,2s,5s` for `http.server.requests`.
  - `management.endpoints.web.exposure.include=health,info,prometheus`.

## Annotations

| Annotation | Records | Default name |
|---|---|---|
| `@Timed` | Timer; `percentiles`, `successOnly` | `<simpleclassname lower-cased>.<method>` |
| `@Counted` | Counter; `recordFailures` adds `<name>.failures` | same |
| `@Gauged` | Gauge set from the numeric return value | same |
| `@Summary` / `@Histogram` | Spread of the return value (or a `valueField`); `@Histogram` times the call by default | same |
| `@MonitorPerformance` | `<name>.duration`, `.total`, `.errors`, and `adhar.operation.*` | same |
| `@Measured` | `adhar.operation.duration` / `.count` / `.errors`, tagged `module`, `operation`, `class`, `method` | `<Class>.<method>` |
| `@BusinessMetric` | Counter `adhar.business.<name>` tagged `category`, `outcome`. With `recordValue` (default `true`) and a `Number` return value, also a summary `adhar.business.<name>.value` | as `@Timed` |
| `@DatabaseMetrics` | `database.query.time`, `database.errors`, `database.slow_queries`, `database.rows` | — |
| `@ApiMetrics` | `api.request.time`, `api.requests`, `api.payload.size` | — |
| `@CacheMetrics` | `cache.hits` / `cache.misses` / `cache.requests`, `cache.load.time` | — |

The attribute is `name`, not `value`: write `@Timed(name = "x")`. `@Measured` is the exception (`@Measured("x")`).

## Push metrics over OTLP

**Push** means your app sends metrics out, instead of waiting for Prometheus to collect them. It suits short-lived pods, such as batch runs, that may end before Prometheus collects from them. With `micrometer-registry-otlp` on the classpath, the module turns the standard OpenTelemetry environment variables into `management.otlp.metrics.export.*`:

| Variable | Becomes |
|---|---|
| `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`, else `OTEL_EXPORTER_OTLP_ENDPOINT` + `/v1/metrics` | `url` |
| `OTEL_EXPORTER_OTLP_[METRICS_]HEADERS` | `headers[...]` |
| `OTEL_METRIC_EXPORT_INTERVAL` (ms) | `step` |

Export stays off when there is no endpoint, when `OTEL_METRICS_EXPORTER` does not name `otlp`, or when the protocol is `grpc` (Micrometer's registry speaks `http/protobuf` only). If you set `management.otlp.metrics.export.url` yourself, export is never turned off.

## Configuration

All keys are under `adhar.metrics`.

| Property | Type | Default | What it does |
|---|---|---|---|
| `enabled` | boolean | `true` | Turns the whole module on or off |
| `common-tags` | map | empty | Extra tags added to every meter |
| `environment` | string | worked out | The `environment` tag. When unset, the first of: `ADHAR_ENVIRONMENT`; `deployment.environment[.name]` in `OTEL_RESOURCE_ATTRIBUTES` (except `local` inside a pod); the pod namespace; the first active profile other than `kubernetes`/`default`; `local` |
| `web.enabled` | boolean | `true` | Creates `HttpMetricsFilter` and the `uri` limiter |
| `web.max-uri-tags` | int | `100` | How many different `uri` values to keep, for both HTTP timers |
| `web.record-request-size` / `web.record-response-size` | boolean | `true` | `false` drops `http.server.requests` meters with a `request.size` / `response.size` tag |
| `application.method-timing` | boolean | `true` | Turns on the method annotations (`EnhancedMetricsAspect`, `MetricsInterceptor`) |
| `jvm.enabled` | boolean | `true` | `JvmMetricsCollector` (`adhar.jvm.*`, updated every 15 s) |
| `jvm.memory` / `gc` / `threads` / `class-loader` | boolean | `true` | Micrometer's JVM meters |
| `system.processor` / `file-descriptor` / `uptime` / `disk-space` | boolean | `true` | Micrometer's system meters (disk space for the working directory) |
| `slo.enabled` | boolean | `true` | Creates `SloRecorder` |
| `slo.targets` | map&lt;string, double&gt; | empty | Success target per name, such as `0.999` |
| `slo.window-seconds` | long | `3600` | How far back the SLO looks (at least 1 s) |
| `kubernetes.enabled` | boolean | `false` | Creates `KubernetesMetricsUtils` |
| `kubernetes.include-pod-info` / `include-namespace` / `include-node-info` | boolean | `true` | Tags `KubernetesMetricsUtils` adds to the meters it records |
| `kubernetes.resource-polling.enabled` | boolean | `false` | Reads cgroup v1/v2 CPU and memory into `adhar.container.*`; does nothing when `/sys/fs/cgroup` is missing |
| `kubernetes.resource-polling.interval-seconds` | long | `15` | How often it reads them |

> **Warning:** the switches `method-timing`, `class-loader`, `file-descriptor`, `disk-space`, `record-request-size` and `record-response-size` are looked up by their camelCase name. To turn one off in YAML, write the key in camelCase, for example `adhar.metrics.application.methodTiming: false`, or use the environment variable (`ADHAR_METRICS_APPLICATION_METHODTIMING=false`).

## Operations

| Area | Meters |
|---|---|
| HTTP | `adhar.http.server.requests` (timer: `method`, `status`, `outcome`, `uri`) |
| SLO | `adhar.slo.error_budget.remaining`, `adhar.slo.burn_rate` |
| JVM | `adhar.jvm.memory.heap.*`, `adhar.jvm.memory.nonheap.*`, `adhar.jvm.threads.*`, `adhar.jvm.classes.*`, `adhar.jvm.cpu.*`, `adhar.jvm.file_descriptors.*`, `adhar.jvm.gc.pause`, next to Micrometer's `jvm.*` |
| Container | `adhar.container.cpu.limit.cores`, `.cpu.usage.cores`, `.memory.limit.bytes`, `.memory.usage.bytes` (NaN when unlimited or unknown) |
| Kubernetes (when called) | `kubernetes.deployment.*` and others, from `KubernetesMetricsUtils.record*` methods |
| Platform | `PlatformMetrics` families (`adhar.persistence.*`, `adhar.cache.*`, `adhar.messaging.*`, `adhar.resilience.*`, `adhar.http.request.*`, `adhar.ai.*`, `adhar.operation.*`), recorded only when code calls them. [Resilience](/adhar-kit/modules/resilience) does, through its bridge |

- **Endpoint.** `/actuator/prometheus` needs the actuator and the Prometheus registry on the classpath. The module exposes `health,info,prometheus` by default.
- **Linking to traces.** With `opentelemetry-api` present, the filter puts the current trace and span ids in the SLF4J MDC during the request. When the Prometheus client is present too, the module's `SpanContext` bean gives counters and histograms **exemplars** (sample trace ids you can click through to). Trace ids never become tags.
- **Dashboards.** The jar includes Grafana dashboards under `grafana/`: `http-red-dashboard.json`, `jvm-dashboard.json`, `slo-error-budget-dashboard.json`.
- **Errors never fail a request.** The filter catches recording errors and logs them at WARN. A broken meter is silent, so check the name in `/actuator/prometheus` before blaming export.

## Limits

- **Only `uri` is kept small.** A tag value you pass yourself (`increment("x", "customerId", id)`) has no limit, and every combination is a permanent series. Keep tags to small fixed sets. Put ids in logs or spans.
- **The `uri` limit is first come, first served, and never resets.** Endpoints seen after the first `max-uri-tags` values report as `uri="other"`. Slugs and base62 tokens are not turned into `{id}`. At the limit, Boot's `http.server.requests` meter is dropped, not renamed.
- **Calls inside the same class record nothing.** A self-call (`this.inStock(...)`) records nothing. Nothing is recorded either when `spring-boot-starter-aspectj` is missing. `@Timed` / `@Counted` on a class do nothing; put them on methods. (`@Measured` and `@MonitorPerformance` do work on classes.)
- **`@MonitorPerformance` on a method records twice** (both aspects run). `EnhancedMetricsAspect` rethrows a checked exception wrapped in `RuntimeException`.
- **`@Timed(successOnly = true)`** never times a failing call.
- **SLO targets are fixed at startup.** Calling `record("unknown", ...)` with a name that is not configured silently does nothing.
- **Custom `common-tags` are added after all beans are created**, so meters registered while beans are being built miss them. `application` and `environment` come from `management.metrics.tags.*` and are on every meter. Create your own meters lazily.
- **`MetricsFacade` uses the global registry.** In tests, counters add up across Spring contexts. Check the change in value, or inject `MeterRegistry`.
- **`kubernetes.enabled` does not tag every meter.** The pod, namespace and node tags apply only to meters recorded through `KubernetesMetricsUtils`.
- **Accepted but not read:** `web.ignore-patterns` (actuator paths are still timed), `prometheus.*` (endpoint, step, descriptions), `open-telemetry.*` (use the OTLP variables above), `application.enabled` / `exception-counting` / `cache` / `database`, `system.enabled`, `kubernetes.custom-labels`.

## Next steps

- [Tracing](/adhar-kit/modules/tracing): spans, and span metrics in the same registry
- [Logging](/adhar-kit/modules/logging): the trace ids this module puts in the MDC
- [Resilience](/adhar-kit/modules/resilience): circuit-breaker state bridged into `PlatformMetrics`
- [Observability](/docs/operations/observability): Prometheus and Grafana on the platform
