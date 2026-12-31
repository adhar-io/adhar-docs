---
title: "GraphQL"
section: "Modules"
order: 22
path: "/adhar-kit/modules/graphql"
---

# GraphQL

`adhar-kit-graphql` adds safety limits to a Spring for GraphQL endpoint. It rejects queries that are too deep or too big before any of your code runs. It can also rate-limit each client by query cost, allow only known queries, cache Apollo persisted queries, check an `@auth` rule on fields, turn exceptions into safe errors, and register your batch loaders for every request. Use it when you expose GraphQL to clients you do not control.

## At a glance

| | |
| --- | --- |
| Artifact | `com.adhar.kit:adhar-kit-graphql` |
| Module toggle | `adhar.kit.modules.graphql` (default `false`) gates `adhar.getGraphQl()` |
| Module switch | `adhar.graphql.enabled` (default `true`) gates `GraphQlAutoConfiguration` |
| Entry points | `DataLoaderRegistrar`, `GraphQlSchemaRegistry`, `PaginationUtils`, `InputValidator` (beans and helpers); `GraphQlFacade` |
| Dependencies | Required: `adhar-kit-commons`. Optional, and you add them: `spring-boot-starter-graphql` (the auto-configuration needs `graphql.GraphQL` and `RuntimeWiringConfigurer`), `spring-boot-starter-security` (introspection gate, `@auth`), `spring-boot-starter-validation` (`InputValidator`), `micrometer-core` (resolver timer) |
| Frameworks | Spring Boot (Spring for GraphQL) for everything that runs on a request. `PaginationUtils`, `QueryCostEstimator` and `GraphQlSchemaRegistry` have no Spring dependency |

## Quick start

**1. Add the module and Spring for GraphQL.** Add `spring-boot-starter-security` too if you use `@auth` or want introspection blocked.

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-graphql</artifactId>
    <version>0.1.0</version>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-graphql</artifactId>
</dependency>
```

> **Note:** `adhar-kit-parent` sets `graphql-java.version` to 26.2, above the 26.1 that Spring Boot 4.2 picks. Older graphql-java releases carry a copy of Guava with a HIGH CVE that fails the platform's image scan. `adhar-kit-bom` does not set it. Without the kit parent, set `<graphql-java.version>26.2</graphql-java.version>` if your parent is `spring-boot-starter-parent`, or manage `com.graphql-java:graphql-java` 26.2 in your `<dependencyManagement>`.

**2. Set the limits in `application.yaml`.**

```yaml
adhar:
  graphql:
    max-query-depth: 10            # deeper queries are rejected before any resolver runs
    max-query-complexity: 200      # one point per field; bigger queries are rejected
    introspection-enabled: false   # hide __schema/__type (enforced only with Spring Security present)
    rate-limit:
      enabled: true                # each client gets a bucket of points
      capacity: 1000               # bucket size
      refill-per-second: 100.0     # points added back each second
      client-id-header: X-Client-Id
```

**3. Write a normal Spring for GraphQL controller.** The limits apply to it with no extra code.

```java
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.stereotype.Controller;

@Controller
public class ProductGraphQlController {

    private final ProductRepository products;

    public ProductGraphQlController(ProductRepository products) {
        this.products = products;
    }

    @QueryMapping
    public Product product(@Argument Long id) {
        return products.findById(id).orElse(null);
    }
}
```

> **Check:** send a query nested more than 10 levels deep. The response is HTTP 200 with an `errors` entry and no data, and your resolver never runs.

## How it works

Every guard is a Spring for GraphQL `WebGraphQlInterceptor` or a graphql-java `Instrumentation` bean, and Spring Boot picks them up automatically. Interceptors run before the query starts. The depth and size limits run after the query is parsed, before any data fetcher (resolver). `@auth` is checked as each protected field is fetched.

```diagram
nkb-graphql-request-path
```

| Stage | Component | Present when | On rejection |
| --- | --- | --- | --- |
| Interceptor | `PersistedQueryInterceptor` | `persisted-queries.enabled=true` | `PersistedQueryNotFound` error for an unknown hash; an error when the hash does not match |
| Interceptor | `AllowedQueryInterceptor` | `allow-list.enabled=true` | `QueryNotAllowed` error (`code: QUERY_NOT_ALLOWED`) |
| Interceptor | `QueryCostRateLimitInterceptor` | `rate-limit.enabled=true` | `RateLimited` error (`code: RATE_LIMITED`, with `cost`) |
| Interceptor | `GraphQlSecurityInterceptor` | Spring Security on the classpath | Fails the request with `SecurityException` (introspection off, or anonymous with `require-authentication`) |
| Before execution | `QueryComplexityInstrumentation` (graphql-java `MaxQueryDepthInstrumentation` + `MaxQueryComplexityInstrumentation`) | Always | `AbortExecutionException`; no resolver runs |
| Field fetch | `FieldAuthorizationInstrumentation` | Spring Security on the classpath and `security.field-authorization-enabled=true` | That field is `null` with an `UNAUTHORIZED` error; the other fields still resolve |
| Field fetch | `ResolverTracingInstrumentation` | `tracing.enabled=true` and a `MeterRegistry` | — |

The module sets no order between its interceptors.

> **Warning:** a rejected query still returns **HTTP 200** with an `errors` array. Clients must check `errors`, not the status code. The one exception is `GraphQlSecurityInterceptor`: its `SecurityException` fails the whole request before execution, so the client gets an HTTP error response and no `errors` array.

## More ways to use it

### Batch loading

Without batching, a list of 50 products makes 50 separate supplier lookups (the "N+1" problem). A *batch loader* collects those ids and loads them in one call. Register loaders on the injected `DataLoaderRegistrar` bean. Spring for GraphQL calls `registerDataLoaders` once per request, so each request gets fresh `DataLoader`s (the batching window and cache last one request). The `BatchLoaderFunction` itself is shared, so it must be thread-safe.

```java
import com.adhar.kit.graphql.dataloader.DataLoaderRegistrar;
import graphql.schema.DataFetchingEnvironment;
import jakarta.annotation.PostConstruct;
import org.dataloader.DataLoader;
import org.springframework.graphql.data.method.annotation.SchemaMapping;
import org.springframework.stereotype.Controller;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.function.Function;
import java.util.stream.Collectors;

@Controller
public class SupplierGraphQlController {
    private final DataLoaderRegistrar registrar;
    private final SupplierRepository suppliers;

    public SupplierGraphQlController(DataLoaderRegistrar registrar, SupplierRepository suppliers) {
        this.registrar = registrar;
        this.suppliers = suppliers;
    }

    @PostConstruct
    void registerLoaders() {
        registrar.registerBatchLoader("supplierById", (List<Long> ids) -> {
            Map<Long, Supplier> found = suppliers.findAllById(ids).stream()
                    .collect(Collectors.toMap(Supplier::getId, Function.identity()));
            // Same size and order as ids, null for misses.
            return CompletableFuture.completedFuture(ids.stream().map(found::get).toList());
        });
    }

    @SchemaMapping(typeName = "Product", field = "supplier")
    public CompletableFuture<Supplier> supplier(Product product, DataFetchingEnvironment env) {
        DataLoader<Long, Supplier> loader = env.getDataLoader("supplierById");
        return loader.load(product.getSupplierId());
    }
}
```

Return the future. Calling `.join()` in the resolver brings N+1 back. `CompositeBatchLoaderRegistry` is the `BatchLoaderRegistry` bean, so `@BatchMapping` and `forName(...)` registrations end up in the same per-request registry.

### Field-level access rules

Declare the directive in your schema and mark protected fields:

```text
directive @auth(roles: [String!]) on FIELD_DEFINITION

type Product {
  id: ID!
  name: String!
  costPrice: Float! @auth(roles: ["PRICING_ADMIN"])
}
```

- Roles match with or without the `ROLE_` prefix on either side.
- An empty role list requires only a logged-in caller.
- The check reads `SecurityContextHolder` on the thread that runs the fetcher. Work you hand to your own thread pool loses the login.

### Pagination and validation

```java
PaginationUtils.Connection<Product> page = PaginationUtils.fromList(products, 20, afterCursor);
InputValidator.ValidationResult result = inputValidator.validate(createProductInput);  // Jakarta Validation
if (!result.isValid()) { /* result.errors(): field + message */ }
```

Cursors are Base64-encoded offsets. They stay correct only while the list order stays the same. `fromList` throws `IllegalArgumentException` for a negative `first` and does not cap it; set your own page-size limit.

### Errors

`GraphQlExceptionResolver` maps exceptions thrown by data fetchers (after unwrapping `CompletionException`):

| Exception | Error type | Message |
| --- | --- | --- |
| `IllegalArgumentException` | `BAD_REQUEST` | The exception message |
| `SecurityException` | `UNAUTHORIZED` | `Access denied` |
| `UnsupportedOperationException` | `FORBIDDEN` | `Operation not permitted` |
| Simple class name containing `NotFoundException`, `EntityNotFoundException` or `NoSuchElement` | `NOT_FOUND` | The exception message |
| Anything else | `INTERNAL_ERROR` | `An internal error occurred` (logged at ERROR) |

### The facade

`GraphQlFacade.getInstance()` creates its own `GraphQlSchemaRegistry`, `DataLoaderRegistrar`, `InputValidator` and default `GraphQlProperties`. They are **not** the Spring beans. A loader registered through `adhar.getGraphQl().registerBatchLoader(...)` never reaches a request, and `getProperties()` ignores your configuration. Use the facade for `paginate` and `validate`; inject the beans for everything else.

## Monitoring

- **Metrics:** with `tracing.enabled`, the module records the timer `graphql.resolver`, tagged `parent` and `field`. It emits nothing else.
- **Health:** `GraphQlFacade.health()` counts the facade's own registries, not the beans, so it does not reflect your app.
- **Startup:** `AllowedQueryRegistry` loads the allow-list folder at startup even when the allow-list is off. Look for `Registering GraphQL field-level authorization instrumentation` in the log to confirm `@auth` is active.
- **Client identity for rate limits:** the client-id header, then the logged-in user, then the remote address, then one shared `anonymous` bucket.

## Configuration

| Property | Type | Default | What it does |
| --- | --- | --- | --- |
| `adhar.graphql.enabled` | boolean | `true` | Registers the module's beans |
| `adhar.graphql.introspection-enabled` | boolean | `false` | Allows `__schema`/`__type` queries (enforced by `GraphQlSecurityInterceptor`) |
| `adhar.graphql.max-query-depth` | int | `10` | Deepest nesting allowed |
| `adhar.graphql.max-query-complexity` | int | `200` | Most fields allowed (one point each) |
| `adhar.graphql.security.require-authentication` | boolean | `false` | Rejects anonymous requests |
| `adhar.graphql.security.field-authorization-enabled` | boolean | `true` | Enforces `@auth` |
| `adhar.graphql.persisted-queries.enabled` | boolean | `false` | Apollo automatic persisted queries (clients send a hash instead of the full text) |
| `adhar.graphql.persisted-queries.max-cache-size` | int | `1000` | Query texts kept |
| `adhar.graphql.allow-list.enabled` | boolean | `false` | Rejects queries not on the allow-list |
| `adhar.graphql.allow-list.location` | string | `graphql/allowed-queries` | Classpath folder of `*.graphql` / `*.gql` files |
| `adhar.graphql.rate-limit.enabled` | boolean | `false` | A bucket of points per client, charged by query cost |
| `adhar.graphql.rate-limit.capacity` | long | `1000` | Bucket size |
| `adhar.graphql.rate-limit.refill-per-second` | double | `100.0` | Points added back each second |
| `adhar.graphql.rate-limit.client-id-header` | string | `X-Client-Id` | Header that names a client |
| `adhar.graphql.rate-limit.max-clients` | int | `10000` | Buckets kept (least recently used go first) |
| `adhar.graphql.tracing.enabled` | boolean | `false` | Times each resolver into a Micrometer timer |
| `adhar.graphql.tracing.apollo-tracing-enabled` | boolean | `false` | Adds the Apollo `tracing` extension to responses |
| `adhar.graphql.tracing.include-trivial-data-fetchers` | boolean | `false` | Also times plain property fetchers |
| `adhar.graphql.cors-enabled` | boolean | `true` | Accepted but not used by the module |
| `adhar.graphql.pagination.default-page-size` | int | `20` | Accepted and logged only; `PaginationUtils` does not read it |
| `adhar.graphql.pagination.max-page-size` | int | `100` | Accepted and logged only; not enforced |

Every bean is `@ConditionalOnMissingBean`, so your own bean replaces the default.

## Limits

- The size limit counts fields (one point per field, fragments expanded). It is not a cost estimate. Pair it with `rate-limit` to control load.
- Without Spring Security on the classpath, `@auth` and the introspection gate do nothing and raise no error.
- The allow-list accepts any request whose operation name matches an allowed operation, whatever the query text. Clients choose the operation name, so treat the allow-list as a guard against mistakes, not as access control.
- A rate-limit bucket that was dropped comes back full. A client that rotates `X-Client-Id` values beyond `max-clients` escapes the limit.
- `adhar-kit-test-commons` has no GraphQL helpers; use Spring for GraphQL's `GraphQlTester`.

## Next steps

- [Security](/adhar-kit/modules/security) — the `Authentication` that `@auth` reads
- [Persistence](/adhar-kit/modules/persistence) — the data layer your batch loaders query
- [Cache](/adhar-kit/modules/cache) — results that must outlive one request
- [Concepts](/adhar-kit/concepts) — module toggles and the facade
