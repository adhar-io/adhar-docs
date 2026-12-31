---
title: "Config"
section: "Modules"
order: 12
path: "/adhar-kit/modules/config"
---

# Config

`adhar-kit-config` collects settings from several places (environment variables, files, Vault, Consul, mounted ConfigMaps, Dapr stores) into one list of keys and values. When two places set the same key, the one with the higher priority wins. It also decrypts `ENC(...)` values, checks required keys at startup, tells your code when a value changes, and offers percentage feature flags. Use it when a service reads settings from more than one place, or holds secrets you do not want in plain text.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-config` (package `com.adhar.kit.config`) |
| Module toggle | `adhar.kit.modules.config` (default `true`) gates `adhar.getConfig()` |
| Module switch | `adhar.config.enabled` (default `true`) gates `ConfigAutoConfiguration` |
| Facade | `ConfigFacade` (read-only); `ConfigManager` does the merging |
| Required dependencies | `spring-boot-starter`, `adhar-kit-commons` |
| Optional dependencies | `adhar-kit-dapr` (Dapr sources), `spring-boot-starter-actuator` (`adharconfig` endpoint), Spring Cloud context (scheduled refresh), Spring Cloud Config / Vault, Jasypt |
| Frameworks | `ConfigManager` and the sources are plain Java. `ConfigFacade` works anywhere: with no linked `ConfigManager` it reads system properties and environment variables. Source wiring, validation, refresh and the endpoint are Spring Boot auto-configuration |

## Quick start

**1. Add the module.**

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-config</artifactId>
    <version>0.1.0</version>
</dependency>
```

**2. Declare where settings come from, in `application.yaml`.** Each entry under `sources` has a name you choose.

```yaml
adhar:
  config:
    sources:
      app-file:
        type: file
        location: classpath:app.yml        # a file of your own settings
      orders-vault:
        type: vault
        location: https://vault.internal:8200
        prefix: secret/orders              # the Vault path to read
        priority: 150                      # higher wins; the default is 100
        auth:
          token: ${VAULT_TOKEN}
          kvVersion: "2"
    validation:
      required:
        - api.key                          # startup fails if no source has this key
```

**3. Read the merged values.**

```java
import com.adhar.kit.config.manager.ConfigManager;
import org.springframework.stereotype.Service;

@Service
public class PaymentSettings {

    private final String apiKey;
    private final int poolSize;

    public PaymentSettings(ConfigManager config) {
        this.apiKey = config.getRequiredProperty("api.key", String.class);       // IllegalArgumentException if absent
        this.poolSize = config.getProperty("database.pool.size", Integer.class, 10); // 10 if absent
    }
}
```

> **Check:** with Actuator on the classpath, `GET /actuator/adharconfig` lists both sources under `sources`, with their health.

## How it works

`ConfigManager` keeps a list of sources sorted by priority. It loads each source's keys, lowest priority first, into one map. So a higher-priority source replaces single keys. Merging is per key, not deep. Reads are map lookups. Sources are contacted only when a source is added and on refresh.

```diagram
nkb-config-sources
```

> **Warning:** `ConfigManager` sits **next to** Spring's `Environment`, not inside it. It adds no `PropertySource`. So `@Value`, `@ConfigurationProperties` and `Environment` never see the Vault, Consul or ConfigMap sources declared here. In the other direction, `application.yml` is not in `ConfigManager` unless you declare it as a `file` source: the environment source reads `System.getenv()` only.

Source types:

| `type` | Source | `auth` keys |
|---|---|---|
| `file` | `FileConfigSource` (`classpath:` or a file path) | — |
| `vault` | `VaultConfigSource` | `token`, `namespace`, `kvVersion` (default `2`) |
| `consul` | `ConsulConfigSource` | `token` |
| `configmap`, `k8s` | `ConfigMapConfigSource` over a mounted folder | `watch` (default `false`) |
| `environment` | Ignored; the environment source is always added | — |
| `springcloud` | Only logged; Spring Cloud Config stays on its own path | — |

Each source entry has `type`, `location`, `prefix`, `priority` (default `100`), `enabled` and an `auth` map. Any `ConfigSource` bean is added too.

## More ways to use it

### Read through the facade

`ConfigFacade` reads values as text or simple types: `get`, `getOptional`, `getInt`, `getLong`, `getBoolean`, `getDouble`, `getPropertiesWithPrefix`, `containsKey`, `refresh`. `configManager.getPropertiesWithPrefix("database.")` returns every key under a prefix as a map.

### React to changes

Put `@RefreshConfig` on a method of any bean:

```java
import com.adhar.kit.config.annotation.RefreshConfig;
import com.adhar.kit.config.manager.ConfigManager;
import org.springframework.stereotype.Service;

@Service
public class PricingClient {

    private final ConfigManager config;
    private volatile int timeoutMs;          // written on the refresh thread

    public PricingClient(ConfigManager config) {
        this.config = config;
    }

    @RefreshConfig(keys = "pricing.timeout-ms", refreshOnStartup = true)
    void reload() {
        timeoutMs = config.getProperty("pricing.timeout-ms", Integer.class, 5000);
    }
}
```

`RefreshConfigBeanPostProcessor` registers each annotated method as a `ConfigChangeListener` and calls it by reflection, so private methods and same-class calls work. Rules:

- The method takes no arguments, or `(String key, Object oldValue, Object newValue)`. Any other signature is skipped with a warning.
- `keys` must match exactly. `prefix` matches the start of the key. With neither, every change matches.
- It runs **once per matching changed key**, so it must be safe to run more than once.
- `refreshOnStartup = true` calls a no-argument method once when the bean starts.

### Validate

At startup, `ConfigValidationRunner` checks `adhar.config.validation.required` and `patterns` against the merged map. With `fail-on-error`, it throws `IllegalStateException`. You can also check in code:

```java
import com.adhar.kit.config.validator.ConfigValidator;

ConfigValidator validator = new ConfigValidator();   // the add* methods return void
validator.addRequiredProperty("api.key");
validator.addPatternRule("database.url", "^jdbc:.*");
validator.addRangeRule("server.port", 1, 65535);
List<String> errors = validator.validate(configManager.getPropertiesWithPrefix(""));
```

### Feature flags

Turn them on with `adhar.config.feature-flags.enabled=true` and describe each flag:

```yaml
adhar:
  config:
    feature-flags:
      enabled: true
      flags:
        new-checkout:
          rollout-percentage: 20     # about 1 in 5 users
          deny-list: [user-42]       # never on for these users
```

```java
boolean on = featureFlagService.isEnabled("new-checkout", userId);
```

The deny list wins, then the allow list, then `enabled`, then a stable hash of the user against `rollout-percentage`. A partial rollout checked with no user key is off.

### Encrypted values

`encrypt(...)` writes `ENC(v2:<base64(iv + ciphertext + tag)>)`. That is AES/GCM/NoPadding with a random 12-byte IV and a 128-bit tag, under a 256-bit key made with PBKDF2WithHmacSHA256 from the key, salt and iteration count. `ENC(<base64>)` without `v2:` is the old AES/ECB format. The module still decrypts it. A wrong key, changed salt or altered ciphertext throws `RuntimeException("Decryption failed")`. Keep the salt and iteration count the same for as long as a value encrypted with them exists.

## Monitoring and failures

- **Actuator.** `GET /actuator/adharconfig` returns `sources` (type and health), `properties` (merged, secret-looking values masked), `featureFlags` and `recentChanges`. `ConfigManager.getHealthStatus()` gives the health of each source in code.
- **Audit.** `ConfigChangeAuditPublisher` publishes a Spring `ConfigChangeEvent` (`key`, `oldValue`, `newValue`, `secret`, `sourceType`, `changedAt`) per change, with secret values masked.
- **Refresh.** `refreshAll()` refreshes sources that support it, rebuilds the merged map, finds what changed, and calls every listener in the order they were added, on the refreshing thread. A listener that throws is logged; the others still run.
- **Failures.** A declared source that cannot be built (bad URL, missing token) is logged and skipped; startup goes on. A source that throws in `loadConfig()` is logged and skipped. A failed scheduled refresh is logged and tried again on the next round. Encryption turned on with no key fails startup with `IllegalStateException`.

## Configuration

`ConfigProperties` (`adhar.config.*`):

| Property | Type | Default | What it does |
|---|---|---|---|
| `adhar.config.enabled` | boolean | `true` | Main switch |
| `adhar.config.application-name` | String | — | Name of the application |
| `adhar.config.profiles` | String[] | `[default]` | Active profiles for source lookups |
| `adhar.config.sources.<name>.*` | Map | — | Declared sources (see above); `priority` `100`, `enabled` `true` |
| `adhar.config.encryption.enabled` | boolean | `false` | Builds a `PropertyEncryptor` and attaches it to `ConfigManager` |
| `adhar.config.encryption.key` | String | — | The key. Falls back to the `ADHAR_CONFIG_ENCRYPTION_KEY` environment variable |
| `adhar.config.encryption.algorithm` | String | `AES` | `AES` writes the v2 GCM format; anything else uses the old cipher |
| `adhar.config.encryption.salt` | String | `adhar-kit-config-salt` | PBKDF2 salt |
| `adhar.config.encryption.key-iterations` | int | `210000` | PBKDF2 iterations |
| `adhar.config.validation.enabled` | boolean | `true` | Registers the validator and runs it at startup |
| `adhar.config.validation.fail-on-error` | boolean | `true` | Stops startup on a problem |
| `adhar.config.validation.log-warnings` | boolean | `true` | Logs problems when not failing |
| `adhar.config.validation.required` | List | — | Keys that must exist |
| `adhar.config.validation.patterns` | Map | — | Key to the regex its value must match |
| `adhar.config.refresh.enabled` | boolean | `false` | Runs `refreshAll()` on a schedule (also needs Spring Cloud's `ContextRefresher` on the classpath) |
| `adhar.config.refresh.interval` | Duration | `30s` | Wait between refreshes |
| `adhar.config.refresh.initial-delay` | Duration | `10s` | Wait before the first refresh (read as a placeholder only, not a bound field) |
| `adhar.config.feature-flags.enabled` | boolean | `false` | Registers `FeatureFlagService` |
| `adhar.config.feature-flags.flags.<name>.*` | Map | — | `enabled` (`true`), `rollout-percentage` (`100`), `allow-list`, `deny-list` |
| `adhar.config.audit.enabled` | boolean | `true` | Publishes a `ConfigChangeEvent` per changed key |
| `adhar.config.audit.max-events` | int | `100` | Recent events kept |
| `adhar.config.audit.secret-key-patterns` | List | `password`, `secret`, `token`, … | Words that mark a key as secret; its values are masked |
| `adhar.config.endpoint.enabled` | boolean | `true` | Registers the `adharconfig` Actuator endpoint |
| `adhar.config.dapr.config-enabled` / `secrets-enabled` | boolean | `true` / `true` | Adds the Dapr configuration / secret sources |
| `adhar.config.dapr.config-store` / `secret-store` | String | `configstore` / `secretstore` | Dapr component names |
| `adhar.config.dapr.keys` | List | — | Configuration keys to load |
| `adhar.config.dapr.subscribe` | boolean | `true` | Listens for configuration updates |
| `adhar.config.dapr.config-priority` / `secret-priority` | int | `150` / `160` | Source priorities |

The Dapr sources are added only when `adhar-kit-dapr` is on the classpath, a `DaprFacade` bean exists, **and** `adhar.dapr.enabled=true` is set explicitly. These keys are accepted but **change nothing**: `refresh.max-retries`, `refresh.retry-delay`, `encryption.key-location`, `key-alias`, `encrypted-prefix` and `encrypted-suffix`.

## Limits

- Only reads through `ConfigManager` or `ConfigFacade` see the merged view and decrypt `ENC(...)`. `@Value`, `@ConfigurationProperties` beans and fields set at construction do not change on refresh.
- Startup validation checks the merged view, not `application.yml`. A `required` key that lives only in `application.yml` fails, unless you declare that file as a `file` source.
- The merged map is cleared and rebuilt on refresh. A read during that moment can miss a key. Copy values into fields at startup or in a `@RefreshConfig` method, not on every request.
- `ENC(...)` values are decrypted on every read (AES/GCM each time). Read secrets once.
- The environment source lowercases names and turns `_` into `.`: `DATABASE_URL` becomes `database.url`. Its priority is 200, so by default it overrides every declared source.
- `ConfigFacade.getInstance()` is one per process. With several Spring contexts in one JVM, it points at the last one started. Inject `ConfigManager` in tests.
- `ConfigRefreshManager` (a `ContextRefresher` wrapper switched by `adhar.config.refresh.auto-refresh`) is not registered by the auto-configuration.

## Next steps

- [Security](/adhar-kit/modules/security) — where decrypted secrets are usually used
- [Kubernetes](/adhar-kit/modules/kubernetes) — ConfigMaps and Secrets in a cluster
- [Dapr](/adhar-kit/modules/dapr) — the configuration and secret stores behind the Dapr sources
- [Concepts](/adhar-kit/concepts) — how `adhar.kit.modules.*` and module settings combine
