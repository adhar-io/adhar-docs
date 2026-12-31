---
title: "Security"
section: "Modules"
order: 24
path: "/adhar-kit/modules/security"
---

# Security

`adhar-kit-security` makes a Spring Boot service check the login token on every request. It sets up Spring Security for you, turns token claims into roles, and adds `@RequiresRole` and `@RequiresPermission` for checks on methods. Extras you can turn on: rate limiting, API keys, a security audit log, issuing your own tokens with refresh, a public key endpoint (JWKS), and passing the caller's token on to other services.

Use it when a service accepts tokens from an identity provider such as Keycloak and must allow or deny access by role or permission.

## At a glance

| | |
| --- | --- |
| Artifact | `com.adhar.kit:adhar-kit-security` |
| Module toggle | `adhar.kit.modules.security` (default `true`) controls `adhar.getSecurity()`; when `false`, that call throws `IllegalStateException` |
| Module switch | `adhar.security.enabled` (default `true`) turns the module on or off |
| Facade | `adhar.getSecurity()` → `SecurityFacade`, plus the shortcuts `adhar.hasRole(..)`, `adhar.hasPermission(..)`, `adhar.currentUserId()`, `adhar.isAuthenticated()`. Beans you can inject: `SecurityService`, `JwtUtils`, and the opt-in `TokenRefreshService`, `ApiKeyService`, `SecurityAuditLogger`, `BearerTokenRelayInterceptor`, `JwksKeyManager` |
| Dependencies | Required: Spring Security, OAuth2 resource server, Spring MVC, AspectJ, Jackson. Optional: `jjwt` (token refresh), `spring-data-redis` (shared stores), `adhar-kit-dapr` (signing key from a secret store), OAuth2 client |
| Frameworks | Spring Boot (servlet stack) only. On other runtimes `SecurityFacade` has nothing behind it and denies everything |

## Use it

A **JWT** is a signed token that says who the caller is and what they may do; the parts inside it are **claims**. Your service is a **resource server**: it does not log people in, it only checks the token each request brings. An **authority** is one thing the caller is allowed, such as `ROLE_admin`.

### 1. Add the dependency

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-security</artifactId>
    <version>0.1.0</version>
</dependency>
```

### 2. Point it at your identity provider

```yaml
adhar:
  security:
    jwt:
      # Where to fetch the provider's public keys to check token signatures
      jwk-set-uri: https://keycloak.example.com/realms/adhar/protocol/openid-connect/certs
      authorities-claim-name: groups      # the claim that lists the caller's roles
    authorization:
      permit-all:
        - /v3/api-docs/**                 # open to anyone
      authorities:
        "/admin/**": [ROLE_admin]         # only callers with ROLE_admin
```

`/actuator/health`, `/actuator/health/**` and `/actuator/info` are open by default (`permit-health-endpoints`), so Kubernetes probes work. Every other path that is not listed needs a valid token.

The `jwtAuthenticationConverter` bean reads `authorities-claim-name` and adds the prefix `ROLE_`, so a claim value `admin` becomes the authority `ROLE_admin`. URL `authorities` rules compare the full string; `hasRole` accepts either form.

> **Check:** `curl -i localhost:8080/api/orders` without a token returns `401`. With `-H "Authorization: Bearer $TOKEN"` it passes.

### 3. Check access on methods

```java
package com.example.orders;

import com.adhar.kit.security.SecurityFacade;
import com.adhar.kit.security.annotation.CheckMode;
import com.adhar.kit.security.annotation.RequiresPermission;
import com.adhar.kit.security.annotation.RequiresRole;
import com.adhar.kit.security.exception.AccessDeniedException;
import org.springframework.stereotype.Service;

@Service
@RequiresRole("ORDERS_USER")                       // every method needs this, unless it says otherwise
public class OrderAdminService {

    private final OrderRepository orders;
    private final SecurityFacade security = SecurityFacade.getInstance();

    public OrderAdminService(OrderRepository orders) {
        this.orders = orders;
    }

    @RequiresRole("ADMIN")                         // replaces the class-level @RequiresRole
    public void deleteOrder(Long id) {
        orders.deleteById(id);
    }

    @RequiresRole(value = {"AUDITOR", "COMPLIANCE"}, mode = CheckMode.ALL_OF)
    public Report complianceReport() {
        return orders.buildComplianceReport();
    }

    @RequiresPermission({"order:read", "order:export"})   // ANY_OF by default
    public byte[] exportOrders() {
        return orders.exportAll();
    }

    // Rules that depend on the data: check in code with the facade.
    public Order view(Long id) {
        Order order = orders.findById(id).orElseThrow();
        String caller = security.getCurrentUserId();
        if (!order.getOwnerId().equals(caller) && !security.hasPermission("order:read:any")) {
            throw new AccessDeniedException("order " + id + " is not owned by " + caller);
        }
        return order;
    }
}
```

How the checks work:

| Rule | What happens |
| --- | --- |
| Method vs class | For each annotation type, the method's annotation wins; the class's applies only when the method has none |
| Role and permission | Roles are checked first, then permissions; when both apply, both must pass |
| `mode` | `CheckMode.ANY_OF` (default) or `CheckMode.ALL_OF` |
| `hasRole("ADMIN")` | Matches authority `ADMIN` or `ROLE_ADMIN` |
| `hasPermission("order:read")` | Matches authority `order:read` or `SCOPE_order:read` |
| `getCurrentUserId()` | The JWT `sub` claim, otherwise `Authentication.getName()` |
| `getCurrentUsername()` | The `jwt.username-claim-name` claim, falling back to `sub` |
| `getCurrentUserRoles()` | Every authority with `ROLE_` removed |

### 4. Return 403, not 500

The module has no `@ControllerAdvice`, so an `AccessDeniedException` from the annotations comes back as `500`. Map it to `403`:

```java
package com.example.web;

import com.adhar.kit.security.exception.AccessDeniedException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class AuthorizationExceptionHandler {

    @ExceptionHandler(AccessDeniedException.class)
    ProblemDetail onAccessDenied(AccessDeniedException ex) {
        // The message names the required roles; do not send it to the caller.
        return ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN, "Forbidden");
    }
}
```

## How it works

```diagram
nkc-security-layers
```

Each request passes through these layers in order:

- **Servlet filters** run first. `RateLimitingFilter` (order `HIGHEST_PRECEDENCE + 10`) and `ApiKeyAuthenticationFilter` (`+ 20`) are added on `/*`, ahead of Spring Security, only when turned on.
- **The filter chain** decides whether a request may come in. It is `STATELESS`: no `HttpSession`, every request brings its own token. Its rules apply in this order: health endpoints, `permit-all`, `authenticated`, `authorities`, then "everything else needs a token". The first match wins. Token checking is set up only when `issuer-uri` or `jwk-set-uri` is set.
- **The aspect** decides whether the logged-in caller may call a method. `AccessControlAspect` reads `@RequiresRole` / `@RequiresPermission` on the method, else on the class. On failure it throws `com.adhar.kit.security.exception.AccessDeniedException`.
- **The facade** answers the same questions from plain code. The `securityService` bean plugs a `SpringSecurityAdapter` into the `SecurityFacade` singleton, which reads `SecurityContextHolder` on every call.

The module also turns on `@EnableMethodSecurity`, so Spring's own `@PreAuthorize` works next to the kit annotations.

## More things you can do

### Pass the caller's token on

With `token-relay.enabled: true`, add the interceptor to a client. It copies the incoming `Bearer` header to the outgoing request, unless that request already sets `Authorization`.

```java
import com.adhar.kit.security.relay.BearerTokenRelayInterceptor;
import org.springframework.context.annotation.Bean;
import org.springframework.web.client.RestClient;

@Bean
RestClient inventoryClient(RestClient.Builder builder, BearerTokenRelayInterceptor relay) {
    return builder.baseUrl("http://inventory").requestInterceptor(relay).build();
}
```

### Let machines log in with API keys

Configure the SHA-256 hex hash of each key, never the key itself (`printf '%s' "$KEY" | sha256sum`). Roles become authorities exactly as written; no `ROLE_` prefix is added.

```yaml
adhar:
  security:
    api-key:
      enabled: true
      header-name: X-API-Key
      keys:
        - key-hash: <sha256-hex-of-key>
          principal: billing-job       # the caller's name
          roles: [ROLE_BATCH]
```

A request without the header goes on to the other checks. An unknown key gets `401` with a JSON body.

### Issue your own tokens

`TokenRefreshService` issues pairs of tokens: a short-lived access token and a longer-lived refresh token. Each refresh gives a new refresh token (**rotation**), and reusing an old one is caught. Tokens are signed with HMAC (a shared secret). The service signs with JJWT, which the module marks as optional, so add it:

```xml
<dependency>
    <groupId>io.jsonwebtoken</groupId>
    <artifactId>jjwt-api</artifactId>
    <version>0.12.6</version>
</dependency>
<dependency>
    <groupId>io.jsonwebtoken</groupId>
    <artifactId>jjwt-impl</artifactId>
    <version>0.12.6</version>
    <scope>runtime</scope>
</dependency>
<dependency>
    <groupId>io.jsonwebtoken</groupId>
    <artifactId>jjwt-jackson</artifactId>
    <version>0.12.6</version>
    <scope>runtime</scope>
</dependency>
```

```yaml
adhar:
  security:
    token-refresh:
      enabled: true
      secret: ${TOKEN_SECRET}   # at least 32 characters
```

```java
import com.adhar.kit.security.service.TokenRefreshService;
import com.adhar.kit.security.service.TokenRefreshService.TokenResponse;
import java.util.Map;
import org.springframework.stereotype.Service;

@Service
public class SessionTokens {

    private final TokenRefreshService tokens;

    public SessionTokens(TokenRefreshService tokens) {
        this.tokens = tokens;
    }

    public TokenResponse login(String userId) {
        return tokens.createTokenPair(userId, Map.of("tenant", "acme"));
    }

    public TokenResponse refresh(String refreshToken) {
        return tokens.refreshAccessToken(refreshToken);   // gives a new refresh token too
    }

    public void logoutEverywhere(String userId) {
        tokens.revokeAllUserTokens(userId);
    }
}
```

Using a refresh token that was already replaced cancels its whole family and throws `TokenRefreshException`. `SecurityFacade.generateToken`, `validateToken` and `extractUserId` use this service; without it they throw or return `false`/`null`. For `store: redis` (rate limits or refresh tokens), add `spring-boot-starter-data-redis` so a `StringRedisTemplate` bean exists.

## Configuration

All keys are under `adhar.security`.

| Property | Type | Default | What it does |
| --- | --- | --- | --- |
| `enabled` | boolean | `true` | Turns the whole module on or off |
| `jwt.enabled` | boolean | `true` | Creates the `JwtDecoder` |
| `jwt.issuer-uri` | String | — | Token issuer; its discovery document is fetched at startup |
| `jwt.jwk-set-uri` | String | — | Public key set; keys are fetched on first use. Wins over `issuer-uri` |
| `jwt.audience` | List | empty | Read only by `JwtUtils.validateAudience`; **not checked** by the decoder |
| `jwt.authorities-claim-name` | String | `authorities` | Claim turned into authorities (with `ROLE_` prefix) |
| `jwt.username-claim-name` / `name-claim-name` / `email-claim-name` | String | `sub` / `name` / `email` | Claims read by `getCurrentUsername()` and `JwtUtils.extract*` |
| `jwt.additional-claims` | List | empty | Claims returned by `JwtUtils.extractAdditionalClaims` |
| `oauth2.enabled` | boolean | `true` | Adds token checking to the chain (needs a JWT endpoint) |
| `authorization.enabled` | boolean | `true` | Applies URL rules; when `false`, the chain adds no `authorizeHttpRequests` block |
| `authorization.permit-health-endpoints` | boolean | `true` | Opens `/actuator/health`, `/actuator/health/**`, `/actuator/info` |
| `authorization.permit-all` | List | empty | Paths open to anyone |
| `authorization.authenticated` | List | empty | Paths that need any valid token |
| `authorization.authorities` | Map&lt;String, List&gt; | empty | Path → authorities needed (any one of them) |
| `cors.enabled` | boolean | `true` | Creates `CorsConfigurationSource` and `CorsFilter` for `/**` |
| `cors.allowed-origins` | List | empty (`*`) | Websites allowed to call you from a browser; empty means `*` |
| `cors.allowed-methods` / `allowed-headers` / `exposed-headers` | List | `GET, POST, PUT, DELETE, OPTIONS` / `*` / empty | Methods, request headers, headers the browser may read |
| `cors.allow-credentials` | boolean | `true` | Applied only when `allowed-origins` is set |
| `cors.max-age` | long | `3600` | Seconds the browser may cache the CORS answer |
| `csrf.enabled` | boolean | `false` | CSRF protection with a cookie JavaScript can read (`CookieCsrfTokenRepository.withHttpOnlyFalse()`). Turn it on for browser apps that log in with cookies |
| `csrf.ignore-ant-matchers` | List | empty | Paths without CSRF checks |
| `rbac.enabled` | boolean | `true` | Creates `AccessControlAspect` (the method annotations) |
| `rate-limit.enabled` | boolean | `false` | Creates `RateLimitingFilter` |
| `rate-limit.max-requests` | int | `100` | Requests per window per client |
| `rate-limit.window-seconds` | int | `60` | Window length |
| `rate-limit.store` / `redis-key-prefix` | String | `memory` / `adhar:security:ratelimit:` | Where counts are kept (`memory` or `redis`) and the key prefix |
| `api-key.enabled` | boolean | `false` | Creates `ApiKeyService` and its filter |
| `api-key.header-name` | String | `X-API-Key` | Header that carries the key |
| `api-key.keys[].key-hash` / `.principal` / `.roles` | String / String / List | — | One entry per accepted key |
| `audit.enabled` | boolean | `false` | Creates `SecurityAuditLogger` and `Slf4jAuditEventSink` |
| `audit.log-successful-auth` / `log-failed-auth` / `log-logout` | boolean | `true` | Which events to record |
| `token-refresh.enabled` | boolean | `false` | Creates `TokenRefreshService` |
| `token-refresh.secret` | String | — | HMAC key, at least 32 characters |
| `token-refresh.access-token-validity-seconds` / `refresh-token-validity-seconds` | long | `900` / `604800` | How long each token lasts |
| `token-refresh.rotate-refresh-tokens` | boolean | `true` | Gives a new refresh token on each use |
| `token-refresh.store` / `redis-key-prefix` | String | `memory` / `adhar:security:refresh:` | Where refresh tokens are kept (`memory` or `redis`) and the key prefix |
| `jwks.enabled` | boolean | `false` | Creates `JwksKeyManager` and `JwksController` |
| `jwks.path` | String | `/.well-known/jwks.json` | Where the public key set is served |
| `jwks.key-size` / `retain-keys` | int | `2048` / `1` | RSA key size; old keys kept after `rotate()` |
| `token-relay.enabled` / `header-name` | boolean / String | `false` / `Authorization` | Creates `BearerTokenRelayInterceptor`; incoming header to pass on |
| `dapr.secret-store` / `jwt-secret-name` | String | `secretstore` / — | When the name is set (with `adhar-kit-dapr` and `adhar.dapr.enabled=true`), the token-refresh secret is read from Dapr and replaces `token-refresh.secret` |

## Operations

- **Rate limiting.** Each response has `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`. When a client is over the limit, the filter returns `429` with `Retry-After` and a JSON body. Clients are told apart by the first `X-Forwarded-For` entry, then `X-Real-IP`, then the connection address.
- **Audit.** `SecurityAuditLogger` listens for Spring Security login-success, bad-password, locked-account and logout events. It writes one JSON line per event to the `SECURITY_AUDIT` logger (`WARN` for failures, `INFO` otherwise). Call `logCustomEvent(..)` for your own events. Replace the `AuditEventSink` bean to store them somewhere lasting.
- **Startup.** With only `issuer-uri`, an unreachable identity provider stops the app from starting. `jwk-set-uri` waits until the first request. With authorization on and no JWT endpoint, the module logs a warning, because no request can log in.
- **It denies when unsure.** The facade, the aspect and the chain all deny on error. With nothing behind it, `SecurityFacade` returns `false`/`null`/empty for checks and throws `IllegalStateException` from `generateToken` and `encodePassword`.
- **Replacing beans.** Every bean steps aside for yours. Your own `SecurityFilterChain` replaces the default completely: URL rules, CORS, CSRF and token checking.

## Limits

- **Calls inside the same class skip the annotations.** The aspect runs in a Spring AOP proxy. `this.deleteOrder(id)`, private methods, and `final` methods under CGLIB are never checked. Call through the injected bean, or check in code with the facade.
- **Audience is not checked.** The decoder has no extra `OAuth2TokenValidator`. Call `JwtUtils.validateAudience(jwt)` yourself, or supply a `JwtDecoder` with an audience validator.
- **The default chain does not name the converter.** It calls `oauth2ResourceServer().jwt()` and relies on Spring Security finding the `jwtAuthenticationConverter` bean. Check the authorities on a real token (`getCurrentUserRoles()`). If they are not what `authorities-claim-name` suggests, set the converter on your own chain.
- **The API-key filter sits outside the chain.** It sets `SecurityContextHolder` before Spring Security runs. Cover API-key routes with an integration test. If the caller does not reach your endpoint, add `ApiKeyAuthenticationFilter` inside your own chain with `http.addFilterBefore(..)`.
- **Your own tokens and your provider's tokens are different.** Tokens from `TokenRefreshService` are HMAC-signed, so they do not pass the `jwk-set-uri` check. Without a 32-character secret, each instance makes up a random one, so tokens break across pods and restarts.
- **The JWKS endpoint needs a permit rule** (`permit-all: [/.well-known/jwks.json]`). Its RSA keys are made in memory at startup, so they change on restart and differ per pod.
- **In-memory stores are per pod.** Rate-limit windows and refresh-token families reset on restart; use `store: redis` to share them. `X-Forwarded-For` is trusted as sent, so put the service behind a proxy that overwrites it.
- **Session login does not work.** The chain is `STATELESS`. Every request must bring a bearer token or API key.
- **Some keys are accepted but do nothing.** `headers.*`, `csp.*`, `authentication.*`, the OAuth2 client fields (`oauth2.client-id`, `token-uri`, …), `authorization.decision-manager`, `authorization.access-denied-handler` and the `csrf` cookie/header fields are not read by any auto-configured bean. Response headers are Spring Security's defaults.
- **`adhar.security.enabled: false` does not mean "no security".** Spring Boot's own security setup takes over, with its generated default user.

## Next steps

- [GraphQL](/adhar-kit/modules/graphql) — reads the `Authentication` this module populates for field authorization.
- [Dapr](/adhar-kit/modules/dapr) — the secret store behind `dapr.jwt-secret-name`.
- [Platform services](/docs/core-concepts/platform-services) — Keycloak, the identity provider to point `jwk-set-uri` at.
- [Concepts](/adhar-kit/concepts) — module toggles, auto-configuration and the facade model.
