---
title: "Framework Support"
section: "Get Started"
order: 3
path: "/adhar-kit/frameworks"
---

# Framework Support

`AdharFacade` is a plain Java class, so any framework can hand it to your code. `adhar-kit-starter` ships a small integration for Spring Boot, Quarkus, Micronaut, Helidon and Vert.x, plus a plain `getInstance()` for code with no container. On each of them, the facade records metrics, creates spans, runs circuit breakers and reports health. A few features are Spring Boot only; this page lists them.

## At a glance

| Runtime | Minimum | Status | How you get `AdharFacade` |
|---|---|---|---|
| Spring Boot | 4.2 | `status:complete` | Constructor injection; set up for you |
| Quarkus | 4.0 | `status:complete` | `@Inject`, from the starter's CDI producer |
| Micronaut | 5.0 | `status:complete` | `@Inject`, from the starter's factory |
| Helidon MP / SE | 4.5 | `status:complete` | `@Inject` (MP) or `HelidonSeBootstrap.adhar()` (SE) |
| Vert.x | 5.0 | `status:complete` | `VertxAdharFacadeBootstrap.from(vertx)` or `.adhar()` |
| No container | — | `status:complete` | `AdharFacade.getInstance()` |

The kit is built and tested on Spring Boot 4.2.0, Quarkus 4.0.2.1, Micronaut 5.2 (platform 5.2.10), Helidon 4.5.8 and Vert.x 5.2. Quarkus 3, Micronaut 4 and Vert.x 4 are not tested.

For every runtime, a test in the kit's `adhar-kit-it` modules starts it for real. The test checks the facade, `currentFramework()`, metrics, tracing, resilience, health, logging, cache, config, utilities and the module switches.

## How the facade reaches your code

```diagram
nka-framework-adapters
```

The integrations live in `adhar-kit-starter`, in the packages `starter.spring`, `starter.cdi`, `starter.micronaut`, `starter.helidon` and `starter.vertx`. Each framework is an `<optional>true</optional>` dependency. Every integration returns the same single instance for the whole process. So a `static` helper or a `main` method that calls `AdharFacade.getInstance()` gets the same object the container injected.

When a container has its own `MeterRegistry`, `OpenTelemetry` or `CircuitBreakerRegistry` bean, the integration hands it to the facade (`AdharFacadeBindings.bind`). Your metrics and spans then go where the rest of the application's go.

## What works outside Spring Boot

| Feature | What happens |
|---|---|
| `adhar.kit.modules.*` switches | Read from the Micronaut `Environment`, system properties, `ADHAR_KIT_MODULES_<ID>` environment variables and MicroProfile Config (`application.properties`, `microprofile-config.properties`). A module nobody switches off is on. |
| Module auto-configuration, banner, `/actuator/adhar` | None. These are Spring Boot features. |
| `getMetrics()`, `count(...)`, the `traced(...)` timer | Recorded in the container's `MeterRegistry` bean (Quarkus, Helidon MP, Micronaut), else in Micrometer's global registry. |
| `getTracing()`, `traced(...)` | A span through the OpenTelemetry API: the container's `OpenTelemetry` bean, else `GlobalOpenTelemetry`. With neither set up, the span does nothing. |
| `getResilience()`, `resilient(...)`, `safe(...)` | Resilience4j circuit breakers, from the container's `CircuitBreakerRegistry` or with defaults. Failures answered by the fallback still count, so the circuit opens. |
| Persistence, messaging and security shortcuts (`save`, `publish`, `hasPermission`, …) | Throw `No … configured` until you set a delegate, for example `PersistenceFacade.getInstance().setDelegate(...)`. On Spring Boot, each module's auto-configuration sets it for you. |
| `getHealth()`, `isHealthy()` | The registry-backed health service, the same on every runtime. |
| Logging, cache, config, `getUtils()` | Work the same as on Spring Boot. |
| API docs (`adhar-kit-docs`) | Quarkus and Helidon MP: set `mp.openapi.filter=com.adhar.kit.docs.integration.AdharOasFilter`. Micronaut: `MicronautOpenApiIntegration.mergedOpenApiYaml(...)` over the document micronaut-openapi generates. Swagger UI and API groups are Spring Boot only. |

Also Spring Boot only: `AdharFacadeCustomizer` beans, `@ConfigurationProperties` binding with Spring's defaults (on Spring Boot, optional modules such as `ai`, `analytics`, `kubernetes` and `dapr` start off), and the resilience annotations.

### Modules without the starter

`MetricsFacade`, `TracingFacade`, `CircuitBreakerFacade` and `HealthFacade` have one implementation for every runtime: Micrometer, OpenTelemetry, Resilience4j and the health registry. No per-framework adapter is involved, so single modules behave the same way without the starter.

## How the runtime is detected

The starter puts Spring Boot jars on every classpath, so the kit does not treat them as evidence. Instead, each runtime declares itself when it hands you the facade. `FrameworkDetector` decides in this order:

1. **Declared.** The integration that created the facade declares its runtime: a Spring `SpringApplicationRunListener` for any started `SpringApplication`, the CDI producer (Quarkus under ArC, Helidon under Helidon MP), the Micronaut factory, `HelidonSeBootstrap` and `VertxAdharFacadeBootstrap`. The first declaration stands, except that a container framework replaces Vert.x.
2. **Classpath**, only until something declares: Quarkus, then Micronaut, then Helidon. The kit never brings these jars itself, so finding one is evidence.
3. **`VERTX`**, only when the caller is on a Vert.x context thread.
4. **`OTHER`** otherwise. Spring Boot classes alone are not evidence, and neither is `vertx-core` (fabric8 brings it).

Read the result with `adhar.currentFramework()`; `FrameworkDetector.declaredFramework()` shows what was declared.

## Per-framework setup

### Spring Boot

Auto-configuration registers the bean. Inject it in the constructor. See the [Quick Start](/adhar-kit/quickstart) for a full service.

```java
@Service
public class OrderService {
    private final AdharFacade adhar;
    public OrderService(AdharFacade adhar) { this.adhar = adhar; }
}
```

### Quarkus

You need Quarkus 4.0 or later. ArC finds `cdi.CdiAdharFacadeProducer` through the starter jar's `META-INF/beans.xml`.

```java
@ApplicationScoped
public class OrderService {
    @Inject AdharFacade adhar;
}
```

> **Note:** Import `quarkus-bom` before Spring Boot's BOM in `<dependencyManagement>`. Spring Boot pins Jandex 3.3, which breaks the Quarkus 4 build. To move a Quarkus 3 app, use the `quarkus-latest` recipe in [Rewrite](/adhar-kit/modules/rewrite).

### Micronaut

You need Micronaut 5. `micronaut.MicronautAdharFacadeFactory` ships with its bean definitions already generated, so there is nothing to write:

```java
@Singleton
public class OrderService {
    @Inject AdharFacade adhar;
}
```

The factory also reads `adhar.kit.modules.*` from Micronaut's `Environment` before the other sources.

### Helidon MP

The same `cdi.CdiAdharFacadeProducer` serves Helidon MP:

```java
@ApplicationScoped
public class OrderService {
    @Inject AdharFacade adhar;
}
```

An application built on `adhar-kit-parent` also needs `helidon-dependencies` imported and `jakarta.annotation-api` 2.1.1, because Spring Boot's dependency management otherwise wins. An application on Helidon's own parent does not.

### Helidon SE

There is no container. Call the bootstrap once and pass the result around:

```java
public static void main(String[] args) {
    AdharFacade adhar = HelidonSeBootstrap.adhar();
    adhar.logInfo("Starting on {}", adhar.currentFramework());
}
```

To use your own Micrometer registry or OpenTelemetry instance, pass them to `AdharFacadeBindings.bind(...)`.

### Vert.x

`VertxAdharFacadeBootstrap` has three methods:

- `adhar()` returns the single instance.
- `installInto(vertx)` stores it in `vertx.sharedData()`, in the local map `com.adhar.kit.starter.AdharFacade`.
- `from(vertx)` reads it back, and stores it first if needed.

```java
public class OrderVerticle extends AbstractVerticle {
    @Override
    public void start() {
        AdharFacade adhar = VertxAdharFacadeBootstrap.from(vertx);
    }
}
```

### No container

```java
AdharFacade adhar = AdharFacade.getInstance();
```

`getInstance()` creates the instance with the module switches from system properties, environment variables and MicroProfile Config. It also applies each `AdharFacadeCustomizer` registered under `META-INF/services/com.adhar.kit.starter.AdharFacadeCustomizer`.

## Gating modules outside Spring Boot

Set the switches in configuration, for example in Quarkus's `application.properties`:

```properties
adhar.kit.modules.ai=false
adhar.kit.modules.dapr=false
```

Or set them as environment variables, such as `ADHAR_KIT_MODULES_AI=false`. The first source that names a module wins: the Micronaut `Environment`, then system properties, then environment variables, then MicroProfile Config.

To decide in code instead, create the instance yourself before the container asks for it, for example at the top of `main`:

```java
AdharFacade.getInstance(AdharModuleAccess.of(Map.of(
        "ai", false,
        "dapr", false)));
```

Later `getInstance()` calls, including the integrations', return this instance.

## Migrating between frameworks

Calls on `AdharFacade` do not use framework types. So a move to another framework changes the startup code, the build and the framework's own annotations. You still have to rewrite framework-specific code by hand, such as Spring Data repositories or Panache entities. The Spring Boot only features above have no counterpart.

`adhar-kit-rewrite` has OpenRewrite recipes for the simple annotation changes, such as `SpringToQuarkus` and `SpringToMicronaut`, and `quarkus-latest` to move a Quarkus 3 app to 4. See [Rewrite](/adhar-kit/modules/rewrite).

## Next steps

- [Concepts](/adhar-kit/concepts): switches and which setting wins.
- [Quick Start](/adhar-kit/quickstart): a complete service on Spring Boot.
- [Modules Overview](/adhar-kit/modules/overview): what each module adds.
- [FAQ](/adhar-kit/faq): Gradle, native image and other questions.
