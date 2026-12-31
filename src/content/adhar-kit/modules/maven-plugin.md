---
title: "Maven Plugin"
section: "Modules"
order: 32
path: "/adhar-kit/modules/maven-plugin"
---

# Maven Plugin

`adhar-kit-maven-plugin` runs checks and code generators while Maven builds your project. It turns your OpenAPI files into Java code and checks them against the API rules. It also checks code layout, reports risky dependencies, works out the next version number from your commit messages, and creates new services, classes and decision records.

Use it when you want the kit's rules to fail a build, instead of living in a wiki. Nothing from it ends up in your running application: no beans, no auto-configuration, no runtime cost.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-maven-plugin` (packaging `maven-plugin`), goal prefix `adhar` |
| Goals | `openapi`, `openapi-lint`, `openapi-diff`, `catalog`, `validate`, `deps`, `bom`, `cve`, `version`, `release`, `generate`, `scaffold`, `adr` |
| Default phases | `validate`, `generate-sources`, `verify`, `deploy`; `scaffold`, `adr` and `catalog` have none |
| Requirements | Maven 3.9.9+ on JDK 25+. Every goal needs a project (`pom.xml`). `version`, `release` and `openapi-diff -Dadhar.openapi.diff.against` need a git checkout |
| Dependencies | openapi-generator, openapi-diff, JGit, semver4j, JavaPoet, Jackson, `adhar-kit-commons` |
| Network | `cve` (Sonatype OSS Index), `openapi-diff` with a `baseline` artifact, `version -Dversion.push=true`, `release -Drelease.deploy=true` (runs `mvn deploy`) |

## Use it

A **goal** is one task the plugin can do, such as `openapi` or `cve`. A **phase** is a step of the Maven build, such as `validate` or `verify`. Listing a goal in `<executions>` makes it run during its phase on every build.

Add this to your `pom.xml`. It generates code from your API files, checks code rules, and fails the build on serious security problems:

```xml
<build>
  <plugins>
    <plugin>
      <groupId>com.adhar.kit</groupId>
      <artifactId>adhar-kit-maven-plugin</artifactId>
      <version>0.1.0</version>
      <configuration>
        <basePackage>com.example.orders</basePackage>   <!-- generated code goes under this package -->
      </configuration>
      <executions>
        <execution>
          <id>adhar-openapi</id>
          <goals>
            <goal>openapi-lint</goal>   <!-- check api/v*/openapi.yaml -->
            <goal>openapi</goal>        <!-- generate Java from it -->
          </goals>
        </execution>
        <execution>
          <id>adhar-standards</id>
          <goals>
            <goal>validate</goal>       <!-- package layout, naming, layering -->
          </goals>
          <configuration>
            <failOnError>true</failOnError>
          </configuration>
        </execution>
        <execution>
          <id>adhar-cve</id>
          <goals>
            <goal>cve</goal>            <!-- known security holes in dependencies -->
          </goals>
          <configuration>
            <failOnError>true</failOnError>
          </configuration>
        </execution>
      </executions>
    </plugin>
  </plugins>
</build>
```

If your project's parent is `adhar-kit-parent`, leave out the `adhar-openapi` execution. The parent already adds it.

> **Check:** after `mvn verify`, the generated code is in `target/generated-sources/openapi` and the code-rules report is `target/adhar-validation-report.txt`.

To run a goal by hand, use `mvn adhar:<goal>`. To use the short `adhar:` prefix in a project that does not declare the plugin, add the group to `~/.m2/settings.xml`:

```xml
<settings>
  <pluginGroups>
    <pluginGroup>com.adhar.kit</pluginGroup>
  </pluginGroups>
</settings>
```

## How it works

Most goals have a default phase. List one in `<executions>` and it runs in that phase. `scaffold`, `adr` and `catalog` have none: run them from the command line. Any setting can go in `<configuration>` in the POM, or on the command line as `-D<user property>` for a one-off run.

```diagram
nkc-maven-plugin-phases
```

- **API goals:** `openapi-lint`, `openapi`, `openapi-diff`, `catalog`. They look for one spec per major version at `api/v<major>/openapi.yaml`. `adhar-kit-parent` already binds `openapi-lint` (validate) and `openapi` (generate-sources), so a service with that parent only declares the plugin.
- **Reports:** `validate`, `deps`, `bom`, `cve`. They read sources or the dependency tree and write a report under `target/`. They fail the build only when their `fail` flag is on (default `false`).
- **Git goals:** `version`, `release`. They change `pom.xml` and create tags.
- **Generators:** `generate`, `scaffold`, `adr`. `generate` and `scaffold` write under `target/` by default. `adr` writes to `docs/adr` in your source tree.

## Goals

### `adhar:openapi` — generate code from specs

- Each `api/v<major>/openapi.yaml` becomes Java code in `<basePackage>.api.v<major>` (models in `.model`), compiled with your sources.
- Server specs are also packed into the jar as `api/v<major>/openapi.yaml`. `adhar-kit-commons` serves them at `GET /api/v<major>/openapi.yaml`.
- Generation is skipped when nothing changed: same spec bytes, presets, packages, options and plugin version.

A **preset** picks what kind of code is generated:

| Preset | Generates | Checked and shipped |
|---|---|---|
| `spring` (default) | Spring MVC interfaces for Spring Boot 4 (Jackson 3, JSpecify, Bean Validation). Uses `skipDefaultInterface`, so a missing operation is a compile error | Yes |
| `jaxrs` | `jakarta.ws.rs` interfaces for Quarkus REST | Yes |
| `spring-client` | Spring `@HttpExchange` clients for another service's API, in `<basePackage>.client.v<major>` | No |

To generate a client for another service's API, add its spec with `<specs>`:

```xml
<configuration>
  <specs>
    <spec>
      <file>${project.basedir}/api-clients/payments/v1/openapi.yaml</file>
      <preset>spring-client</preset>
      <packageName>com.example.orders.clients.payments.v1</packageName>
    </spec>
  </specs>
</configuration>
```

A `<spec>` takes `file` (required), `preset`, `packageName` and `major`. `major` defaults to the `v<major>` folder name, else the major of `info.version`. The build fails if two specs generate into one package, or two server specs share a major.

### `adhar:openapi-lint` — check the API rules

Every rule is an error unless marked as a warning:

| Rule | What it needs |
|---|---|
| `openapi-version` | `openapi: 3.0.x` (Swagger 2.0 and 3.1 are rejected) |
| `info-version` | A quoted version number (like `"1.2.0"`) whose major matches the `v<major>` folder |
| `servers` | Host only; no base path |
| `path-prefix` | Every path starts with `/api/v<major>` |
| `operation-id` | Every operation has a unique `operationId` |
| `operation-tags` | Every operation has a tag (the first one names the generated `<Tag>Api`) |
| `responses`, `problem-json` | Every operation lists its responses. Every 4xx, 5xx and `default` response uses `application/problem+json` |
| `external-ref`, `unresolved-ref` | No `$ref` outside the file; every `$ref` points to something real |
| `inline-schema` (warning) | Request and response bodies use named schemas |

To treat warnings as errors, set `<failOnWarnings>true</failOnWarnings>`, or for one run:

```bash
mvn adhar:openapi-lint -Dadhar.openapi.lint.failOnWarnings=true
```

### `adhar:openapi-diff` — block breaking changes

This goal compares each server spec with an older copy (the **baseline**). It fails on a change that would break existing callers of that major version: a removed operation, a new required request field, a changed type. Put a breaking change in a new `api/v<major+1>/openapi.yaml` instead.

- Every change is listed in `target/openapi-diff.md`.
- With no baseline set, the goal logs a message and does nothing.

Set the baseline in `<configuration>` (`against` or `baseline`), or on the command line:

```bash
mvn adhar:openapi-diff -Dadhar.openapi.diff.against=origin/main                    # a git branch, tag or commit
mvn adhar:openapi-diff -Dadhar.openapi.diff.baseline=1.4.0                         # a released version of this project
mvn adhar:openapi-diff -Dadhar.openapi.diff.baseline=com.example:orders:1.4.0      # any artifact
```

In a shallow CI clone, fetch the revision first (`git fetch origin main`).

### `adhar:catalog` — list your APIs in `catalog-info.yaml`

`catalog-info.yaml` describes your service for the developer portal. This goal writes one `kind: API` entry per server spec (marked `adhar.io/generated-by: adhar-kit-maven-plugin`) and fills the Component's `spec.providesApis`. Everything else in the file is left as you wrote it.

Run it when you add or remove a major version. In CI, use `check` to fail when the file is out of date:

```bash
mvn adhar:catalog
mvn adhar:catalog -Dadhar.catalog.check=true
```

### `adhar:validate` — code rules and layering

| Check | Flag | Result |
|---|---|---|
| Packages `controller`, `service`, `repository`, `model`, `dto`, `config` all exist somewhere under the source folder | `validatePackageStructure` | Error per missing package |
| Files under `controller`/`service`/`repository` have `Controller`/`Service`/`Repository` in their name | `validateNaming` | Error |
| Controllers have `@RestController`/`@Controller`; classes under `service/impl` have `@Service` | `validateAnnotations` | Error |
| Repositories have `@Repository` or extend `JpaRepository`/`CrudRepository` | `validateAnnotations` | Warning |
| Public types have Javadoc | `validateDocumentation` | Warning |
| Controllers contain `@ExceptionHandler`/`@ControllerAdvice` | `validateExceptions` | Warning |
| Services have a logger; no `System.out.println` | `validateLogging` | Warning |
| Imports go `controller → service → repository`, never backwards | `validateArchitecture` | Error |

Only errors fail the build, and only with `failOnError`. The layering check reads the text of `package` and `import` lines. A package's layer is its first segment named `controller`, `service` or `repository`. Packages without one (`dto`, `model`, `config`, …) are not checked.

```bash
mvn adhar:validate -Dvalidate.fail=true -Dvalidate.packageStructure=false
```

### `adhar:deps`, `adhar:bom`, `adhar:cve` — dependency reports

A **BOM** (bill of materials) is a list of agreed dependency versions. A **CVE** is a publicly known security hole; its **CVSS** score (0–10) says how serious it is.

| Goal | Reports | Fails on (with `fail=true`) |
|---|---|---|
| `deps` | Dependencies declared twice, versions that differ from `<dependencyManagement>`, hard-coded versions. Reads the POM only; no download, no network | Duplicates and version conflicts (hard-coded versions are only reported) |
| `bom` | Resolved versions that differ from the BOM version | Any mismatch |
| `cve` | Dependencies with a CVSS score at or above `cve.threshold`, from Sonatype OSS Index | Any match |

`bom` and `cve` resolve the full test-scope dependency tree.

```bash
mvn adhar:deps -Ddeps.fail=true
mvn adhar:bom -Dbom.fail=true
mvn adhar:cve -Dcve.threshold=8.0 -Dcve.fail=true
```

### `adhar:version` — next version from commits

**Conventional Commits** are commit messages that start with a type, like `feat: add search` or `fix: null check`. With `version.type=auto`, the goal reads each full commit message:

- `BREAKING CHANGE` / `BREAKING-CHANGE` anywhere → major bump.
- `feat:` or `feat(scope):` at the start → minor bump.
- `fix:` at the start → patch bump.

The biggest bump wins. No match keeps the current version. `-SNAPSHOT` is removed from the result.

```bash
mvn adhar:version -Dversion.type=minor -Dversion.updatePom=false   # only print the next version
mvn adhar:version -Dversion.type=minor -Dversion.tag=true -Dversion.push=true
```

### `adhar:release` — make a release

The goal runs these steps in order:

1. Check the branch (`release.branch`, `main`, `master` or `develop`) and check that there are no uncommitted changes.
2. Run `mvn test -q`. With `dryRun`, it stops here.
3. Set the version in `pom.xml`. `release.type=auto` removes `-SNAPSHOT`; `major`/`minor`/`patch` bump it.
4. Run `mvn test` again (unless `skipTests`).
5. Write `CHANGELOG.md` and `RELEASE_NOTES.md`, and create the annotated tag `v<version>`.
6. Run `mvn deploy -DskipTests` if `deploy` is set.

```bash
mvn adhar:release -Drelease.type=minor -Drelease.dryRun=true
mvn adhar:release -Drelease.type=minor -Drelease.deploy=true
```

### `adhar:generate`, `adhar:scaffold`, `adhar:adr` — generators

An **ADR** (architecture decision record) is a short note explaining one design decision.

```bash
# Entity, repository, service, controller and DTO (plus an integration test) for User
mvn adhar:generate -Dgenerate.type=all -Dgenerate.name=User -Dgenerate.package=com.acme.orders

# A Spring Boot service on adhar-kit-parent and adhar-kit-starter
mvn adhar:scaffold -Dscaffold.name=BillingService -Dscaffold.package=com.acme.billing

# docs/adr/NNNN-adopt-dapr-for-pub-sub.md, numbered after the highest existing record
mvn adhar:adr -Dadr.title="Adopt Dapr for pub/sub" -Dadr.status=Accepted
```

`generate` adds its output folder to the compile sources (and its test folder to the test sources when it writes tests). So binding it to `generate-sources` compiles the result in the same build. Generated repositories extend `JpaRepository` and `JpaSpecificationExecutor`. Entities use `AuditingEntityListener`.

## Configuration

Set a parameter in `<configuration>` by its name, or for one run on the command line with `-D<user property>`.

### OpenAPI goals (shared by `openapi`, `openapi-lint`, `openapi-diff`, `catalog`)

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `apiDirectory` | `adhar.openapi.apiDirectory` | File | `${project.basedir}/api` | Holds `v<major>/openapi.yaml` |
| `discover` | `adhar.openapi.discover` | boolean | `true` | Find specs under `apiDirectory` |
| `preset` | `adhar.openapi.preset` | String | `spring` | `spring`, `jaxrs` or `spring-client` |
| `basePackage` | `adhar.openapi.basePackage` | String | `${project.groupId}` | Package prefix; invalid characters become `_` |
| `specs` | — | List | — | Extra `<spec>` entries |
| `skip` | `adhar.openapi.skip` | boolean | `false` | Skip all four goals |

### `adhar:openapi`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `outputDirectory` | `adhar.openapi.outputDirectory` | File | `${project.build.directory}/generated-sources/openapi` | Generated sources |
| `resourcesDirectory` | `adhar.openapi.resourcesDirectory` | File | `${project.build.directory}/generated-resources/openapi` | Where shipped specs are copied |
| `shipSpecs` | `adhar.openapi.shipSpecs` | boolean | `true` | Ship server specs in the artifact |
| `additionalProperties` | — | Map | — | openapi-generator options that override the preset |

### `adhar:openapi-lint`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `failOnWarnings` | `adhar.openapi.lint.failOnWarnings` | boolean | `false` | Warnings fail the build too |
| `skipLint` | `adhar.openapi.lint.skip` | boolean | `false` | Skip linting only |

### `adhar:openapi-diff`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `against` | `adhar.openapi.diff.against` | String | — | Git branch, tag or commit to compare with |
| `baseline` | `adhar.openapi.diff.baseline` | String | — | `groupId:artifactId:version`, or a version of this project (used when `against` is unset) |
| `failOnBreaking` | `adhar.openapi.diff.failOnBreaking` | boolean | `true` | A breaking change fails the build |
| `requireVersionBump` | `adhar.openapi.diff.requireVersionBump` | boolean | `false` | A changed spec must raise `info.version` |
| `reportFile` | `adhar.openapi.diff.report` | File | `${project.build.directory}/openapi-diff.md` | Markdown report of every change |

### `adhar:catalog`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `catalogFile` | `adhar.catalog.file` | File | `${project.basedir}/catalog-info.yaml` | Must exist |
| `component` | `adhar.catalog.component` | String | — | Component to update when the file has several |
| `check` | `adhar.catalog.check` | boolean | `false` | Fail instead of writing when out of date |

### `adhar:validate`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `sourceDirectory` | `validate.sourceDir` | File | `${project.build.sourceDirectory}` | Sources to scan |
| `failOnError` | `validate.fail` | boolean | `false` | Errors fail the build |
| `validatePackageStructure` | `validate.packageStructure` | boolean | `true` | Six expected packages |
| `validateNaming` | `validate.naming` | boolean | `true` | Class names per layer |
| `validateAnnotations` | `validate.annotations` | boolean | `true` | Stereotype annotations |
| `validateDocumentation` | `validate.documentation` | boolean | `true` | Javadoc (warnings) |
| `validateExceptions` | `validate.exceptions` | boolean | `true` | Controller exception handling (warnings) |
| `validateLogging` | `validate.logging` | boolean | `true` | Loggers, `System.out` (warnings) |
| `validateArchitecture` | `validate.architecture` | boolean | `true` | Layering direction |
| `minCoverage` | `validate.minCoverage` | int | `80` | Accepted but not used |
| `generateReport` | `validate.report` | boolean | `true` | Write the report |
| `reportFile` | `validate.reportFile` | File | `${project.build.directory}/adhar-validation-report.txt` | Report path |

### `adhar:deps` and `adhar:bom`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `failOnError` | `deps.fail` / `bom.fail` | boolean | `false` | Findings fail the build |
| `generateReport` | `deps.report` / `bom.report` | boolean | `true` | Write the report |
| `reportFile` | `deps.reportFile` / `bom.reportFile` | File | `${project.build.directory}/adhar-dependency-report.txt` / `…/adhar-bom-alignment-report.txt` | Report path |

### `adhar:cve`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `cvssThreshold` | `cve.threshold` | double | `7.0` | Minimum CVSS score reported |
| `failOnError` | `cve.fail` | boolean | `false` | Violations fail the build |
| `skip` | `cve.skip` | boolean | `false` | Skip the scan |
| `cacheDir` | `cve.cacheDir` | File | `${project.build.directory}/adhar-cve-cache` | OSS Index response cache |
| `reportFile` | `cve.reportFile` | File | `${project.build.directory}/adhar-cve-report.txt` | Report path |

### `adhar:version`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `versionType` | `version.type` | String | `auto` | `auto`, `major`, `minor`, `patch` |
| `updatePom` | `version.updatePom` | boolean | `true` | Write the version to `pom.xml` |
| `createTag` | `version.tag` | boolean | `false` | Create a tag |
| `pushTag` | `version.push` | boolean | `false` | Push the tag (only with `createTag`) |
| `tagPrefix` | `version.tagPrefix` | String | `v` | Tag name prefix |
| `gitDirectory` | `version.gitDir` | String | `${project.basedir}` | Repository location |
| `snapshotSuffix` | `version.snapshotSuffix` | String | `SNAPSHOT` | Accepted but not used |

### `adhar:release`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `releaseType` | `release.type` | String | `auto` | `auto` (drop `-SNAPSHOT`), `major`, `minor`, `patch` |
| `dryRun` | `release.dryRun` | boolean | `false` | Run the precondition checks only |
| `releaseBranch` | `release.branch` | String | `main` | Added to the allowed set `main`, `master`, `develop` |
| `skipTests` | `release.skipTests` | boolean | `false` | Skip the second test run |
| `generateChangelog` | `release.changelog` | boolean | `true` | Prepend to the changelog |
| `changelogFile` | `release.changelogFile` | String | `${project.basedir}/CHANGELOG.md` | Changelog path |
| `generateReleaseNotes` | `release.notes` | boolean | `true` | Write release notes |
| `releaseNotesFile` | `release.notesFile` | String | `${project.basedir}/RELEASE_NOTES.md` | Release notes path |
| `deploy` | `release.deploy` | boolean | `false` | Run `mvn deploy -DskipTests` |
| `signArtifacts` | `release.sign` | boolean | `false` | Logs `maven-gpg-plugin` instructions only |
| `createRelease` | `release.createRelease` | boolean | `false` | Logs a `gh release create` command only |

### `adhar:generate`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `type` | `generate.type` | String | required | `entity`, `repository`, `service`, `controller`, `dto`, `all` |
| `name` | `generate.name` | String | required | Class or entity name |
| `basePackage` | `generate.package` | String | `${project.groupId}` | Package |
| `outputDirectory` | `generate.outputDir` | File | `${project.build.directory}/generated-sources/adhar` | Sources |
| `testOutputDirectory` | `generate.testOutputDir` | File | `${project.build.directory}/generated-test-sources/adhar` | Tests (`all` only) |
| `generateTests` | `generate.withTests` | boolean | `true` | Write an integration test (`all` only) |
| `useLombok` | `generate.useLombok` | boolean | `true` | Lombok on entity, service, DTO |
| `withOpenApi` | `generate.withOpenApi` | boolean | `true` | OpenAPI annotations on the controller |
| `tableName` | `generate.tableName` | String | derived | Entity table name |

### `adhar:scaffold` and `adhar:adr`

| Parameter | User property | Type | Default | Description |
|---|---|---|---|---|
| `name` | `scaffold.name` | String | required | Service name, e.g. `OrderService` |
| `basePackage` | `scaffold.package` | String | `${project.groupId}` | Package and groupId |
| `artifactId` | `scaffold.artifactId` | String | kebab-case of `name` | Generated artifactId |
| `outputDirectory` | `scaffold.outputDir` | File | `${project.build.directory}/generated-service` | Project root |
| `title` | `adr.title` | String | required | Decision title |
| `status` | `adr.status` | String | `Proposed` | ADR status |
| `adrDirectory` | `adr.dir` | File | `${project.basedir}/docs/adr` | Where records go |

## Limits

- **`version.type=auto` reads the whole history.** It does not stop at the last tag, so every commit counts. Once any `feat:` commit exists, `auto` always proposes at least a minor bump. In CI, pass `-Dversion.type=major|minor|patch` and use `auto` only as a hint.
- **Commit types must be at the very start of the message.** A `feat:` anywhere else is ignored. `feat():` (empty scope) does not match.
- **`version` changes the first `<version>` element.** In a module whose `<parent>` comes first, that is the parent's version. The POM is rewritten, so formatting can change. Run with `-Dversion.updatePom=false` first and review the change.
- **`release` does not commit or push.** It edits `pom.xml`, `CHANGELOG.md` and `RELEASE_NOTES.md` and tags `HEAD`, so the tag points at the commit *before* those edits. Commit, move the tag (`git tag -f -a v<version>`), and push yourself. The tag prefix is always `v`.
- **`release` starts Maven again inside the build.** It runs `mvn test -q` as a first check, even with `dryRun` or `skipTests`, and `mvn deploy` with `deploy`. `mvn` must be on `PATH`. The goal stops each run after 10 minutes.
- **The changelog starts from the last tag by name, not by version.** With `v1.9.0` and `v1.10.0`, it may pick the wrong tag. Check the new entry.
- **`cve` passes when OSS Index cannot be reached.** It logs `OSS Index unreachable, skipping CVE check` and succeeds. Saved responses never expire: delete `cacheDir` to see newly published CVEs. To make the scan required, check `target/adhar-cve-report.txt` in a separate CI step.
- **`validate` fails in a module without sources.** With `validatePackageStructure` on, a parent (POM-packaging) module has no `src/main/java`, so the goal errors. Bind it only in modules with sources.
- **`validate` totals are rough.** The logged error and warning counts can be higher than the real number of findings. Layering problems appear in the log but not in the report file. Read both.
- **Only the OpenAPI goals are marked safe for parallel builds.** Maven warns about the others with `-T`.
- **`release.sign` and `release.createRelease` do not sign or publish.** They only log instructions. Configure `maven-gpg-plugin` and use `gh release create` instead.

## Next steps

- [Commons](/adhar-kit/modules/commons) — serves the shipped specs at `/api/v<major>/openapi.yaml`.
- [Concepts](/adhar-kit/concepts) — the conventions `adhar:validate` enforces.
- [Building the kit](/adhar-kit/build) — how the kit itself is built and released.
- [Modules overview](/adhar-kit/modules/overview) — what generated and scaffolded code depends on.
