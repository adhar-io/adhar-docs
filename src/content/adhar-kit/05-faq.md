---
title: "FAQ"
section: "Get Started"
order: 6
path: "/adhar-kit/faq"
---

# FAQ

Short answers to common questions, grouped by when you are likely to ask them. Each answer links to the page with more detail. If something is already broken, start at [Troubleshooting](#troubleshooting).

## Getting started

### Is Adhar Kit tied to Spring Boot?

`AdharFacade` itself is a plain class, and the starter has adapters for Quarkus, Micronaut, Helidon and Vert.x. But only Spring Boot gets the whole kit. The module auto-configurations, the banner, `/actuator/adhar` and the resilience annotations work only on Spring Boot. The `adhar.kit.modules.*` switches, metrics, tracing and circuit breakers work on every runtime. The starter also brings Spring Boot onto every classpath. See [Framework Support](/adhar-kit/frameworks) for what works elsewhere.

### Do I have to use the whole kit?

No. You can cut it down in two ways:

- **When you build:** import `adhar-kit-bom` and add only the modules you want. Most modules depend only on `adhar-kit-commons`, so `adhar-kit-metrics` alone works. See [Picking only what you need](/adhar-kit/modules/overview#picking-only-what-you-need).
- **When it runs:** with the starter, `adhar.kit.modules.<id>` decides which `AdharFacade` getters work. `adhar.<module>.enabled: false` turns off a module's own auto-configuration.

### What Java, Maven and framework versions do I need?

Java 25 or later, because the jars are built for Java 25. Maven 3.8 or later. `adhar-kit-parent` checks both. On the framework side: Spring Boot 4.2 or later, or Quarkus 4.0 or later. See [Framework Support](/adhar-kit/frameworks#at-a-glance) for the others.

### Which artifact do I start from?

| Artifact | Gives you |
|---|---|
| `adhar-kit-starter` | `AdharFacade`, 23 modules, the framework adapters |
| `adhar-kit-bom` | Versions for every kit module and the third-party libraries, including the Spring Boot and Spring Cloud BOMs |
| `adhar-kit-parent` | Spring Boot parent, Java 25, the Enforcer and the 80% coverage rule, which applies to your service too |

The [Quick Start](/adhar-kit/quickstart#choose-how-to-depend-on-the-kit) compares them.

### Is there a Gradle setup?

The kit builds with Maven and documents only Maven. The jars are ordinary Maven artifacts, so Gradle can use them: add `platform("com.adhar.kit:adhar-kit-bom:0.1.0")`, then the modules. You do not get `adhar-kit-parent`, so set the Java 25 toolchain and any coverage rules yourself.

### How does it relate to the Adhar Platform?

The kit is a library inside your application. The [Adhar Platform](/docs) is the infrastructure. You can use either without the other. The platform's Spring Boot templates use `adhar-kit-parent` and `adhar-kit-starter`, so a new service from a template starts with the kit.

## Frameworks and portability

### How does the kit know which framework it is on?

Each runtime declares itself when it hands you the facade: Spring Boot through a run listener, Quarkus and Helidon MP through the CDI producer, Micronaut through its factory, Helidon SE and Vert.x through their bootstraps. Until something declares, `FrameworkDetector` looks for Quarkus, Micronaut and Helidon classes, then for a Vert.x context thread. Spring Boot jars alone do not count, because the starter puts them on every classpath. `adhar.currentFramework()` returns `SPRING_BOOT`, `QUARKUS`, `MICRONAUT`, `HELIDON`, `VERTX` or `OTHER`. See [Framework Support](/adhar-kit/frameworks#how-the-runtime-is-detected).

### Can I use the facade without a DI container?

Yes. `AdharFacade.getInstance()` returns the single instance for the process. The first call creates it, with the module switches read from system properties, environment variables and MicroProfile Config. A module nobody switches off is on. Every framework adapter returns that same instance. To switch modules off, pass an `AdharModuleAccess` to the first call: `AdharFacade.getInstance(AdharModuleAccess.of(Map.of("ai", false)))`.

### How do I move a service to another framework?

The `AdharFacade` calls stay the same. What changes is the startup code, the build and the framework-specific code. First check the [support table](/adhar-kit/frameworks#what-works-outside-spring-boot) for the new runtime. For the simple annotation changes, [Rewrite](/adhar-kit/modules/rewrite) has `SpringToQuarkus` and `SpringToMicronaut` recipes, and `quarkus-latest` moves a Quarkus 3 app to Quarkus 4.

### Does it work with GraalVM native image?

Not yet. The kit ships no GraalVM reachability metadata or Spring AOT runtime hints. Its build does not compile a native image. The facades also load adapters by name at runtime (`Class.forName`). Test a native build of your service before you rely on it.

## Usage

### What does the facade cost at runtime?

Very little. The shortcuts are thin wrappers: `traced(name, op)` is a Micrometer timer around a span. You pay for the library work underneath, not for the facade. Each module's facade is built once, on first use, behind a `volatile` field. After that, a call is a field read plus the gate check. A module you never call is never built.

### Should I use annotations or facade calls?

Both run the same module code, so pick what reads better. Annotations work through Spring AOP proxies, so **a method that calls another annotated method on the same object skips the annotation**. Use annotations when the job covers a whole method. Use facade calls for part of a method, a name computed at runtime, or something that runs only sometimes.

## Production

### How do I turn modules on and off?

There are two switches. See [Concepts](/adhar-kit/concepts#3-two-switches-the-facade-gate-and-the-module).

```yaml
adhar:
  kit:
    modules:
      ai: true          # facade gate: adhar.getAi() works
  dapr:
    enabled: false      # module switch: the Dapr module's Spring setup does not run
```

- `adhar.kit.modules.<id>` opens or closes an `AdharFacade` getter. On by default: logging, metrics, tracing, resilience, security, persistence, cache, messaging, config, health, docs. Off: ai, analytics, kubernetes, dapr, grpc, graphql, batch, notification, event-sourcing, perf-profiler, rewrite.
- `adhar.<module>.enabled` turns the module's Spring auto-configuration on or off. It is on when missing, and the facade gate does not affect it.

Both are read at startup and stay fixed while the process runs.

### How do I see which modules are on?

The startup banner lists the runtime and the facade gates. With Spring Boot Actuator and `management.endpoints.web.exposure.include: health,adhar`:

```text
GET /actuator/adhar          # version, counts and every gate's state
GET /actuator/adhar/{id}     # one module, e.g. /actuator/adhar/cache
```

The endpoint reads the same `AdharModuleAccess` that the facade uses. It does not show `adhar.<module>.enabled`; Spring Boot's `/actuator/conditions` does.

### Which setting wins?

1. `adhar.kit.enabled`: the starter's banner, registry and gates. On when missing.
2. `adhar.kit.modules.<id>`: the facade gate.
3. `adhar.<module>.enabled`: the module's auto-configuration.
4. `adhar.<module>.*`: the module's settings.
5. The framework's own order of config sources.

Separately, `adhar-kit-config`'s `ConfigFacade` merges its `ConfigSource`s by priority. Higher wins, and the default is `100`. See [Concepts](/adhar-kit/concepts#6-configuration-precedence).

### Can I replace a module's implementation?

Yes. Mock `AdharFacade`, replace one module's facade with its setter (`adhar.setMetrics(stub)`), or register an `AdharFacadeCustomizer`: a Spring bean, or a `ServiceLoader` provider elsewhere. `AdharFacade.resetForTesting()` clears the instance between tests. Never call it in production.

## Troubleshooting

### `IllegalStateException: Adhar Kit module 'X' is disabled`

The facade gate is closed. Set `adhar.kit.modules.X: true`. Eleven modules are off by default.

### Every request returns 403

`adhar-kit-security` requires a login on every path except `/actuator/health` and `/actuator/info`. With no JWT issuer set, nobody can log in. Set `adhar.security.jwt.issuer-uri` or `adhar.security.jwt.jwk-set-uri`, or list public paths in `adhar.security.authorization.permit-all`.

### The startup banner never appears

Either `adhar.kit.enabled` is `false`, or `adhar-kit-starter` is not on the runtime classpath (check for `provided` or `test` scope). The banner comes from `AdharKitAutoConfiguration`.

### `/actuator/adhar` returns 404

Spring Boot Actuator is not on the classpath (the starter declares it optional), or `adhar` is missing from `management.endpoints.web.exposure.include`.

### `resilient(...)` ignores my `resilience4j.circuitbreaker.*` settings

The facade found no `CircuitBreakerRegistry` bean, so it uses Resilience4j's defaults (50% failure rate over 100 calls, 60 s open). On Spring Boot, `adhar.resilience.enabled` is probably `false`; elsewhere, the container has no registry bean. Turn the module back on, or define the bean.

### `getBatch()` says `adhar-kit-batch is not on the classpath`

The starter declares `adhar-kit-batch` optional. Add `com.adhar.kit:adhar-kit-batch` to the service that runs jobs.

### Compilation fails with `class file has wrong version 69.0`

Your JDK is older than 25. Switch to JDK 25 or later; the kit does not work below Java 25.

### `mvn verify` fails on coverage

`adhar-kit-parent` requires 80% instruction coverage per module at `verify`. This applies in the kit and in services that use the parent. Add tests. While you work, `-Djacoco.skip=true` skips the check. See [Building & Contributing](/adhar-kit/build#coverage).

### Integration tests hang or fail to start

TestContainers needs a running Docker daemon. A test that hangs fails after five minutes, the default JUnit timeout set by `adhar-kit-parent`.

## See also

- [Concepts](/adhar-kit/concepts): the ideas behind most answers here.
- [Framework Support](/adhar-kit/frameworks): setup and support per runtime.
- [Modules Overview](/adhar-kit/modules/overview): every module and its gate id.
- [GitHub](https://github.com/adhar-io/adhar-kit): issues and contributions.
