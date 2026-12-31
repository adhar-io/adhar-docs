---
title: "Rewrite"
section: "Modules"
order: 35
path: "/adhar-kit/modules/rewrite"
---

# Rewrite

`adhar-kit-rewrite` changes your source code for you. It packages [OpenRewrite](https://docs.openrewrite.org) recipes for code that uses the kit. A **recipe** is a saved, repeatable code change, like a very careful find-and-replace that understands Java. The recipes switch your code to the `AdharFacade` shortcuts, bump kit versions, move you to Spring Boot 4, and do the simple part of a move from Spring to Quarkus or Micronaut. Run them in your Maven build, or from code through `RewriteFacade`.

Use it when an upgrade or a framework move would mean the same small edit in hundreds of files.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-rewrite` (package `com.adhar.kit.rewrite`); included in `adhar-kit-starter` |
| Module toggle | `adhar.kit.modules.rewrite`, default `false`. It gates `adhar.getRewrite()` |
| Module switch | `adhar.rewrite.enabled`, default `true`. It gates `RewriteAutoConfiguration`, which registers the `RewriteFacade` bean |
| Facade | `RewriteFacade` |
| Required dependencies | `rewrite-core`, `rewrite-java`, `adhar-kit-commons` |
| Optional dependencies | `rewrite-maven`, `rewrite-spring`, `rewrite-migrate-java`, `rewrite-testing-frameworks`. They are not brought in automatically, so put the ones your recipes need on your classpath |
| Frameworks | Any. The recipes edit source and POM files |

## Run recipes in your build

Add the OpenRewrite Maven plugin, with `adhar-kit-rewrite` as a plugin dependency, and name the recipes to run:

```xml
<plugin>
    <groupId>org.openrewrite.maven</groupId>
    <artifactId>rewrite-maven-plugin</artifactId>
    <version>6.42.0</version>
    <configuration>
        <activeRecipes>
            <recipe>com.adhar.kit.rewrite.recipe.adhar.UseConvenienceShortcuts</recipe>
        </activeRecipes>
    </configuration>
    <dependencies>
        <dependency>
            <groupId>com.adhar.kit</groupId>
            <artifactId>adhar-kit-rewrite</artifactId>
            <version>0.1.0</version>
        </dependency>
    </dependencies>
</plugin>
```

`6.42.0` is the plugin version the kit's own build uses. For `FullModernization`, or the upstream Java and testing recipes, also add `org.openrewrite.recipe:rewrite-migrate-java` and `org.openrewrite.recipe:rewrite-testing-frameworks` as plugin dependencies.

Preview the changes first, then apply them:

```bash
mvn rewrite:dryRun    # writes target/rewrite/rewrite.patch; changes nothing
mvn rewrite:run       # applies the changes to your sources
```

> **Check:** after `rewrite:dryRun`, `target/rewrite/rewrite.patch` shows each change as a diff.

To pass options to a recipe, declare it in a `rewrite.yml` at the project root. Then activate it by its `name`:

```yaml
---
type: specs.openrewrite.org/v1beta/recipe
name: com.example.BumpAdharKit                    # the name you put in <activeRecipes>
recipeList:
  - com.adhar.kit.rewrite.recipe.adhar.MigrateAdharKitVersion:
      oldVersion: <current-version>
      newVersion: <new-version>
```

## How it works

```diagram
nka-rewrite-paths
```

A recipe is found by its full class name. The module has three kinds:

- **Java recipes:** classes that extend `org.openrewrite.Recipe`. OpenRewrite finds them by name on the classpath.
- **One YAML recipe:** `com.adhar.kit.rewrite.recipe.adhar.FullModernization`, in `META-INF/rewrite/adhar-kit.yml`. OpenRewrite finds it automatically.
- **YAML generators:** classes with a static `getYamlDefinition()` that returns a recipe as YAML text. They are not recipes themselves. To use one, copy its YAML into your project's `rewrite.yml`.

## Recipes

| Recipe | Kind | What it changes |
|---|---|---|
| `com.adhar.kit.rewrite.recipe.adhar.UseConvenienceShortcuts` | Java | Turns getter chains into shortcuts: `getMetrics().increment(…)` → `count(…)`, `getPersistence().save/findById/executeInTransaction(…)` → `save/findById/transactional(…)`, `getMessaging().publish(…)` → `publish(…)`, `getSecurity().hasPermission/hasRole/getCurrentUserId(…)` → the shortcuts, `getDocs()` → `getApiDocs()`, `getCore()` → `getUtils()` |
| `com.adhar.kit.rewrite.recipe.adhar.MigrateAdharKitVersion` | Java, with options | Changes every `com.adhar.kit` dependency, parent, plugin and BOM version, and `<adhar-kit.version>`, from `oldVersion` to `newVersion`. `migrateLegacyPackages=true` also renames `com.adhar.adharkit.*` to `com.adhar.kit.*` |
| `com.adhar.kit.rewrite.recipe.spring.MigrateToSpringBoot4` | Java | Renames `spring-boot-starter-web`, `-aop` and `-oauth2-resource-server` to their Spring Boot 4 names, and moves the `actuate.health` and `test.autoconfigure.web.servlet` packages |
| `com.adhar.kit.rewrite.recipe.cross.SpringToQuarkus` | Java | Changes Spring stereotypes, `@Autowired`, `@Value`, `@Scheduled` and `@EventListener` to CDI and Quarkus types |
| `com.adhar.kit.rewrite.recipe.cross.SpringToMicronaut` | Java | Changes Spring stereotypes, `@Autowired`, `@RestController`, the `@*Mapping` annotations and `@Value` to Micronaut types |
| `com.adhar.kit.rewrite.recipe.adhar.AdoptCloudEvents` | Java | Changes `BaseEvent`/`DomainEvent` to `AdharCloudEvent` under `com.adhar.kit.messaging.event`. That is the wrong package: `AdharCloudEvent` is in `com.adhar.kit.commons.event`. Review its output before you keep it |
| `com.adhar.kit.rewrite.recipe.adhar.FullModernization` | YAML | Runs `UpgradeToJava25`, `MigrateToSpringBoot4`, `JUnit4to5Migration`, `UseConvenienceShortcuts`, `AdoptCloudEvents`, `RemoveUnusedImports` and `AutoFormat`. Needs `rewrite-migrate-java` and `rewrite-testing-frameworks`. Because it runs `AdoptCloudEvents`, it writes the same wrong package: review the event imports before you keep the result |

YAML generators: `SpringToHelidon`, `SpringToVertx` (package `recipe.cross`), `MigrateToHelidon4`, `MigrateToMicronaut4`, `MigrateToQuarkusLatest` and `MigrateToVertx4`.

> **Warning:** Do not set `migrateLegacyPackages=true`. `adhar-kit-cache` and `adhar-kit-logging` still use the `com.adhar.adharkit` packages, so renaming your imports breaks them.

### Move a Quarkus 3 app to Quarkus 4

The kit's Quarkus support builds against Quarkus 4.0, so a Quarkus app that uses the kit must be on 4.0 or later. `MigrateToQuarkusLatest.getYamlDefinition()` gives you a recipe for the mechanical part of that move. Copy its YAML into `rewrite.yml`. It:

- upgrades the `quarkus-bom` and `quarkus-maven-plugin` to `4.0.x`;
- renames extensions (for example `quarkus-resteasy-reactive` → `quarkus-rest`, `quarkus-junit5` → `quarkus-junit`);
- renames config keys removed in 4.0 (`*.enable` → `*.enabled`, `quarkus.cache.redis.ttl` → `quarkus.cache.redis.expire-after-write`, the Micrometer `vertx` binder patterns → `http-server`);
- moves `io.micrometer.prometheus` to `io.micrometer.prometheusmetrics`, and `javax.inject`/`javax.enterprise`/`javax.ws.rs` to `jakarta.*`.

It keeps `quarkus.http.port` and `quarkus.http.host` as they are, because Quarkus 4 still uses them. It does **not** make the changes where a plain rename would be wrong: the Jackson 2 → 3 package move, `@DefaultBean` → `@Reserve` (which also needs `@Priority`), the gRPC server merging into the HTTP server, `quarkus.vertx.prefer-native-transport`, and keys with sub-keys such as `quarkus.log.console.json`. Run `quarkus update --stream=4.0` for those.

## Use RewriteFacade

`RewriteFacade` is a single shared instance: `RewriteFacade.getInstance()`, or `adhar.getRewrite()` once the gate is open. It works over a catalog of named recipe sets.

```java
RewriteFacade rewrite = RewriteFacade.getInstance();

// Runs for real, in this JVM, on sources held in memory; returns per-file diffs
RewriteImpactReport report = rewrite.runInProcess(
        List.of("com.adhar.kit.rewrite.recipe.adhar.UseConvenienceShortcuts"),
        List.of(new InProcessRewriteRunner.SourceInput("src/main/java/Foo.java", javaSource)));
System.out.println(report.toMarkdown());

// Writes ./rewrite.yml for the "adhar-convenience-api" set and returns the mvn command to run
RewriteFacade.RewriteResult result = rewrite.dryRun("adhar-convenience-api", Path.of("."));
```

> **Note:** `runInProcess` reads Java with OpenRewrite's `JavaParser.fromJavaVersion()`. That needs a parser for your Java version on the classpath, such as `org.openrewrite:rewrite-java-25` or `rewrite-java-21`. `adhar-kit-rewrite` has those only as optional dependencies, so add one yourself, at the version that matches `rewrite-core` (8.85.x).

| Method | What it does |
|---|---|
| `runInProcess(recipeSetKey or recipeNames, sources)` | Runs the recipes in the JVM and returns a `RewriteImpactReport` (`changedFileCount()`, `fileDiffs()`, `toMarkdown()`, `toJson()`). Every name must be a `Recipe` class with a public no-argument constructor. |
| `dryRun(...)` / `apply(...)` | Do not change sources. They write `rewrite.yml` into the project folder and return a `RewriteResult` with the command to run: `mvn org.openrewrite.maven:rewrite-maven-plugin:dryRun` (or `:run`) `-Drewrite.activeRecipes=…`. |
| `listRecipeSets()`, `listRecipeSetKeys()`, `getRecipeSet(key)` | Browse the catalog. |
| `isRecipeAvailable(key)` | Whether every recipe class in a set loads. |
| `validateCatalog()` | A `ValidationReport` of every catalog name that is not on the classpath. |

### The catalog

`RecipeCatalog` has these keys, grouped by category:

| Category | Keys |
|---|---|
| Java | `java-17`, `java-21`, `java-25` |
| Spring | `spring-boot-3`, `spring-boot-4` |
| Testing | `junit-5`, `assertj`, `mockito-5` |
| Security | `security-best-practices` |
| Adhar Kit | `adhar-convenience-api`, `adhar-spring-boot-4`, `adhar-version-migration`, `adhar-cloudevents`, `adhar-full-modernization` |
| Code quality | `code-cleanup`, `logging-best-practices`, `dependency-upgrade` |
| Quarkus, Micronaut, Helidon, Vert.x | `quarkus-3`, `quarkus-latest`, `micronaut-4`, `helidon-4`, `vertx-4` |
| Jakarta | `jakarta-ee-10`, `jakarta-ee-11` |
| Cross-framework | `spring-to-quarkus`, `spring-to-micronaut`, `spring-to-helidon`, `spring-to-vertx` |

Many keys point to upstream OpenRewrite recipes that this module does not bring in. Also, `quarkus-latest`, `micronaut-4`, `helidon-4`, `vertx-4`, `spring-to-helidon` and `spring-to-vertx` point to YAML generators, which do not work as recipes. Run `validateCatalog()` to see what works on your classpath before you rely on a key.

## Configuration

```yaml
adhar:
  kit:
    modules:
      rewrite: true     # facade gate: adhar.getRewrite() works (default false)
  rewrite:
    enabled: true       # registers the RewriteFacade bean (default true)
```

| Key | Default | Description |
|---|---|---|
| `adhar.kit.modules.rewrite` | `false` | Facade gate for `adhar.getRewrite()` |
| `adhar.rewrite.enabled` | `true` | Registers the `RewriteFacade` bean |

`adhar.rewrite.default-recipe-set` and `adhar.rewrite.output-dir` exist in `RewriteProperties` but nothing reads them.

## Limits

- **Matches names, not types.** `UseConvenienceShortcuts` looks at getter and method names only, so it can also rewrite a non-kit object that happens to have `getMetrics().increment(...)`. Review the patch.
- **Only part of a framework move.** The Spring-to-X recipes change annotation and type names only. Configuration, build files and framework-specific code still need manual work. See [Framework Support](/adhar-kit/frameworks#migrating-between-frameworks).

## Next steps

- [Framework Support](/adhar-kit/frameworks): what works on the runtime you move to.
- [Concepts](/adhar-kit/concepts): the shortcuts that `UseConvenienceShortcuts` switches to.
- [Maven Plugin](/adhar-kit/modules/maven-plugin): the kit's own `adhar:` goals.
- [Modules Overview](/adhar-kit/modules/overview): the other modules.
