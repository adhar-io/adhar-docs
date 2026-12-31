---
title: "Building & Contributing"
section: "Get Started"
order: 5
path: "/adhar-kit/build"
---

# Building & Contributing

Build Adhar Kit from source when you want to try a fix that is not released yet, run the tests against a change, or add a module. The kit is a Maven *reactor*: one build over many modules, 30 artifacts in all, on Java 25. This page gives the real commands and the rules the build checks.

## At a glance

| | |
|---|---|
| Repository | [github.com/adhar-io/adhar-kit](https://github.com/adhar-io/adhar-kit) |
| Tools | JDK 25+ and Maven 3.8+ (checked by the build); `./mvnw` downloads Maven 3.9.11 |
| Default build flags | `.mvn/maven.config` sets `-T 2C`, so modules build in parallel |
| Build cache | Maven Build Cache Extension, from `.mvn/extensions.xml` |
| Tests | JUnit 5, AssertJ, Mockito; TestContainers for integration tests |
| Coverage rule | 80% instruction coverage per module, checked at `verify` |
| CI | GitHub Actions, JDK 25 (Temurin), `mvn verify -Djacoco.skip=true` |

## What the build checks

```diagram
nka-build-lifecycle
```

## Clone and build

Get the code and install the artifacts into your local Maven repository:

```bash
git clone https://github.com/adhar-io/adhar-kit.git
cd adhar-kit

./mvnw clean install                           # build, test, coverage check, install to ~/.m2 (about 5 minutes on a 12-core laptop)
./mvnw install -Pfast                          # unit tests only: no container tests, no *IT, no coverage check (about 1.5 minutes)
./mvnw install -DskipTests -Djacoco.skip=true  # fastest way to installed artifacts
```

**Check:** `ls ~/.m2/repository/com/adhar/kit/` lists `adhar-kit-starter`, `adhar-kit-bom` and the other artifacts at `0.1.0`. A service can now use them, as in the [Quick Start](/adhar-kit/quickstart).

The first build downloads a lot: the Spring Boot 4.2, Quarkus 4 and Micronaut platform BOMs, Helidon, Vert.x, OpenTelemetry, gRPC and the AWS and Google Cloud SDKs.

> **Note:** A module that imports both Spring Boot's and Quarkus's BOMs must import `spring-boot-dependencies` first. Maven takes the first imported BOM that names a library. With Quarkus first, Spring Framework and Micrometer fall back to the older, vulnerable versions Quarkus manages. The cache, health, metrics, resilience, starter, logging and tracing modules all follow this order. `quarkus.version` is set once, in `adhar-kit-parent`.

While you work on one module, build only that module and what it needs:

```bash
./mvnw install -pl :adhar-kit-metrics -am      # module + the modules it depends on
./mvnw compile -pl adhar-kit-persistence -am   # compile only
```

> **Note:** After you change `adhar-kit-commons`, always build with `-am` ("also make"). Most modules depend on it. Without `-am`, Maven uses the old copy in `~/.m2`.

## The reactor layout

The root `pom.xml` (`com.adhar.kit:adhar-kit:0.1.0`) lists the modules but is not their parent. Every module inherits `adhar-kit-parent`. That parent inherits `spring-boot-starter-parent` and holds the Java version, plugin settings, Enforcer rules and the coverage rule. Plugins that Spring Boot already manages (compiler, Surefire, Failsafe, Enforcer, source, Javadoc, deploy) take Boot's versions; the parent versions only the rest, such as JaCoCo and the release and GPG plugins.

```text
adhar-kit/                     reactor root: <modules> list, release and coverage profiles
├── adhar-kit-bom/             versions for every kit artifact and the third-party stack
├── adhar-kit-parent/          build parent: Java 25, plugins, Enforcer, JaCoCo
├── adhar-kit-commons/         framework detection, AdharCloudEvent, DDD, context
├── adhar-kit-core/            CoreFacade utilities; no kit dependency
├── adhar-kit-config/ … adhar-kit-persistence/
│                              foundation: config, logging, metrics, tracing,
│                              cache, resilience, health, persistence
├── adhar-kit-messaging/ … adhar-kit-docs/
│                              integration: messaging, grpc, graphql, notification, docs
├── adhar-kit-security/ … adhar-kit-perf-profiler/
│                              security, event-sourcing, analytics, batch, temporal,
│                              ai, dapr, kubernetes, perf-profiler
├── adhar-kit-starter/         AdharFacade and the framework adapters
├── adhar-kit-test-commons/    TestContainers helpers, batch and Temporal test support
├── adhar-kit-rewrite/         OpenRewrite recipes
└── adhar-kit-maven-plugin/    the adhar: Maven goals
```

`adhar-kit-bom` and `adhar-kit-parent` come first in `<modules>`, because every other module needs them.

## Running tests

| Kind | Class names | Plugin | Phase |
|---|---|---|---|
| Unit | `*Test`, `*Tests` | Surefire | `test` |
| Integration | `*IT`, `IT*`, `*ITCase` | Failsafe, in modules that declare it | `integration-test`, `verify` |

```bash
./mvnw test                                         # unit tests, all modules
./mvnw test -pl adhar-kit-cache                     # one module
./mvnw test -pl adhar-kit-cache -Dtest=CacheFacadeTest   # one class
./mvnw verify                                       # tests + coverage check
./mvnw install -Pfast                               # the quick loop while you work
```

- Surefire runs with `-Xmx1024m` and `junit.jupiter.execution.timeout.default = 5 m`. A test that hangs fails its module instead of blocking the build.
- Test methods do not run at the same time, because facades, log capture and meter registries are shared by the whole process. Speed comes from building modules in parallel and from running test classes in separate JVMs: `surefire.forkCount` is 1 per module and 4 in `adhar-kit-batch`. Override it with `-Dsurefire.forkCount=N`.
- **`-Pfast`** is for the loop while you work. It skips the container tests, the `*IT` classes and the coverage check. Name a TestContainers test class `*TestContainerTest` so that `-Pfast` leaves it out. The full build is still what CI runs.
- Run one Maven build at a time in a checkout. A second build's `clean` deletes the first one's `target/` directory.
- Integration tests use TestContainers and need a running Docker daemon.

### Coverage

`adhar-kit-parent` adds JaCoCo (a coverage tool) to every module: `prepare-agent`, a `report` at `test`, and a `check` at `verify`. The rule is `BUNDLE` scope, `INSTRUCTION` counter, minimum `${jacoco.minimum.coverage}` = `0.80`.

The check skips code it would measure badly: `**/annotation/**`, `*Properties`, `*AutoConfiguration`, `*Constants`, the `quarkus`, `micronaut`, `helidon` and `vertx` adapter packages, and models generated by `adhar:openapi` (`**/api/v?/model/**`, `**/api/v??/model/**` and the same under `client`).

```bash
./mvnw clean verify                    # per-module report and check
open adhar-kit-cache/target/site/jacoco/index.html
./mvnw verify -Djacoco.skip=true       # skip coverage, as CI does
```

## Module conventions

- **Package:** `com.adhar.kit.<module>.*` for new code. (`adhar-kit-cache` and `adhar-kit-logging` still use `com.adhar.adharkit.*`.)
- **One facade:** `<Name>Facade` is the module's public API. It works through `getInstance()` and through dependency injection.
- **Auto-configuration:** a `<Name>AutoConfiguration` with `@ConditionalOnProperty(prefix = "adhar.<name>", name = "enabled", matchIfMissing = true)`, listed in `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`.
- **Properties:** `<Name>Properties` with `@ConfigurationProperties(prefix = "adhar.<name>")`.
- **Optional framework dependencies:** anything framework-specific is `<optional>true</optional>`.
- **Events:** use `AdharCloudEvent` from `adhar-kit-commons`.
- **Style:** Java 25 idioms, Lombok `@Slf4j`, JavaDoc with `@author` and `@since` on public classes, no emoji in source.

### Adding a module

Steps 7 to 11 make the module reachable. If you skip one, the module still builds, but nothing can use it. A module that stays out of the starter, as `adhar-kit-temporal` does, skips steps 9 to 11.

1. Create `adhar-kit-<name>/`.
2. Add a `pom.xml` whose parent is `adhar-kit-parent`.
3. Create `com.adhar.kit.<name>.<Name>Facade`.
4. Create `<Name>AutoConfiguration` with `@AutoConfiguration`.
5. Create `<Name>Properties` with `@ConfigurationProperties(prefix = "adhar.<name>")`.
6. List the auto-configuration in `AutoConfiguration.imports`.
7. Add the module to the root `pom.xml` `<modules>`.
8. Add it to `adhar-kit-bom` dependency management.
9. Add it to `adhar-kit-starter`'s dependencies.
10. Add a `MOD_<NAME>` id and a gated, lazy getter (and setter) to `AdharFacade`.
11. Add the switch to `AdharKitProperties.Modules`, and the id to all three lists in `AdharKitAutoConfiguration`: the banner, `buildModuleAccess` and the module registry.
12. Write the module `README.md`.
13. Write tests that reach at least 80% instruction coverage.
14. Add a `CHANGELOG.md` entry.

## Contributing a change

Work on a branch, run what CI runs, then push:

```bash
git checkout -b feat/outbox-batch-publish main
./mvnw verify -Djacoco.skip=true --no-transfer-progress   # what CI runs
./mvnw verify -pl adhar-kit-persistence -am               # the coverage check for your module
git commit -m "feat(persistence): batch outbox publication by aggregate id"
git push -u origin feat/outbox-batch-publish
```

- Commit messages follow conventional commits: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`. The scope is the module name without `adhar-kit-`.
- Add an entry under `[Unreleased]` in `CHANGELOG.md` (Keep a Changelog format).
- CI runs on every push to `main` or `develop` and on every pull request to `main`. When it fails, it uploads the Surefire reports.

## Releases

Versions follow Semantic Versioning. There are two ways to release:

- **GitHub Actions:** the `release.yml` workflow (`workflow_dispatch`) takes `releaseVersion` and `nextVersion`. It sets the version with `versions:set`, runs `mvn verify -Djacoco.skip=true`, and deploys with `mvn deploy -Prelease -DskipTests`. Then it tags `v<releaseVersion>` and sets the next development version.
- **Maven Release Plugin:** set up in `adhar-kit-parent` with `autoVersionSubmodules`, tag format `v@{project.version}` and the `release` profile.

The root POM's `release` profile adds source and Javadoc JARs, GPG signing and the Sonatype Central publishing plugin. `RELEASING.md` in the repository covers GPG keys, `~/.m2/settings.xml` and checks after a release. `CONTRIBUTING.md` is the source for the contribution rules above.

## Next steps

- [Concepts](/adhar-kit/concepts): the facade and switch model a new module plugs into.
- [Modules Overview](/adhar-kit/modules/overview): where a change belongs.
- [Quick Start](/adhar-kit/quickstart): use the artifacts you installed.
- [FAQ](/adhar-kit/faq): build and troubleshooting questions.
