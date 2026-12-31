---
title: "Modules Overview"
section: "Modules"
order: 1
path: "/adhar-kit/modules/overview"
---

# Modules Overview

Adhar Kit is split into modules, so you take only what you need. Each module is its own Maven artifact under `com.adhar.kit`, with one `*Facade` class as its public API. Modules depend on each other as little as possible. Use this page to find a module, its switch, and what it pulls in.

## At a glance

| | |
|---|---|
| Artifacts | 30: 28 library modules, plus `adhar-kit-bom` and `adhar-kit-parent` |
| Coordinates | `com.adhar.kit:<artifactId>:0.1.0` |
| Versions | Import `adhar-kit-bom`, then add modules without versions |
| Module toggle | `adhar.kit.modules.<id>`: 22 ids |
| Module switch | `adhar.<module>.enabled`: the module's own auto-configuration, on when the property is not set |
| Public API | One `*Facade` per module |
| One API for all | `AdharFacade` in `adhar-kit-starter` |

In the tables below, **Gate** is the `adhar.kit.modules` id and its default. "—" means the module has no `AdharFacade` gate.

## Foundation

| Module | artifactId | Gate | What it gives you |
|---|---|---|---|
| [Commons](/adhar-kit/modules/commons) | `adhar-kit-commons` | — | Framework detection, DDD annotations and base classes, `AdharCloudEvent`, idempotency, tenant and correlation context |
| [Core](/adhar-kit/modules/core) | `adhar-kit-core` | — (`getUtils()`, always on) | Utilities: IDs including Snowflake, JSON, retry with backoff, async, `Specification`, `Result` |
| [Config](/adhar-kit/modules/config) | `adhar-kit-config` | `config` (on) | Configuration from several sources with priorities, refresh, AES/GCM encryption |
| [Logging](/adhar-kit/modules/logging) | `adhar-kit-logging` | `logging` (on) | Structured JSON logging, MDC, masking of sensitive data, logging annotations |
| [Metrics](/adhar-kit/modules/metrics) | `adhar-kit-metrics` | `metrics` (on) | Micrometer metrics, SLO tracking, Prometheus and OTLP export |
| [Tracing](/adhar-kit/modules/tracing) | `adhar-kit-tracing` | `tracing` (on) | OpenTelemetry tracing through Micrometer Tracing, baggage, linking traces to logs |
| [Cache](/adhar-kit/modules/cache) | `adhar-kit-cache` | `cache` (on) | Caffeine caching, optional Redis and Kafka sync, cache annotations |
| [Resilience](/adhar-kit/modules/resilience) | `adhar-kit-resilience` | `resilience` (on) | Resilience4j circuit breaker, retry, rate limiter, bulkhead, time limiter |
| [Health](/adhar-kit/modules/health) | `adhar-kit-health` | `health` (on) | Health checks, readiness, Kubernetes probes |
| [Persistence](/adhar-kit/modules/persistence) | `adhar-kit-persistence` | `persistence` (on) | JPA, multi-tenancy, auditing, soft delete, outbox. Turns itself off when there is no database |

## Integration

| Module | artifactId | Gate | What it gives you |
|---|---|---|---|
| [Messaging](/adhar-kit/modules/messaging) | `adhar-kit-messaging` | `messaging` (on) | Kafka and RabbitMQ publish and subscribe with CloudEvents, dead letters, outbox. Add `spring-kafka` or `spring-rabbit` yourself. |
| [gRPC](/adhar-kit/modules/grpc) | `adhar-kit-grpc` | `grpc` (off) | gRPC server and client, TLS, interceptors, health and reflection |
| [GraphQL](/adhar-kit/modules/graphql) | `adhar-kit-graphql` | `graphql` (off) | Schema registry, pagination, DataLoader, query complexity limits |
| [Notification](/adhar-kit/modules/notification) | `adhar-kit-notification` | `notification` (off) | Email, webhook, in-app and SMS channels, templates, retry |
| [API Docs](/adhar-kit/modules/docs) | `adhar-kit-docs` | `docs` (on) | springdoc OpenAPI with kit defaults, shipped specs in Swagger UI, spec diff, AsyncAPI |

## Platform and advanced

| Module | artifactId | Gate | What it gives you |
|---|---|---|---|
| [Security](/adhar-kit/modules/security) | `adhar-kit-security` | `security` (on) | OAuth2 resource server, JWT, RBAC, CORS, CSRF, rate limiting, audit. Protects every path as soon as it is on the classpath. |
| [Event Sourcing](/adhar-kit/modules/event-sourcing) | `adhar-kit-event-sourcing` | `event-sourcing` (off) | Event store, CQRS, snapshots, projections |
| [Analytics](/adhar-kit/modules/analytics) | `adhar-kit-analytics` | `analytics` (off) | PostHog product analytics, feature flags |
| [Batch](/adhar-kit/modules/batch) | `adhar-kit-batch` | `batch` (off) | Spring Batch jobs, scheduling, partitioning. Optional in the starter: add it yourself. |
| [Temporal](/adhar-kit/modules/temporal) | `adhar-kit-temporal` | — | A Temporal worker or client on the platform: TLS, Keycloak tokens, clean shutdown, readiness. Not in the starter: add it yourself. |
| [AI](/adhar-kit/modules/ai) | `adhar-kit-ai` | `ai` (off) | Spring AI chat, embeddings, retrieval, tool calls |
| [Dapr](/adhar-kit/modules/dapr) | `adhar-kit-dapr` | `dapr` (off) | Dapr state, pub/sub, service invocation, actors. Runs in memory without a sidecar |
| [Kubernetes](/adhar-kit/modules/kubernetes) | `adhar-kit-kubernetes` | `kubernetes` (off) | Fabric8 client, ConfigMaps and Secrets, leader election, discovery, scaling |
| [Perf Profiler](/adhar-kit/modules/perf-profiler) | `adhar-kit-perf-profiler` | `perf-profiler` (off) | Method profiling, hotspot and memory analysis |

## Tooling and build

| Module | artifactId | Gate | What it gives you |
|---|---|---|---|
| — | `adhar-kit-starter` | — | `AdharFacade`, its getters and shortcuts, the framework adapters, `/actuator/adhar` |
| [Maven Plugin](/adhar-kit/modules/maven-plugin) | `adhar-kit-maven-plugin` | — | The `adhar:` goals: code from an OpenAPI spec, versioning, release, validation, scaffolding |
| [Test Commons](/adhar-kit/modules/test-commons) | `adhar-kit-test-commons` | — | `@AdharIntegrationTest` with TestContainers, WireMock, Toxiproxy, `@AdharBatchTest`, `@AdharTemporalTest` |
| [Rewrite](/adhar-kit/modules/rewrite) | `adhar-kit-rewrite` | `rewrite` (off) | OpenRewrite recipes and `RewriteFacade` |
| — | `adhar-kit-bom` | — | Versions for every kit artifact and the third-party libraries |
| — | `adhar-kit-parent` | — | Build parent: Spring Boot parent, Java 25, Enforcer, 80% coverage rule |

The [Quick Start](/adhar-kit/quickstart#choose-how-to-depend-on-the-kit) compares the starter, BOM and parent.

## How the modules depend on each other

```diagram
nka-module-dependencies
```

| Relationship | Modules |
|---|---|
| Need `adhar-kit-commons` (compile) | ai, analytics, batch, cache, config, dapr, event-sourcing, graphql, health, logging, maven-plugin, messaging, metrics, notification, perf-profiler, persistence, resilience, rewrite, starter |
| Use `commons` only if present (optional) | docs, kubernetes, security, tracing |
| `provided` scope | test-commons (on commons, batch and temporal) |
| No kit dependency | core, grpc, temporal |

Every link between sibling modules is `<optional>true</optional>`:

| From | Optional dependency | What it adds |
|---|---|---|
| `resilience` | `metrics` | Circuit-breaker and retry meters |
| `analytics` | `persistence`, `messaging` | Saving events; publishing through Kafka |
| `batch` | `logging` | Structured BATCH log events for every job run |
| `cache`, `config`, `event-sourcing`, `messaging`, `notification`, `persistence`, `security` | `dapr` | Sending that feature through a Dapr sidecar |

Maven does not pass optional dependencies on to you. That has three effects:

1. **Adding a module adds only what it needs.** `adhar-kit-resilience` brings `adhar-kit-commons`, not `adhar-kit-metrics`.
2. **To use an integration, add both ends.** Add `adhar-kit-metrics` yourself to get resilience meters. The module sees it and wires them up.
3. **Some modules may need you to add commons.** If you use `tracing`, `kubernetes`, `security` or `docs` alone and get `NoClassDefFoundError` for `com.adhar.kit.commons.*`, add `adhar-kit-commons`. Any module that needs commons brings it for you.

Modules also bring third-party libraries. `adhar-kit-core` brings Spring MVC and validation; `persistence` brings Spring Data JPA and Flyway; `security` brings Spring Security. So `adhar-kit-starter` pulls in Spring Boot, Spring AI, the Dapr SDK, the Fabric8 client, Resilience4j, OpenRewrite and more.

## Picking only what you need

Import the BOM once, then start from one of these sets:

| Goal | Add | Notes |
|---|---|---|
| Utilities | `core` | No kit dependency, but brings Spring MVC and validation |
| Observability | `logging`, `metrics`, `tracing` | `commons` comes through logging and metrics |
| Safer calls to other services | `resilience`, plus `metrics` for meters | The `resilience → metrics` link is optional |
| CRUD service | `core`, `persistence`, `health`, `logging` | Add your JDBC driver and `spring.datasource.url` |
| Event-driven service | `messaging`, `event-sourcing`, `persistence` | Add `spring-kafka` or `spring-rabbit` |
| API documentation | `docs`, plus `grpc` or `graphql` | `grpc` has no kit dependency |
| Durable workflows | `temporal` | No kit dependency; brings Temporal's Spring Boot starter and gRPC |
| Everything behind one object | `starter` | 23 modules; add `batch` if you run jobs, `temporal` for durable workflows |

For example, metrics plus resilience:

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>com.adhar.kit</groupId>
            <artifactId>adhar-kit-bom</artifactId>
            <version>0.1.0</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>

<dependencies>
    <dependency>
        <groupId>com.adhar.kit</groupId>
        <artifactId>adhar-kit-metrics</artifactId>
    </dependency>
    <dependency>
        <groupId>com.adhar.kit</groupId>
        <artifactId>adhar-kit-resilience</artifactId>
    </dependency>
</dependencies>
```

**Check:** `mvn dependency:tree -Dincludes=com.adhar.kit` lists the kit artifacts you got. Optional links show up only if you added both ends.

Without the starter, you call each module's facade directly, such as `MetricsFacade.getInstance()` or `CacheFacade.getCache("users")`. You get no `AdharFacade`, no shortcuts and no `/actuator/adhar`. The module auto-configurations still run on Spring Boot.

## Build-time selection versus runtime switches

- **The classpath** decides which modules exist. Leave a module out to drop its jar and its third-party libraries.
- **`adhar.kit.modules.<id>`** decides which `AdharFacade` getters work. A closed getter throws `IllegalStateException` naming the setting, and its facade is never built.
- **`adhar.<module>.enabled`** decides whether a module's Spring auto-configuration runs.

So a starter-based service with `adhar.kit.modules.ai: false` still ships the AI jar. Its auto-configuration still runs unless you also set `adhar.ai.enabled: false`. See [Concepts](/adhar-kit/concepts#3-two-switches-the-facade-gate-and-the-module).

## Next steps

- [Concepts](/adhar-kit/concepts): the facade, gate and switch ideas every module page uses.
- [Quick Start](/adhar-kit/quickstart): the starter, BOM and parent in a working service.
- [Framework Support](/adhar-kit/frameworks): which module facades work outside Spring Boot.
- [Building & Contributing](/adhar-kit/build): the rules a module follows, and how to add one.
