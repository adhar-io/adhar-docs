---
title: "Commons"
section: "Modules"
order: 10
path: "/adhar-kit/modules/commons"
---

# Commons

`adhar-kit-commons` is the base every other module builds on. It gives every service the same request id and tenant handling, the same error body, safe-to-retry writes and the same API versioning. On Spring MVC it sets up the filters and handlers for you. Add it on its own when you want those habits without the rest of the kit; almost every other module already brings it in.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-commons` (package `com.adhar.kit.commons`) |
| Module toggle | None. Commons has no `adhar.kit.modules.*` id and no facade. Each feature has its own `adhar.commons.*.enabled` switch |
| Entry points | `TenantContext`, `CorrelationContext`, `@Idempotent`, `ApiResponse<T>`, `ErrorResponse`, `AdharException` and its subclasses, `BaseEntity<ID>` |
| Dependencies | Required: `jakarta.validation-api`, `slf4j-api`, `commons-lang3`. Everything Spring (`spring-web`, `spring-webmvc`, `spring-aop`, `aspectjweaver`, `spring-expression`, servlet API) and Jackson annotations are `provided` |
| Frameworks | The auto-configuration (`AdharCommonsAutoConfiguration`) is Spring Boot, servlet MVC only. Context classes, models, exceptions, base classes and `FrameworkDetector` are plain Java and work anywhere |

## Quick start

**1. Add the module.** The web, AOP and servlet dependencies are `provided`: you bring them. So the runtime features appear only when your app already has Spring MVC (for example `spring-boot-starter-webmvc`) and, for `@Idempotent`, `aspectjweaver`.

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-commons</artifactId>
    <version>0.1.0</version>
</dependency>
```

**2. Leave the defaults on.** Everything below is already `true`; this file shows only what each switch controls.

```yaml
adhar:
  commons:
    correlation:
      enabled: true          # X-Correlation-ID / X-Request-ID on every request
    tenant:
      enabled: true          # X-Tenant-ID into TenantContext
    idempotency:
      enabled: true          # @Idempotent works
    exception-handler:
      enabled: true          # exceptions become one standard error body
    api-versioning:
      enabled: true          # /api/v1, /api/v2 ... with API-Version headers
```

**3. Write a versioned endpoint with a safe-to-retry write.** *Idempotent* means "safe to repeat": a retried request returns the first result instead of creating a second order.

```java
import com.adhar.kit.commons.annotation.Idempotent;
import com.adhar.kit.commons.context.TenantContext;
import com.adhar.kit.commons.exception.BusinessException;
import com.adhar.kit.commons.model.ApiResponse;
import org.springframework.stereotype.Service;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orders")          // major version 1
public class OrderController {

    private final OrderService orders;

    public OrderController(OrderService orders) {
        this.orders = orders;
    }

    @PostMapping
    public ApiResponse<Order> create(@RequestBody OrderRequest request) {
        return ApiResponse.success(orders.createOrder(request));
    }
}

@Service
public class OrderService {

    private final OrderRepository repository;

    public OrderService(OrderRepository repository) {
        this.repository = repository;
    }

    @Idempotent(key = "#request.orderId", ttl = 600)   // remember the result for 600 seconds
    public Order createOrder(OrderRequest request) {
        String tenant = TenantContext.getTenantId();
        if (tenant == null) {
            throw new BusinessException("TENANT_REQUIRED", "X-Tenant-ID header is required");
        }
        return repository.save(Order.from(request, tenant));
    }
}
```

A retry that arrives while the first call is still running throws `DuplicateRequestException`. The global handler turns it into **409**. You do not need your own handler.

> **Check:** `curl -i localhost:8080/api` lists major `1`, and the response carries `X-Correlation-ID` and `X-Request-ID` headers.

## How it works

On a Spring MVC request, commons works at both ends. Filters fill in the context on the way in. A handler and a response advice shape the error on the way out.

```diagram
nkb-commons-request
```

| Order | Component | What it does |
|---|---|---|
| `HIGHEST_PRECEDENCE + 10` | `CorrelationIdFilter` | Reads `X-Correlation-ID` and `X-Request-ID` (makes a UUID for each one that is missing). Stores them in `CorrelationContext` and the MDC (`correlationId`, `requestId`), and sends both back on the response |
| `HIGHEST_PRECEDENCE + 20` | `TenantContextFilter` | Reads `X-Tenant-ID` into `TenantContext` and the MDC (`tenantId`) |
| `HIGHEST_PRECEDENCE + 30` | `ApiVersionHeaderFilter` | On `/api/v<major>` paths, sets `API-Version` to the full version. Rejects a request whose `API-Version` header names another major |
| — | `IdempotencyAspect` | Runs around `@Idempotent` methods |
| — | `SpringGlobalExceptionHandler` | `@RestControllerAdvice` that turns exceptions into `ErrorResponse` |
| — | `ProblemDetailsResponseAdvice` | Rewrites an `ErrorResponse` with status ≥ 400 as RFC 9457 `application/problem+json` on `/api/v<major>` paths. Also sets `instance` on every problem detail that has none |

The *MDC* is the logging context: key-value pairs that appear on every log line of the request. Both context filters clear their thread-local value and MDC keys in a `finally` block, so a reused thread never carries a tenant into the next request. The clear always happens: a tenant set earlier on the same thread is gone once the filter finishes.

## More ways to use it

### Error responses

Throw a kit exception, and the handler picks the status from `getHttpStatus()`:

| Exception | Status | Logged |
|---|---|---|
| `ValidationException` | 400 | — |
| `ResourceNotFoundException` | 404 | — |
| `DuplicateRequestException` | 409 | — |
| `BusinessException` | 422 | — |
| `ServiceException` | 500 | ERROR |
| `IntegrationException` | 502 | ERROR |
| `AdharException` (other) | its `getHttpStatus()`, default 500 | — |
| Bean validation (`MethodArgumentNotValidException`, `ConstraintViolationException`, `HandlerMethodValidationException`) | 400, `fieldErrors` by field | — |
| Spring MVC exceptions (404 no handler, 405, 415, unreadable body, invalid API version, …) | the status Spring gives | ERROR if 5xx |
| Anything else | 500, fixed message | ERROR |

The body is `ErrorResponse` (`code`, `message`, `details`, `fieldErrors`, `validationErrors`, `requestId`, `path`, `timestamp`). The handler adds the request path and the request id from `CorrelationContext` (or else the `X-Request-ID` header). Messages are translated through `ErrorCatalog`, which reads the built-in `adhar-errors` bundle (English and French; code `XYZ` reads key `adhar.error.XYZ`). If your app has its own `MessageSource`, it becomes the bundle's parent, so you can add codes without replacing the catalog.

**Problem details always name the request.** A *problem detail* is the RFC 9457 error body (`title`, `status`, `detail`, `instance`). Every one that leaves through Spring MVC carries the request path as `instance`. That includes a `ProblemDetail` your controller returns, and the ones Spring Boot's own handler writes when `spring.mvc.problemdetails.enabled` is `true`. Spring Framework 7.1 no longer fills `instance` in by itself, so the kit does, whatever `adhar.commons.exception-handler.problem-details` is set to. An `instance` you set yourself is kept.

### Context off the request thread

`TenantContext` and `CorrelationContext` store values per thread (`ThreadLocal`). For listeners, jobs and other non-HTTP work, set and restore the value in one call:

```java
Order order = TenantContext.callWith("acme", () -> orderService.createOrder(request));
CorrelationContext.runWith(messageId, () -> handler.process(message));
```

Both save the old value, set the new one, and put the old one back in a `finally`.

### API versioning

A service serves each major version under `/api/v<major>`, using Spring's built-in API versioning (path segment 1). The full version in `API-Version` comes from, in order: `info.version` of the `api/v<major>/openapi.yaml` file on the classpath, then configuration, then `<major>.0.0` if the major is only mapped. To announce that a major is going away:

```yaml
adhar:
  commons:
    api-versioning:
      versions:
        v1:
          deprecated: 2026-09-01      # ISO date/date-time, epoch seconds, or true
          sunset: 2027-01-31          # the date v1 stops working
          successor: /api/v2          # defaults to the next major served
```

Requests under a deprecated `/api/v1` then get RFC 9745 `Deprecation`, RFC 8594 `Sunset` and `Link: </api/v2>; rel="successor-version"`. Two discovery routes are added: `GET /api` lists every major (`major`, `version`, `status`, `sunset`, `spec`), and `GET /api/v<major>/openapi.yaml` serves the shipped spec with an ETag.

`@ApiVersion` and `ApiVersionInterceptor` are deprecated. They still work on single endpoints. Under `/api/v<major>` a `deprecated` endpoint gets the same standard headers. Elsewhere the old behaviour applies (`X-API-Version`, `Deprecation: true`, `X-API-Deprecation-Message`, `Sunset`).

### How `@Idempotent` behaves

| Call | Outcome |
|---|---|
| First call | Key claimed, method runs, result kept for `ttl` seconds |
| Repeat after success, within the TTL | Kept result returned; the method does not run |
| Repeat while the first is still running | `DuplicateRequestException` → 409; the aspect never waits |
| First call threw | Key released, so the operation can be tried again |

The key is read as SpEL when it contains `#` (parameter names, `#p0`, `#a0`), as `{0}`-style index substitution, or as plain text. It is then namespaced as `<storage>::<class>.<method>::<key>`.

### Other building blocks

| Kind | Types |
|---|---|
| Envelopes | `ApiResponse<T>` (`success`, `error`, `withRequestId`), `PagedResult<T>` (`of`, `empty`, `singlePage`) |
| Base classes | `BaseEntity<ID>` (audit fields, `isNew`, `prePersist`, `preUpdate`), `BaseDTO`, `BaseRepository<T, ID>`, `BaseService<T, ID>`, `BaseController`, `BaseClient` |
| DDD markers | `@AggregateRoot`, `@ValueObject`, `@DomainEntity`, `@DomainService` |
| Events | `CloudEvent<T>`, `BaseCloudEvent`, `AdharCloudEvent<T>`, `KafkaCloudEvent<T>`, `DomainEvent`, the `CloudEventPublisher` interface; `@PublishEvent`, `@EventHandler`, `@EventPublisher` annotations |
| Validation | `@NotNullOrEmpty`, `ValidationUtils` |
| Utilities | `StringUtils`, `CollectionUtils`, `DateUtils`, `DateTimeUtils`, `CommonConstants` (header names) |
| Runtime detection | `FrameworkDetector`, `Framework`, `AdapterFactory` |

`BaseEntity` is a Lombok `@Data` class with no JPA annotations, and nothing calls `prePersist`/`preUpdate` for you. Add `@MappedSuperclass` and a listener yourself, or use [Persistence](/adhar-kit/modules/persistence). `@Data` puts the audit fields into `equals`/`hashCode`; override them where only the id should count.

**Logs.** The MDC keys `correlationId`, `requestId` and `tenantId` are what [Logging](/adhar-kit/modules/logging) reads to enrich log lines. Unhandled exceptions, `ServiceException` and `IntegrationException` log at ERROR with the stack trace. The catch-all 500 never puts the original exception text in the response body.

## Configuration

All keys bind to `AdharCommonsProperties` (`adhar.commons`).

| Property | Type | Default | What it does |
|---|---|---|---|
| `adhar.commons.exception-handler.enabled` | boolean | `true` | Registers `SpringGlobalExceptionHandler` and `ProblemDetailsResponseAdvice` |
| `adhar.commons.exception-handler.problem-details` | `versioned-api` \| `always` \| `never` | `versioned-api` | Which error responses become `application/problem+json` |
| `adhar.commons.error-catalog.enabled` | boolean | `true` | Registers the translated `ErrorCatalog` |
| `adhar.commons.idempotency.enabled` | boolean | `true` | Registers the idempotency store and aspect |
| `adhar.commons.correlation.enabled` | boolean | `true` | Registers `CorrelationIdFilter` |
| `adhar.commons.tenant.enabled` | boolean | `true` | Registers `TenantContextFilter` |
| `adhar.commons.api-versioning.enabled` | boolean | `true` | Sets up path-based versioning, its headers and endpoints |
| `adhar.commons.api-versioning.reject-mismatched-major` | boolean | `true` | Rejects a request whose `API-Version` names a different major than its path, with a 400 problem |
| `adhar.commons.api-versioning.spec-locations` | list | `classpath*:api/v*/openapi.yaml` | Where the shipped OpenAPI specs are found |
| `adhar.commons.api-versioning.endpoints.enabled` | boolean | `true` | Serves `GET /api` and `GET /api/v<major>/openapi.yaml` |
| `adhar.commons.api-versioning.versions.v<N>.version` | string | spec `info.version` | Full version reported for major N |
| `adhar.commons.api-versioning.versions.v<N>.deprecated` | string | — | Deprecation date, epoch seconds, or `true` |
| `adhar.commons.api-versioning.versions.v<N>.sunset` | string | — | Date the major stops working; must not be before `deprecated` |
| `adhar.commons.api-versioning.versions.v<N>.successor` | string | next major served | Successor URL for the `Link` header |
| `adhar.commons.api-versioning.versions.v<N>.deprecation-link` / `sunset-link` | URI | — | Documentation links (`rel="deprecation"` / `rel="sunset"`) |
| `adhar.commons.api-versioning.validate-request-version` | boolean | `false` | Old style: lets `ApiVersionInterceptor` reject a mismatching `X-API-Version` outside `/api/v<major>` |

When each part turns on:

- The exception handler needs `DispatcherServlet` and the servlet API. The filters need a web app and `jakarta.servlet.Filter`. Versioning needs a servlet app with Spring's `ApiVersionDeprecationHandler` on the classpath. The idempotency beans need AspectJ (`ProceedingJoinPoint`).
- Every bean is `@ConditionalOnMissingBean`, so your own bean of the same type replaces it.
- Unless you set `spring.mvc.apiversion.required` yourself, the kit marks the version as not required. Paths outside `/api/v<major>` are then not rejected for a missing version.
- A bad `versions.*` entry (wrong key, sunset before deprecation) fails startup.

## Limits

- **Calling from the same class skips `@Idempotent`.** It works through a Spring proxy. `this.createOrder(...)` runs the raw method, with no key claimed and no warning. The same happens silently when AspectJ is missing.
- **The default store is per JVM.** `InMemoryIdempotencyStore` does not share keys between replicas. For repeats across pods, register your own `IdempotencyStore` bean (its `begin` must be atomic).
- **The "in progress" marker expires with the TTL.** A method that runs longer than `ttl` can run twice. Set `ttl` above the slowest run you expect.
- **The in-memory store is never cleaned.** It holds result objects and replaces an expired entry only when the same key comes back. Call `purgeExpired()` on a schedule, or use a store with built-in expiry.
- **Thread-local values stay on their thread.** [Core](/adhar-kit/modules/core)'s `ContextPropagatingExecutor` carries the MDC, not `TenantContext`. Register a `ContextSnapshot` for the tenant if you need the value itself.
- **The event annotations are only labels.** Nothing in the kit handles `@PublishEvent`, `@EventHandler` or `@EventPublisher`.
- **Servlet only.** There is no WebFlux version of the filters, handler or versioning.
- Reading `info.version` from a shipped spec needs SnakeYAML on the classpath (Spring Boot has it). Without it, the version falls back to `<major>.0.0`.

## Next steps

- [Core](/adhar-kit/modules/core) — retry, async and the context-carrying executor
- [Logging](/adhar-kit/modules/logging) — uses the MDC keys these filters set
- [Persistence](/adhar-kit/modules/persistence) — auditing and multi-tenancy on `BaseEntity` and `TenantContext`
- [Concepts](/adhar-kit/concepts) — how modules, facades and toggles fit together
