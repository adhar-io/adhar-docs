---
title: "Tracing"
section: "Modules"
order: 15
path: "/adhar-kit/modules/tracing"
---

# Tracing

`adhar-kit-tracing` shows you the path of one request through all your services, and where its time went. It sets up the OpenTelemetry SDK with no code. Spring Boot then turns HTTP, Kafka, RabbitMQ and JDBC calls into spans, and the kit sends them to a collector over OTLP. It reads the standard `OTEL_*` environment variables.

On top of that you get span annotations, a code API, two kinds of sampling, trace ids in your logs, and request-rate, error and duration metrics built from spans. Use it when a request crosses from one process to another and you need to see where the time went.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-tracing` |
| Module toggle | `adhar.kit.modules.tracing` (default `true`) controls `adhar.getTracing()`; when `false`, that call throws `IllegalStateException` |
| Module switch | `adhar.tracing.enabled` (default `true`) gates `AdharTracingAutoConfiguration` |
| Facade | `adhar.getTracing()` → `TracingFacade`. On Spring Boot the starter backs it with `SpringTracingAdapter` when a Micrometer `Tracer` bean exists; otherwise it records nothing but still runs your code. Beans you can inject: `AdharTracing`, `Tracer`, `OpenTelemetry`, `TraceContextTaskDecorator` |
| Dependencies | Required: OpenTelemetry API/SDK + OTLP exporter, Micrometer Tracing + OTel bridge, `spring-boot-micrometer-tracing`, `datasource-micrometer` (JDBC spans). Optional: `spring-boot-starter-aspectj` (annotations), `opentelemetry-exporter-zipkin` (Zipkin), Micrometer `MeterRegistry` (span metrics), servlet stack (web filters) |
| Frameworks | Spring Boot. `TracingService` adapters for Quarkus (4.0+, CDI bean), Micronaut (bean), Helidon and Vert.x (create with an OpenTelemetry `Tracer`) |

## Use it

A **trace** is the whole journey of one request. It is made of **spans**: one span per step, such as "HTTP request", "database query" or "send to Kafka", each with a start time and an end time. The **trace id** ties the spans together, and it travels between services in the `traceparent` header. A **collector** (such as Alloy or the OpenTelemetry Collector) receives spans and passes them to a backend like Tempo.

### 1. Add the dependencies

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-tracing</artifactId>
    <version>0.1.0</version>
</dependency>
<!-- Needed for @NewSpan and the other span annotations -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-aspectj</artifactId>
</dependency>
```

### 2. Point it at a collector

```yaml
spring:
  application:
    name: orders                     # becomes service.name
adhar:
  tracing:
    open-telemetry:
      endpoint: http://alloy.monitoring:4318   # port 4318 = HTTP, so /v1/traces is added
    sampling:
      probability: 0.2               # keep 1 trace in 5
```

In a pod you can skip this file and set the standard variables instead:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://alloy.monitoring:4318
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
OTEL_SERVICE_NAME=orders
```

| Variable | Becomes |
|---|---|
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, else `OTEL_EXPORTER_OTLP_ENDPOINT` (+ `/v1/traces` for HTTP) | `adhar.tracing.open-telemetry.endpoint` |
| `OTEL_EXPORTER_OTLP_[TRACES_]PROTOCOL` (default `http/protobuf` when an endpoint variable is set) | `adhar.tracing.open-telemetry.use-grpc` |
| `OTEL_TRACES_EXPORTER=none` | `adhar.tracing.open-telemetry.enabled=false` |
| `OTEL_SERVICE_NAME` | `adhar.tracing.resource.service-name` |
| `OTEL_RESOURCE_ATTRIBUTES` | `adhar.tracing.resource.attributes[...]` |
| `OTEL_TRACES_SAMPLER_ARG` (a value in 0–1) | `adhar.tracing.sampling.probability` |

If you set `adhar.tracing.open-telemetry.endpoint` but not `use-grpc`, the endpoint decides: port `4317` means gRPC, port `4318` or a `/v1/traces` path means HTTP.

### 3. Add your own span

HTTP, database and messaging calls are traced already. Add a span for your own work:

```java
import com.adhar.kit.tracing.annotation.NewSpan;
import com.adhar.kit.tracing.annotation.SpanTag;
import com.adhar.kit.tracing.util.AdharTracing;
import org.springframework.stereotype.Service;

@Service
public class OrderService {

    private final AdharTracing tracing;
    private final OrderRepository repository;

    public OrderService(AdharTracing tracing, OrderRepository repository) {
        this.tracing = tracing;
        this.repository = repository;
    }

    @NewSpan("order.place")
    public Order place(@SpanTag("order.sku") String sku,
                       @SpanTag(value = "order.tenant", expression = "tenantId") Customer customer) {
        tracing.addTag("order.channel", "web");   // tags the order.place span
        return repository.save(Order.of(sku, customer));
    }
}
```

> **Check:** log lines written during a request now carry `traceId` and `spanId`. Search for that trace id in your tracing backend (Tempo on the platform) to see the `order.place` span with the database query inside it.

## How it works

```diagram
nkc-tracing-pipeline
```

- `AdharTracingAutoConfiguration` runs before Spring Boot's tracer setup, so Boot uses the kit's `Tracer` and `Propagator` instead of its no-op one. The following become spans and carry `traceparent`: outgoing `RestClient`/`WebClient`/`RestTemplate` calls built from Boot's builders, Kafka and RabbitMQ templates and listeners, Lettuce (Redis) commands, JDBC connections and queries, and incoming HTTP requests.
- `OtelEnvironmentPostProcessor` copies `OTEL_*` variables onto `adhar.tracing.*` at the lowest priority. It also turns on the Kafka/RabbitMQ observations that Boot leaves off. Anything you set in application config wins.
- The SDK **sampler** decides which spans to keep. In `tail` mode a buffer decides per trace, after the trace ends and before export. Each exporter gets a `BatchSpanProcessor` (batches of 512, every 5 s). `SpanMetricsProcessor` sees every recorded span, whatever the sampling decision.
- `TracingServerSpanFilter` creates a `SERVER` span only when none is already running (a backup for when Boot's `ServerHttpObservationFilter` is missing). `TraceContextMdcFilter` copies `traceId` and `spanId` into the SLF4J MDC, so log lines carry them.

## Annotations

| Annotation | What it does |
|---|---|
| `@NewSpan(value, tags)` | New child span around the method; name defaults to `Class.method` |
| `@ContinueSpan(tags, startEvent, endEvent)` | No new span; tags and events go on the current span |
| `@DatabaseSpan(operation, table, statement, database)` | Client span with `db.*` attributes |
| `@HttpClientSpan(method, url)` | Client span with `http.method`, `http.url` |
| `@MessagingSpan(operation, destination, destinationType, system)` | Producer span with `messaging.*` attributes |
| `@AsyncSpan(value, propagateContext)` | Span that ends when a returned `CompletableFuture` completes |
| `@SpanTag(value, expression)` | On a parameter: a tag from its value, or from a SpEL `expression` run against it |

`tags` takes key/value pairs: `tags = {"tier", "gold"}`. JDBC, HTTP and messaging calls through Boot-managed clients are already traced. Use `@DatabaseSpan`/`@HttpClientSpan`/`@MessagingSpan` only for code that those clients do not cover.

## More things you can do

### Wrap a block in a span

```java
import com.adhar.kit.starter.AdharFacade;
import org.springframework.stereotype.Service;

@Service
public class ReportService {

    private final AdharFacade adhar;
    private final ReportRenderer renderer;

    public ReportService(AdharFacade adhar, ReportRenderer renderer) {
        this.adhar = adhar;
        this.renderer = renderer;
    }

    public Report build(ReportRequest request) {
        return adhar.getTracing().executeInSpan("report.build", () -> renderer.render(request));
    }
}
```

`TracingFacade.executeInSpan` makes the new span current, so spans started inside it (an outgoing HTTP call, a query) become its children. `adhar.traced(name, supplier)` does the same and also records a timer.

### Keep the trace across threads

```java
import com.adhar.kit.tracing.async.TraceContextTaskDecorator;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

@Bean
ThreadPoolTaskExecutor reportExecutor(TraceContextTaskDecorator decorator) {
    ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
    executor.setTaskDecorator(decorator);   // the task continues the caller's span
    return executor;
}
```

For a plain `ExecutorService`, wrap the task: `executor.submit(tracing.wrapWithTraceContext(task))`. `wrapWithTraceContext` accepts a `Runnable`, `Callable`, `Supplier`, `Function` or `Consumer`.

### Pass baggage to the next service

**Baggage** is extra key-value data, such as a tenant id, that travels with the request. The kit's propagators carry the trace context only (W3C `traceparent`, B3 or Jaeger), not the W3C `baggage` header. Move baggage yourself:

```java
tracing.setBaggage("tenant.id", tenantId);        // where the request comes in

Map<String, String> headers = new HashMap<>();
tracing.injectBaggageIntoHeaders(headers);         // writes the W3C "baggage" header
// in the next service: tracing.extractBaggageFromHeaders(incomingHeaders);
```

`injectBaggageIntoHeaders` sends only the keys in `baggage.remote-fields` when that list is set, otherwise all baggage. Keys in `baggage.correlation-fields` are also tagged on the current span as `baggage.<key>`.

## Configuration

All keys are under `adhar.tracing`.

| Property | Type | Default | What it does |
|---|---|---|---|
| `enabled` | boolean | `true` | Turns the whole module on or off |
| `tags` | map | empty | Added to every span's resource as `adhar.<key>` |
| `sampling.mode` | string | `ratio` | `ratio` (decide when the trace starts) or `tail` (decide after it ends) |
| `sampling.probability` | double | `1.0` | Share of traces kept in `ratio` mode: `<= 0` none, `>= 1` all |
| `sampling.tail.hold-window-ms` | long | `2000` | Wait after the root span ends before deciding; `0` decides at once |
| `sampling.tail.latency-threshold-ms` | long | `1000` | Keeps traces whose root span is slower than this |
| `sampling.tail.keep-rate` | double | `0.1` | Share kept when the trace is neither an error nor slow |
| `sampling.tail.max-buffered-traces` | int | `1000` | Waiting traces before the oldest is decided early |
| `sampling.tail.trace-timeout-ms` | long | `30000` | Decides a trace after this long when its root never ends |
| `open-telemetry.enabled` | boolean | `true` | OTLP exporter |
| `open-telemetry.endpoint` | string | `http://localhost:4317` | Collector address; HTTP gets `/v1/traces` added when the URL has no path |
| `open-telemetry.use-grpc` | boolean | `true` | gRPC (`true`) or HTTP/protobuf (`false`). With an `OTEL_EXPORTER_OTLP_*ENDPOINT` variable set, the protocol variable decides instead, and its default is HTTP/protobuf |
| `open-telemetry.timeout` | ISO-8601 duration | `PT30S` | Export timeout |
| `open-telemetry.headers` | map | empty | Headers sent with each export |
| `open-telemetry.compression` | string | `gzip` | `gzip` or `none` |
| `zipkin.enabled` | boolean | `false` | Zipkin exporter; add `io.opentelemetry:opentelemetry-exporter-zipkin` at `1.64.0`, its final release (see [Limits](#limits)) |
| `zipkin.base-url` / `zipkin.api-path` | string | `http://localhost:9411` / `/api/v2/spans` | Zipkin address |
| `zipkin.read-timeout` | ISO-8601 duration | `PT10S` | Zipkin read timeout |
| `jaeger.enabled` | boolean | `false` | Extra OTLP gRPC exporter aimed at Jaeger |
| `jaeger.grpc-endpoint` | string | `http://localhost:14250` | Target when `jaeger.use-grpc=true` |
| `jaeger.http-endpoint` | string | `http://localhost:14268/api/traces` | Target when `jaeger.use-grpc=false` (still sent as OTLP gRPC) |
| `jaeger.timeout` | ISO-8601 duration | `PT30S` | Export timeout |
| `propagation.type` | string | `tracecontext` | Header format: `tracecontext` (or `w3c`), `b3`, `jaeger`; anything else falls back to W3C |
| `propagation.additional-formats` | string[] | empty | Extra formats: `b3`, `jaeger`, `tracecontext` |
| `propagation.b3-single-header` | boolean | `false` | One `b3` header instead of `X-B3-*` |
| `baggage.enabled` | boolean | `true` | Baggage API; `false` makes it do nothing |
| `baggage.remote-fields` | string[] | empty | Keys `injectBaggageIntoHeaders` sends (all when empty) |
| `baggage.correlation-fields` | string[] | empty | Keys also tagged on the current span |
| `baggage.max-entries` / `baggage.max-value-length` | int | `100` / `1000` | Limits used by `extractBaggageFromHeaders` |
| `web.mdc-enabled` | boolean | `true` | Creates `TraceContextMdcFilter` |
| `web.server-spans-enabled` | boolean | `true` | Creates `TracingServerSpanFilter` |
| `web.skip-patterns` | string[] | `/actuator/**`, `/health/**`, `/info/**` | Paths both filters skip |
| `web.detect-existing-instrumentation` | boolean | `true` | Turns off the server-span filter when a class in `web.instrumentation-detection-classes` (OpenTelemetry Java agent, OTel Spring WebMVC) is present |
| `resource.service-name` | string | `${spring.application.name:unknown-service}` | `service.name` |
| `resource.service-version` / `service-namespace` | string | `unknown` / `default` | `service.version`, `service.namespace` |
| `resource.service-instance-id` | string | `${random.uuid}` | `service.instance.id` |
| `resource.attributes` | map | empty | Extra resource attributes; empty values are skipped |
| `metrics.enabled` | boolean | `true` | Creates `SpanMetricsProcessor` (needs a `MeterRegistry` bean) |
| `metrics.meter-prefix` | string | `span` | Meter names `<prefix>.duration`, `<prefix>.errors` |
| `metrics.include-span-kind` / `metrics.record-errors` | boolean | `true` / `true` | Adds the `span.kind` tag; records the `error` tag and error counter |

> **Note:** these keys are accepted but **nothing reads them**, so setting them has no effect: `sampling.rate-limit`, `sampling.per-service`, `sampling.per-operation`, `open-telemetry.interval`, `zipkin.connect-timeout`, `zipkin.sender-type`, `zipkin.kafka-*`, `web.enabled`, `web.trace-http-clients`, `web.trace-http-servers`, `web.include-*`, `web.max-url-tags`, `resource.auto-detect`, and everything under `database.*` and `messaging.*`. JDBC capture is set by datasource-micrometer instead; the kit defaults it to `jdbc.includes=connection,query` and `jdbc.datasource-proxy.include-parameter-values=false`.

## Operations

- **Metrics.** With a `MeterRegistry`, every recorded span makes a timer `span.duration` (tags `span.name`, `span.kind`, `error`). Spans with status `ERROR` also count in `span.errors`.
- **Export errors never fail a request.** `BatchSpanProcessor` queues spans and drops them when the collector cannot be reached. A broken exporter setting logs an error at startup, and that exporter is skipped. With no exporter left, the module logs `No tracing exporters configured`.
- **Shutdown.** A JVM shutdown hook closes the tracer provider, which sends waiting batches. In tail mode, traces still in the buffer are decided normally first.
- **Tail sampling cost.** Tail mode records and buffers every span, so it saves only on export and storage. Peak memory is roughly `max-buffered-traces × spans per trace`. When the buffer is full, the oldest trace is decided before its root ends, so the slowness rule cannot keep it. Decisions run on one background thread, `adhar-tail-sampling`, behind a single lock.

## Limits

- **Errors are tags, not span status.** The aspect and `AdharTracing` record exceptions as tags (`success=false`, `error.class`, `error.message`), not as span status `ERROR`. Tail sampling's error rule and `span.errors` look only at `ERROR` status. Boot's observations and `TracingServerSpanFilter` (5xx or exception) set that status. To mark a span yourself, call `tracer.currentSpan().error(e)` on the Micrometer `Tracer`.
- **`AdharTracing.withinSpan*` does not make the span current.** Tags added with `addTag` and child spans started inside the block attach to the outer span. Use `TracingFacade.executeInSpan` or `@NewSpan` when nesting matters.
- **Calls inside the same class skip the annotations.** Calling an annotated method through `this` creates no span. Call it through another bean, or use `executeInSpan`.
- **Tail sampling is per process.** A span whose parent is in another service counts as a root, so each service decides on its own part of the trace. Backends can then get partial traces. To decide on whole traces, sample in an OpenTelemetry Collector and keep `sampling.mode=ratio`.
- **Baggage handles are shared.** `setBaggage` keeps its handle in a map on the singleton, keyed by name, not per thread. Set a small fixed set of keys once per request, and call `clearBaggage()` when tests finish.
- **Web filters are servlet-only.** A WebFlux-only app gets neither the MDC filter nor the backup server-span filter.
- **The Zipkin exporter is frozen.** OpenTelemetry stopped publishing `opentelemetry-exporter-zipkin` after `1.64.0`, and Spring Boot 4.2 dropped its own OpenTelemetry Zipkin export. The kit pins that last release and tests it against the current SDK, but it gets no more fixes. Prefer OTLP: Zipkin servers can take it through `zipkin-module-otel`.
- **The Jaeger exporter always speaks OTLP gRPC**, even with `jaeger.use-grpc=false`. Jaeger accepts OTLP directly, so the simpler choice is the default OTLP exporter pointed at Jaeger's OTLP port.
- **Facade on other runtimes.** `TracingFacade.getInstance()` cannot build the Quarkus, Micronaut, Helidon or Vert.x adapter by itself. Create the adapter with a `Tracer`, pass it to `new TracingFacade(adapter)`, then call `adhar.setTracing(...)`.

## Next steps

- [Logging](/adhar-kit/modules/logging): uses the `traceId` and `spanId` this module puts in the MDC.
- [Metrics](/adhar-kit/modules/metrics): the registry that receives `span.duration` and `span.errors`.
- [Messaging](/adhar-kit/modules/messaging): Kafka and RabbitMQ sends that carry the trace.
- [Observability](/docs/operations/observability): Tempo and Grafana on the platform.
