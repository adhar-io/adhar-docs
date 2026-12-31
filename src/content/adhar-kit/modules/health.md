---
title: "Health"
section: "Modules"
order: 18
path: "/adhar-kit/modules/health"
---

# Health

Kubernetes asks each pod two questions: "are you alive?" (*liveness*) and "can you take traffic?" (*readiness*). `adhar-kit-health` lets you answer them from the state of your real dependencies, not just "the JVM is running". You write small checks called *indicators*. A `HealthRegistry` runs them in parallel with a timeout, caches the results, combines them into groups such as `readiness` and `liveness`, and records each change so you can spot a check that keeps flipping. It also has a readiness gate that stops traffic before shutdown.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-health` (package `com.adhar.kit.health`) |
| Module toggle | `adhar.kit.modules.health`, default `true`. It gates `adhar.getHealth()` |
| Module switch | `adhar.health.enabled`, default `true`. It gates `AdharHealthAutoConfiguration` |
| Facade | `HealthFacade` (`adhar.getHealth()`). On Spring Boot, inject `HealthRegistry` or `HealthService` instead (see [Limits](#limits)) |
| Required dependencies | `adhar-kit-commons` |
| Optional dependencies | Spring Boot (Actuator, Web MVC for the SSE stream), Quarkus SmallRye Health, Micronaut Management, and the clients for the Redis, Kafka, MongoDB, Elasticsearch and gRPC indicators |
| Frameworks | Spring Boot is auto-configured. Quarkus and Micronaut have `QuarkusHealthIntegration` / `MicronautHealthIntegration` helpers you call from a producer. On Helidon and Vert.x, `HealthFacade` looks for an adapter, but those adapters are left out of the published jar, so it logs a warning and uses the registry-backed default |

## Quick start

**1. Add the module.**

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-health</artifactId>
    <version>0.1.0</version>
</dependency>
```

**2. Point the Actuator probes at the kit's groups, in `application.yaml`.** The module has **no `/health` endpoint of its own**, so you bridge its groups into Actuator (step 4).

```yaml
management:
  endpoint:
    health:
      probes:
        enabled: true                                   # /actuator/health/readiness and /liveness
      group:
        readiness:
          include: readinessState,adharReadiness        # adharReadiness is the bean in step 4
        liveness:
          include: livenessState,adharLiveness
adhar:
  health:
    cache:
      ttl: 10000           # ms; probes within this time reuse the last result
    memory:
      threshold: 0.90      # the memory check reports DOWN above 90% heap use
```

**3. Write an indicator.**

```java
import com.adhar.kit.health.indicator.AdharHealthIndicator;
import com.adhar.kit.health.model.Health;
import org.springframework.stereotype.Component;

@Component
public class PaymentGatewayHealth implements AdharHealthIndicator {

    private final PaymentGatewayClient client;

    public PaymentGatewayHealth(PaymentGatewayClient client) {
        this.client = client;
    }

    @Override
    public Health check() {
        // Use a client-side timeout: the registry stops waiting but does not cancel this call.
        return client.ping()
                ? Health.up().withDetail("endpoint", client.endpoint()).build()
                : Health.down().withDetail("gateway", "unavailable").build();
    }

    @Override
    public String getName() {
        return "payment-gateway";
    }
}
```

**4. Put it in the readiness group and expose both groups.** Declaring an indicator as a bean puts it in the `default` group, which no probe reads. Registering the same name again replaces its entry, groups included.

```java
import com.adhar.kit.health.registry.HealthRegistry;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.boot.health.contributor.Status;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class HealthProbes {

    @Bean
    public HealthIndicator adharReadiness(HealthRegistry registry, PaymentGatewayHealth gateway) {
        registry.register(gateway, HealthRegistry.READINESS_GROUP);   // move it from "default" to "readiness"
        return () -> toActuator(registry.checkGroup(HealthRegistry.READINESS_GROUP).getStatus());
    }

    @Bean
    public HealthIndicator adharLiveness(HealthRegistry registry) {
        return () -> toActuator(registry.checkGroup(HealthRegistry.LIVENESS_GROUP).getStatus());
    }

    private static Health toActuator(com.adhar.kit.health.model.Health.Status status) {
        return Health.status(new Status(status.name())).build();
    }
}
```

> **Check:** `curl localhost:8080/actuator/health/readiness` returns `UP`. Make `ping()` fail and, after the cache TTL, it returns `DOWN`.

> **Warning:** keep dependency checks out of `liveness`. A failing liveness probe restarts the pod, so a shared database outage would restart every pod at once. A pod that fails readiness only stops getting traffic, keeps running, and comes back when the dependency recovers. That is why the memory check is non-critical in `liveness`.

An exception thrown from `check()` becomes `Health.down(e)` for that indicator. The `Health` builders are `up()`, `down()`, `down(exception)`, `outOfService()` and `unknown()`, each followed by `withDetail` / `withDetails` and `build()`.

## How it works

An *indicator* is one named check that returns a `Health`. The registry holds every indicator, each with a criticality, an optional weight and a set of groups. A group check runs only that group's indicators.

```diagram
nkb-health-groups
```

**Combining results.** By default a group takes the worst status of its *critical* indicators: `DOWN` > `OUT_OF_SERVICE` > `UNKNOWN` > `UP`. An empty group is `UP`. A non-critical indicator still runs and shows in `components`. When it is not `UP`, its name goes into the `degraded` detail, but it never changes the group status.

**Weighted mode.** If any selected indicator has a weight above 0, the group computes a score: Σ(weight × value) / Σ(weight), where `UP` = 1.0, `UNKNOWN` and `OUT_OF_SERVICE` = 0.5 and `DOWN` = 0. A score at or above `up-threshold` is `UP`. A score at or below `down-threshold` is `DOWN`. Anything between is `OUT_OF_SERVICE`. Unweighted critical indicators are then folded in with worst-of. The score shows in the `weightedScore` detail.

> **Note:** with the defaults (`1.0` / `0.0`), one weighted indicator below `UP` makes the group `OUT_OF_SERVICE`, but the group is `DOWN` only when every weighted indicator is `DOWN`. Raise `down-threshold` to fail earlier.

### What is registered for you

| Indicator | Registered when | Group(s) | Critical |
|---|---|---|---|
| Your `AdharHealthIndicator` beans | Always | `default` | Yes |
| `ReadinessStateManager` (`readinessGate`) | `readiness-gate.enabled` (default `true`) | `readiness` | Yes |
| `MemoryHealthIndicator` (`memory`) | `memory.enabled` (default `true`) | `default`, `liveness` | No |
| `CertificateExpiryHealthIndicator` (`certificate`) | `certificate.enabled` and a `keystore-path` or `host` is set | `default` | Yes |
| `CircuitBreakerHealthIndicator` | A `CircuitBreakerStateProvider` bean exists. One is wired for you when a Resilience4j `CircuitBreakerRegistry` bean exists | `default` | Yes |
| `DatabaseHealthIndicator`, `RedisHealthIndicator`, `KafkaHealthIndicator`, `MongoHealthIndicator`, `ElasticsearchHealthIndicator`, `GrpcHealthIndicator`, `DiskSpaceHealthIndicator`, `ThreadPoolHealthIndicator` | Never. Create and register them yourself | — | — |

So out of the box, `readiness` holds only the gate, and `liveness` holds only the non-critical memory check. Both stay `UP` whatever your dependencies do, until you add indicators to them. The only HTTP endpoint is the change stream (Server-Sent Events) at `adhar.health.events.sse-path`.

**Running checks.**

- **In parallel.** Each check sends one task per selected indicator to a thread pool with no size limit. Your `check()` must be thread-safe.
- **Timeouts.** An indicator that runs past the timeout is recorded as `DOWN` with `Health check timeout`. The task is not cancelled and keeps its thread. Set a timeout inside each client.
- **Caching.** Each group's result is cached for `cache.ttl`. A cache hit runs no indicators and records no changes. Any `register`, `unregister`, `setWeight` or threshold change clears the cache.
- **Listeners** run on the probing thread. A listener that throws is logged at WARN and ignored.
- **Shutdown.** The registry bean's `shutdown()` stops its thread pool with a 5 s grace period. The readiness gate goes not-ready on `ContextClosedEvent`, before the app closes.

## More ways to use it

### Built-in indicators and weights

Add the built-in indicators to the same registry. A weight above 0 turns on weighted mode for that group. This replaces the `adharReadiness` bean from the quick start:

```java
import com.adhar.kit.health.config.AdharHealthProperties;
import com.adhar.kit.health.indicator.DatabaseHealthIndicator;
import javax.sql.DataSource;

@Bean
public HealthIndicator adharReadiness(HealthRegistry registry, AdharHealthProperties properties,
                                      DataSource dataSource, PaymentGatewayHealth gateway) {
    registry.register(new DatabaseHealthIndicator(dataSource, properties.getDatabase()),
            true, 2.0, HealthRegistry.READINESS_GROUP);                // critical, weight 2
    registry.register(gateway, true, 1.0, HealthRegistry.READINESS_GROUP);   // critical, weight 1
    return () -> toActuator(registry.checkGroup(HealthRegistry.READINESS_GROUP).getStatus());
}
```

`register(indicator, groups...)` registers as critical with weight 0. Re-registering an indicator resets its weight; use `setWeight(name, w)` afterwards, or the `register(indicator, critical, weight, groups...)` form.

### React to changes

```java
registry.configureFlapping(3, 120_000L);    // 3 changes within 2 minutes = flapping
registry.addTransitionListener(t -> {
    if (registry.isFlapping(t.indicator())) {
        alerts.page("Health flapping: " + t.indicator() + " " + t.from() + " -> " + t.to());
    }
});
```

Changes are also published as Spring application events (`HealthTransitionApplicationEvent`) and streamed as `health-transition` SSE events.

### Registry API

| Method | Purpose |
|---|---|
| `register(indicator[, critical[, weight]], groups...)` | Adds an indicator. No groups means `default` |
| `unregister(name)`, `setWeight(name, w)`, `setWeightedThresholds(up, down)` | Change membership and scoring |
| `checkHealth([timeoutMillis])`, `checkGroup(group[, timeoutMillis])` | Run checks. The default timeout is 5000 ms |
| `setCacheTtlMillis`, `invalidateCache()` | Result cache control |
| `addTransitionListener`, `getHistory()`, `isFlapping(name)`, `configureFlapping(threshold, windowMillis)` | Changes over time |
| `getIndicators()`, `getGroups(name)`, `isCritical(name)`, `shutdown()` | Inspection and shutdown |

Group constants: `DEFAULT_GROUP`, `LIVENESS_GROUP`, `READINESS_GROUP`, `STARTUP_GROUP`. The readiness gate (`ReadinessStateManager`) has `markReady()`, `markNotReady(reason)`, `isReady()` and `getReason()`. When not ready it reports `OUT_OF_SERVICE` with the reason.

## Configuration

All keys are under `adhar.health`.

| Property | Type | Default | What it does |
|---|---|---|---|
| `enabled` | boolean | `true` | Turns the auto-configuration on or off |
| `cache.enabled` | boolean | `true` | Caches group results |
| `cache.ttl` | long (ms) | `10000` | How long a result is reused. `0` turns caching off |
| `memory.enabled` | boolean | `true` | Registers the memory indicator |
| `memory.threshold` | double | `0.90` | Share of heap in use at which it reports `DOWN` |
| `certificate.enabled` | boolean | `false` | Registers the certificate-expiry indicator |
| `certificate.keystore-path` / `keystore-password` / `keystore-type` | String | — / — / `PKCS12` | Keystore to read the certificate from |
| `certificate.host` / `certificate.port` | String / int | — / `443` | TLS address to read the certificate from |
| `certificate.warning-days` | int | `30` | Reports `DOWN` when the certificate expires within this many days |
| `readiness-gate.enabled` | boolean | `true` | Registers the readiness gate |
| `readiness-gate.initially-ready` | boolean | `false` | Starts ready. Otherwise the gate opens on `ContextRefreshedEvent` |
| `readiness-gate.shutdown-hook` | boolean | `true` | Marks the gate not-ready from a JVM shutdown hook |
| `history.capacity` | int | `100` | Changes kept, shared by all indicators |
| `history.flapping-threshold` | int | `5` | Changes within the window that count as flapping |
| `history.flapping-window` | long (ms) | `60000` | Flapping window |
| `weighted.up-threshold` / `weighted.down-threshold` | double | `1.0` / `0.0` | Weighted-mode thresholds |
| `weighted.weights.<name>` | Map | empty | Weight per indicator. Any value above 0 turns on weighted mode for its groups |
| `circuit-breaker.enabled` | boolean | `true` | Registers the circuit-breaker indicator |
| `circuit-breaker.treat-half-open-as-degraded` | boolean | `true` | Reports `OUT_OF_SERVICE` for a half-open breaker. An open breaker is always `DOWN` |
| `events.enabled` | boolean | `true` | Publishes changes as Spring application events |
| `events.sse-enabled` | boolean | `true` | Exposes the SSE stream (needs Spring Web MVC) |
| `events.sse-path` | String | `/health/events` | SSE path |
| `events.sse-timeout` | long (ms) | `0` | SSE timeout. `0` uses the server default |
| `thread-pool.queue-usage-threshold` | double | `0.90` | Used by `ThreadPoolHealthIndicator` when you register it |
| `database.timeout` / `database.validation-query` | long / String | `5000` / `SELECT 1` | Used by `DatabaseHealthIndicator` when you register it |
| `redis.timeout`, `kafka.timeout`, `mongo.timeout`, `elasticsearch.timeout`, `grpc.timeout` | long (ms) | `3000`, `5000`, `3000`, `3000`, `3000` | Used by those indicators when you register them |

These keys are accepted but **nothing reads them**: `endpoint`, `liveness-endpoint`, `readiness-endpoint`, `show-details`, `show-components`, `custom.*` and the per-client `*.enabled` flags.

## Limits

- **`HealthFacade` uses its own registry on every runtime.** It creates a `RegistryHealthService` over a new, empty `HealthRegistry`. Checks you add through `adhar.getHealth().registerReadinessCheck(...)` do not appear in the auto-configured registry, and your indicator beans do not appear in the facade. On Spring Boot, inject `HealthRegistry` or the `HealthService` bean (a `RegistryHealthService` over the shared registry).
- The facade's `registerHealthCheck` / `registerLivenessCheck` / `registerReadinessCheck` take a `Supplier<HealthService.HealthStatus>` (`UP`, `DOWN`, `UNKNOWN`).
- `@HealthIndicator(name, enabled, priority, timeout)` is only a label. None of its attributes are read: the name comes from `getName()`, and indicators are found by bean type.
- History is one bounded list for all indicators. A noisy indicator can push out another's changes. Raise `history.capacity` if you have many indicators.
- The certificate indicator is critical in `default` and reports `DOWN` inside the warning window, not only after expiry.

## Next steps

- [Metrics](/adhar-kit/modules/metrics) and [Tracing](/adhar-kit/modules/tracing): the rest of the observability stack.
- [Resilience](/adhar-kit/modules/resilience): the breakers `CircuitBreakerHealthIndicator` reports on.
- [Kubernetes](/adhar-kit/modules/kubernetes): its own readiness gate and graceful-shutdown drain.
- [Production](/docs/operations/production): probe configuration in practice.
