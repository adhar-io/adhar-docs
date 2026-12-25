---
title: "API Docs"
section: "Modules"
order: 33
path: "/adhar-kit/modules/docs"
---

# API Docs

`adhar-kit-docs` gives your service API documentation with almost no setup. It builds on springdoc-openapi, which serves your API description at `/v3/api-docs` and a browsable Swagger UI page. The kit fills in good defaults: your service name as the title, the build version, and a bearer-JWT login scheme. It also adds a breaking-change checker and an AsyncAPI generator for event channels.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-docs` (package `com.adhar.kit.docs`); included in `adhar-kit-starter` |
| Facade gate | `adhar.kit.modules.docs`, default `true`. It gates `adhar.getApiDocs()` |
| Module switch | `adhar.docs.enabled`, default `true`. It gates `DocsAutoConfiguration` |
| Facade | `ApiDocsFacade` |
| Required dependencies | `springdoc-openapi-starter-webmvc-ui`, `spring-boot-autoconfigure`, Jackson 3 (`tools.jackson`) |
| Optional dependencies | `adhar-kit-commons` (shipped specs), `spring-boot-starter-webmvc` |
| Frameworks | Spring Boot (Spring MVC, springdoc) `status:complete`. Quarkus and Helidon MP (`AdharOasFilter` through `mp.openapi.filter`) and Micronaut (`MicronautOpenApiIntegration` over micronaut-openapi's document) `status:complete`; Swagger UI and groups are Spring Boot only |

## Add it

The starter already includes it. Without the starter, with the BOM imported, add:

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-docs</artifactId>
</dependency>
```

`adhar-kit-security` protects the docs paths like any other path. To make them public, list them in `application.yaml`:

```yaml
adhar:
  security:
    authorization:
      permit-all:            # paths anyone can open without logging in
        - /v3/api-docs/**
        - /swagger-ui/**
        - /swagger-ui.html
```

**Check:** `curl -s localhost:8080/v3/api-docs | jq .info` shows your `spring.application.name` as `title`.

## How it works

There are two ways to write an API:

- **Code-first:** you write controllers, and springdoc reads them to build the API description. You need nothing extra. `DocsAutoConfiguration` supplies the base `OpenAPI` document that springdoc builds on.
- **Spec-first:** you write the API description (the OpenAPI "spec") first and generate code from it. The kit's Maven plugin, `adhar-kit-commons` and this module work together:

```diagram
nka-docs-spec-first
```

| Endpoint | Served by | Content |
|---|---|---|
| `/v3/api-docs`, `/v3/api-docs.yaml` | springdoc | The description built from your code |
| `/swagger-ui.html` | springdoc | Swagger UI, showing the shipped specs when there are any |
| `/api/v<major>/openapi.yaml` | `adhar-kit-commons` | The spec the build copied into the jar |

## Use it

### Set the title, version and contact

`DocsAutoConfiguration` registers an `OpenAPI` bean, unless you define your own:

- `title` is `adhar.docs.title` when set, otherwise `spring.application.name`.
- `version` is `adhar.docs.version` when set, otherwise the version from Spring Boot build info (`META-INF/build-info.properties`), otherwise `1.0.0`.
- With `adhar.docs.security.enabled` (default `true`), it adds an HTTP bearer scheme named `bearer-jwt`, and requires it on every operation.

```yaml
adhar:
  docs:
    title: Orders API                       # instead of spring.application.name
    description: Order intake and tracking
    contact:
      name: Orders team
      email: orders@example.com
```

### Show shipped specs in Swagger UI

A service can ship its spec as `api/v<major>/openapi.yaml`; `adhar:openapi` copies it into the jar. Then `ShippedSpecSwaggerUi` makes Swagger UI list one entry per major version, such as `v1 (1.2.0)`, pointing at `/api/v1/openapi.yaml`. This only happens when all of these are true:

- `adhar-kit-commons` is on the classpath, and `adhar.commons.api-versioning.endpoints.enabled` is not `false`;
- `adhar.docs.shipped-specs` is `true` (the default);
- you have not set `springdoc.swagger-ui.url` or `springdoc.swagger-ui.urls`.

The [Maven plugin](/adhar-kit/modules/maven-plugin) generates the code. Once you declare the plugin, `adhar-kit-parent` runs `adhar:openapi-lint` in the `validate` phase and `adhar:openapi` in `generate-sources`.

### Document controllers with ready-made annotations

```java
import com.adhar.kit.docs.annotation.PageableParameters;
import com.adhar.kit.docs.annotation.SecuredEndpoint;
import com.adhar.kit.docs.annotation.StandardApiResponses;

@RestController
@RequestMapping("/api/v1/orders")
public class OrderController {

    @GetMapping
    @StandardApiResponses   // 200, 400, 401, 403, 404, 500
    @PageableParameters     // page, size, sort query parameters
    @SecuredEndpoint        // security requirement "bearerAuth"
    public List<OrderDto> list(Pageable pageable) { … }
}
```

`@StandardApiResponses`, `@PageableParameters`, `@PageableDocumentation` and `@SecuredEndpoint` are built from Swagger annotations, so springdoc reads them directly.

> **Warning:** `@SecuredEndpoint` uses the scheme name `bearerAuth`, but the default scheme is `bearer-jwt`. Set `adhar.docs.security.scheme-name: bearerAuth` so the two match.

`@ApiGroup`, `@DeprecatedApi` and `@EnableOpenApiDocs` are only labels; no auto-configuration reads them. To use them, call `ApiGroupProcessor.processMultiple(classes)` (tags from `@ApiGroup`) or `SpringBootOpenApiIntegration.createFromAnnotation(App.class)` (an `OpenAPI` from `@EnableOpenApiDocs`), and register the result yourself.

### Add customizers

The kit's customizers are not registered for you. Each has a `customize(OpenAPI)` method, so it fits springdoc's `OpenApiCustomizer`. Register the ones you want as beans:

```java
import com.adhar.kit.docs.ApiDocsFacade;
import com.adhar.kit.docs.customizer.AdharOpenApiCustomizer;
import com.adhar.kit.docs.customizer.ProblemDetailCustomizer;
import org.springdoc.core.customizers.OpenApiCustomizer;

@Configuration
class ApiDocsConfig {

    @Bean   // RFC 9457 application/problem+json bodies for 400, 401, 403, 404, 409, 422, 500
    OpenApiCustomizer problemDetails() {
        return new ProblemDetailCustomizer()::customize;
    }

    @Bean   // common headers such as X-Correlation-ID, and common responses
    OpenApiCustomizer adharDefaults() {
        return AdharOpenApiCustomizer.builder()
                .addCommonHeaders()
                .addCommonResponses()
                .build()::customize;
    }

    @Bean   // applies ApiDocsFacade's info, global headers and security schemes
    OpenApiCustomizer facade() {
        return (OpenApiCustomizer) ApiDocsFacade.getInstance().createOpenApiCustomizer();
    }
}
```

### Fail the build on breaking API changes

A **breaking change** is one that can break existing clients, such as removing an endpoint. `OpenApiDiffService` compares two specs (JSON or YAML) and marks each change as breaking or not:

```java
SpecDiffReport report = new OpenApiDiffService().diff(baselineYaml, candidateYaml);
if (report.hasBreakingChanges()) {
    throw new IllegalStateException(OpenApiDiffService.render(report));
}
```

`diff` also accepts two parsed `OpenAPI` objects, or two Jackson 3 `tools.jackson.databind.JsonNode` trees. `OpenApiDiffService` also has a `main(old, new)` that exits with `1` on breaking changes. `adhar.docs.diff.enabled: true` registers it as a bean. In a Maven build, use the plugin's `adhar:openapi-diff` goal instead.

### Generate an AsyncAPI document

AsyncAPI is like OpenAPI, but for messages and events instead of HTTP calls. With `adhar.docs.async-api.enabled: true`, the module builds an AsyncAPI 3.0.0 `AsyncApiDocument` bean from the channels you list:

```yaml
adhar:
  docs:
    async-api:
      enabled: true
      title: Order events
      channels:
        - name: orderCreated
          address: order-events      # the topic or queue
          action: SEND               # SEND, RECEIVE or SEND_AND_RECEIVE
          message-name: OrderCreated
```

The document is not served over HTTP. Export it to files:

```java
new AsyncApiSpecExporter().exportAll(asyncApiDocument, Path.of("target"));
// target/asyncapi.json and target/asyncapi.yaml
```

To read the document in code, `asyncApiDocument.getRoot()` returns a Jackson 3 `tools.jackson.databind.JsonNode`.

### Read the spec at runtime

`adhar.getApiDocs()` returns `ApiDocsFacade`. `getOpenApiSpec()` fetches `http://localhost:8080/v3/api-docs` (change the address with `withBaseUrl(...)`). If the fetch fails, including a `403` from `adhar-kit-security`, it returns a small spec built from the facade's own settings. `getEndpoints()` lists the paths and methods, and `getSwaggerUiUrl()` returns the UI address.

## Configuration

All keys are under `adhar.docs` (`DocsProperties`). Swagger UI and the springdoc endpoints keep their own `springdoc.*` settings.

| Key | Default | Description |
|---|---|---|
| `enabled` | `true` | Module switch |
| `title` | `Adhar API Documentation` | Used only when set; otherwise `spring.application.name` |
| `description` | `API documentation for Adhar platform services` | `info.description` |
| `version` | `1.0.0` | Used when set, or when there is no build info |
| `terms-of-service-url` | — | `info.termsOfService` |
| `contact.name` / `.email` / `.url` | `Adhar Platform Team` / — / — | `info.contact` |
| `license.name` / `.url` | `Apache 2.0` / Apache License URL | `info.license` |
| `security.enabled` | `true` | Add the bearer scheme and require it everywhere |
| `security.scheme-name` | `bearer-jwt` | Scheme name; `bearerAuth` matches `@SecuredEndpoint` |
| `security.scheme` / `.bearer-format` / `.description` | `bearer` / `JWT` / `JWT authentication` | Scheme details |
| `groups[n].name` / `.display-name` / `.packages-to-scan` / `.paths-to-match` | — | One springdoc `GroupedOpenApi` per entry |
| `shipped-specs` | `true` | Show shipped specs in Swagger UI |
| `diff.enabled` | `false` | Register `OpenApiDiffService` as a bean |
| `async-api.enabled` | `false` | Build the `AsyncApiDocument` bean |
| `async-api.title` / `.version` / `.description` | `Adhar Async API` / `1.0.0` / … | Document info |
| `async-api.channels[n].name` / `.address` / `.description` / `.action` / `.message-name` / `.payload-type` | — / name / — / `SEND` / `<name>Message` / `object` | One channel each |

## Limits

- **Spring MVC only.** The module depends on springdoc's WebMVC starter. There is no WebFlux version.
- **The security requirement covers every operation**, public ones included, while `adhar.docs.security.enabled` is `true`.
- **Jackson 3 only.** springdoc and swagger-core moved to Jackson 3, so the module uses `tools.jackson.*` types. Code that passed `com.fasterxml.jackson` (Jackson 2) nodes to `diff` or read `getRoot()` must switch packages.
- **Keys that do nothing yet:** `adhar.docs.base-path`, `adhar.docs.show-actuator` and `adhar.docs.diff.fail-on-breaking` exist but are never read. The module's `adhar-kit-docs.reference.yml` uses older key names (`info.title`, `swagger-ui.*`) that do not bind. Use the keys above and `springdoc.*`.

## Next steps

- [Maven Plugin](/adhar-kit/modules/maven-plugin): `adhar:openapi`, `adhar:openapi-lint` and `adhar:openapi-diff`.
- [Commons](/adhar-kit/modules/commons): API versioning and the shipped-spec endpoint.
- [Security](/adhar-kit/modules/security): making the documentation paths public.
- [Modules Overview](/adhar-kit/modules/overview): the other modules.
