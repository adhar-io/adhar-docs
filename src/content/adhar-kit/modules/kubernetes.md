---
title: "Kubernetes"
section: "Modules"
order: 30
path: "/adhar-kit/modules/kubernetes"
---

# Kubernetes

`adhar-kit-kubernetes` lets your service talk to the cluster it runs in. On its own it gives you a clean shutdown (traffic drains before the pod stops) and two health checks for the cluster's probes. Add one bean, the client, and you can also read ConfigMaps and Secrets, find services, scale or restart deployments, and run a job on one replica only.

Use it when your service runs in a cluster and needs to look at, or change, its own deployment. Nothing that calls the cluster is created automatically, so the module also starts fine on a laptop.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-kubernetes` |
| Module toggle | `adhar.kit.modules.kubernetes` (default `false`) turns on `adhar.getKubernetes()`; while it is off, that call throws `IllegalStateException` |
| Module switch | `adhar.kubernetes.enabled` (default `true`) turns the whole module on or off |
| Facade | `adhar.getKubernetes()` → `KubernetesFacade`. It does **not** read your `application.yaml`: the default facade uses namespace `default`. Install your own (see [Use it](#use-it)) |
| Created for you | `GracefulShutdownHandler`, `KubernetesReadinessHealthIndicator`, `KubernetesLivenessHealthIndicator`, `CachedServiceDiscovery` |
| You create | `KubernetesClient`, `DeploymentService`, `LeaderElectionService`, `ConfigMapReloadService`, `SecretWatchService` |
| Dependencies | Required: `io.fabric8:kubernetes-client` 7.3.1, `spring-cloud-starter-kubernetes-client-all`. Optional: `spring-boot-starter-actuator` (health checks), `adhar-kit-commons` |
| Frameworks | Spring Boot. On Quarkus (4.0+) or Micronaut, `QuarkusKubernetesIntegration.createClient(...)` and `MicronautKubernetesIntegration.createClient(...)` build a `KubernetesClient`; nothing else is set up there |
| Needs | A ServiceAccount with permission (RBAC) for the resources you touch |

## Use it

A **ConfigMap** is a small key-value file the cluster stores for your app. A **Secret** is the same, for passwords and keys.

### 1. Add the dependency

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-kubernetes</artifactId>
    <version>0.1.0</version>
</dependency>

<!-- Optional: adds the kubernetesReadiness / kubernetesLiveness health checks -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
```

Fabric8 (the Kubernetes Java client) comes with it. Do not pin `io.fabric8` yourself.

### 2. Configure it

```yaml
adhar:
  kit:
    modules:
      kubernetes: true                     # turn on adhar.getKubernetes()
  kubernetes:
    namespace: ${POD_NAMESPACE:default}    # the pod's namespace (see Downward API below)
management:
  endpoint:
    health:
      group:
        # Feed the module's checks into the cluster's probes
        readiness: { include: "readinessState,kubernetesReadiness" }
        liveness:  { include: "livenessState,kubernetesLiveness" }
```

### 3. Create the client and install the facade

```java
package com.example.platform;

import com.adhar.kit.kubernetes.KubernetesFacade;
import com.adhar.kit.kubernetes.client.KubernetesClient;
import com.adhar.kit.kubernetes.config.KubernetesProperties;
import com.adhar.kit.kubernetes.service.DeploymentService;
import com.adhar.kit.starter.AdharFacadeCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

@Configuration
@Profile("kubernetes")   // creating the client needs a reachable cluster
public class K8sConfig {

    @Bean
    KubernetesClient kubernetesClient(KubernetesProperties properties) {
        return new KubernetesClient(properties);   // Spring calls close() on shutdown
    }

    @Bean
    DeploymentService deploymentService(KubernetesClient client) {
        return new DeploymentService(client);
    }

    /** Makes adhar.getKubernetes() use your settings instead of the defaults. */
    @Bean
    AdharFacadeCustomizer kubernetesFacade(KubernetesClient client, DeploymentService deployments) {
        KubernetesFacade facade = new KubernetesFacade(client, deployments);
        return adhar -> adhar.setKubernetes(facade);
    }
}
```

The starter applies the `AdharFacadeCustomizer` when it creates `AdharFacade`.

### 4. Call it

```java
String url    = adhar.getKubernetes().getConfigMapValue("app-config", "db.url");
String secret = adhar.getKubernetes().getSecretValue("app-secrets", "api-key");   // already base64-decoded
adhar.getKubernetes().scaleDeployment("worker", 3);
boolean ok    = adhar.getKubernetes().restartDeployment("worker");                 // rolling restart
```

> **Check:** `curl localhost:8080/actuator/health/readiness` returns `"status":"UP"` once the app has started, and `OUT_OF_SERVICE` while it drains.

### Downward API

Kubernetes gives every pod only `KUBERNETES_SERVICE_HOST`/`PORT` and `HOSTNAME` (the pod name). The **Downward API** lets you pass other pod facts in as environment variables. Add these to your Deployment. Without them, `KubernetesUtils.getPodIp()`, `getNodeName()` and `getServiceAccountName()` return `null`, and `getNamespace()` quietly returns `default`.

```yaml
env:
  - name: POD_NAMESPACE
    valueFrom: { fieldRef: { fieldPath: metadata.namespace } }
  - name: POD_IP
    valueFrom: { fieldRef: { fieldPath: status.podIP } }
  - name: NODE_NAME
    valueFrom: { fieldRef: { fieldPath: spec.nodeName } }
  - name: SERVICE_ACCOUNT
    valueFrom: { fieldRef: { fieldPath: spec.serviceAccountName } }
```

## How it works

```diagram
nkc-kubernetes-wiring
```

- **Safe anywhere.** `KubernetesAutoConfiguration` creates the shutdown handler, the two health checks (only when Actuator is present), and `CachedServiceDiscovery` (only when a `KubernetesClient` bean exists). You can replace any of them with your own bean.
- **You create the client.** `KubernetesClient` is not created for you, because creating it fails outside a cluster. Without it, nothing that calls the cluster exists. You get no error and no warning, only a missing bean.
- **Annotations need a helper bean.** `@LeaderElected`, `@KubernetesConfigMap`, `@KubernetesSecret` and `@KubernetesAutoScale` do nothing until you declare `LeaderElectedBeanPostProcessor`, `KubernetesWatchBeanPostProcessor` or `AutoScaleBeanPostProcessor`.
- **Two ways to reach the cluster.** `KubernetesClient` uses `master-url` and `namespace`. `LeaderElectionService`, the watch services, `DeploymentService`, `IngressService`, `HorizontalPodAutoscalerService`, `ResourceMonitoringService` and `NamespaceService` each build their **own** Fabric8 client (in-cluster config or kubeconfig), so they ignore `master-url`. The services that take a `KubernetesClient` use it only for its namespace.
- **Pod facts need no credentials.** `KubernetesUtils` is static and reads environment variables (see [Downward API](#downward-api)).

## More things you can do

| Type | Methods |
|---|---|
| `KubernetesFacade` | `getConfigMapValue`, `getConfigMapData`, `getSecretValue`, `getSecretData`, `createOrUpdateConfigMap`, `scaleDeployment`, `restartDeployment`, `getDeploymentInfo`, `listPods` (names), `listServices`, `getCurrentPodInfo` (map), `getCurrentNamespace`, `isInKubernetes` |
| `KubernetesClient` | `getCurrentPodInfo`, `getPod`, `listPods`, `discoverServices`, `getConfigMap(name[, namespace])`, `getSecret(name[, namespace])`, `createOrUpdateConfigMap`, `getNamespace`, `close` |
| `DeploymentService` | `getDeployment`, `listDeployments`, `scaleDeployment`, `restartDeployment`, `pauseDeployment`, `resumeDeployment`, `rollbackDeployment`, `updateImage(name, container, image)`, `isDeploymentReady`, `getReplicaSets` |
| `CachedServiceDiscovery` | `discoverServices`, `refresh`, `discoverServicesUncached`, `invalidate`, `invalidateAll` |
| `IngressService`, `NamespaceService`, `ResourceMonitoringService`, `HorizontalPodAutoscalerService` | Create them yourself. `NamespaceService` takes no arguments; the rest take a `KubernetesClient` |

### Run work on one replica

**Leader election** picks one replica as the "leader", like choosing one person to lock up at night. The kit records the choice in a Kubernetes **Lease** object.

```yaml
adhar:
  kubernetes:
    leader-election:
      enabled: true    # default false: the helper logs "Leader election is disabled" and starts nothing
```

```java
// In K8sConfig. Static because it is a BeanPostProcessor.
// import com.adhar.kit.kubernetes.spring.LeaderElectedBeanPostProcessor;
@Bean
static LeaderElectedBeanPostProcessor leaderElected(KubernetesProperties properties) {
    return new LeaderElectedBeanPostProcessor(properties);
}
```

```java
package com.example.jobs;

import com.adhar.kit.kubernetes.annotation.LeaderElected;
import com.adhar.kit.kubernetes.spring.LeaderElectionAware;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@LeaderElected(lockName = "cleanup-leader")
public class CleanupJob implements LeaderElectionAware {

    private final AtomicBoolean leading = new AtomicBoolean();

    @Override public void onStartedLeading() { leading.set(true); }
    @Override public void onStoppedLeading() { leading.set(false); }

    @Scheduled(cron = "0 0 3 * * *")
    public void runNightlyCleanup() {
        if (!leading.get()) return;
        // Do short, repeatable steps and re-check leading.get() between them:
        // losing the lease does not stop this thread.
    }
}
```

The lock name, namespace and lease timings come from the **annotation**: `lockName`, `namespace`, `leaseDuration`, `renewDeadline`, `retryPeriod`. Defaults: `leader-election`, the pod namespace, 15000/10000/2000 ms. The replica's identity is `HOSTNAME`, or a random UUID when that is unset.

### React to ConfigMap changes

Declare the watch services and their helper bean:

```java
// In K8sConfig. Imports: com.adhar.kit.kubernetes.config.ConfigMapReloadService,
// com.adhar.kit.kubernetes.config.SecretWatchService,
// com.adhar.kit.kubernetes.spring.KubernetesWatchBeanPostProcessor,
// org.springframework.context.ApplicationEventPublisher
@Bean
ConfigMapReloadService configMapReloadService(ApplicationEventPublisher publisher) {
    return new ConfigMapReloadService(publisher);
}

@Bean
SecretWatchService secretWatchService(ApplicationEventPublisher publisher) {
    return new SecretWatchService(publisher);
}

/** Needed for @KubernetesConfigMap / @KubernetesSecret. */
@Bean
static KubernetesWatchBeanPostProcessor kubernetesWatches(KubernetesProperties properties,
        ConfigMapReloadService configMaps, SecretWatchService secrets) {
    return new KubernetesWatchBeanPostProcessor(properties, configMaps, secrets);
}
```

Then annotate a listener:

```java
package com.example.config;

import com.adhar.kit.kubernetes.annotation.KubernetesConfigMap;
import com.adhar.kit.kubernetes.event.ChangeType;
import com.adhar.kit.kubernetes.event.ConfigMapChangedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@Component
@KubernetesConfigMap(name = "app-config")
public class AppConfigListener {

    @EventListener
    public void onChange(ConfigMapChangedEvent event) {
        if (event.getChangeType() == ChangeType.DELETED) return;
        // On start, the current state arrives as ADDED: make this safe to run twice.
        reload(event.getData());
    }

    private void reload(java.util.Map<String, String> data) { /* ... */ }
}
```

`watch(name, namespace)` on `ConfigMapReloadService` / `SecretWatchService` starts a Fabric8 **informer** (a watcher that streams changes to one object). It publishes `ConfigMapChangedEvent` / `SecretChangedEvent` with `getName`, `getNamespace`, `getData` and `getChangeType` (`ADDED`, `MODIFIED`, `DELETED`). You can call `watch` directly instead of using the annotation. The namespace comes from the annotation, or from `adhar.kubernetes.namespace` when the annotation sets none.

### Create an autoscaler from an annotation

An **HPA** (HorizontalPodAutoscaler) adds or removes pods based on load. Declare `HorizontalPodAutoscalerService` and `AutoScaleBeanPostProcessor`, then annotate a class with `@KubernetesAutoScale(minReplicas = 2, maxReplicas = 10, targetCpuUtilization = 70)`.

- At startup the kit creates or replaces an `autoscaling/v2` HPA.
- It targets the Deployment named after the **class in kebab case** (`OrderService` → `order-service`).
- CPU is always a target. Memory is added when `targetMemoryUtilization > 0` (default `80`).
- Scale-up and scale-down wait times default to `0` and `300` seconds.

## Configuration

| Property | Type | Default | What it does |
|---|---|---|---|
| `adhar.kubernetes.enabled` | boolean | `true` | Turns the whole module on or off |
| `adhar.kubernetes.namespace` | String | `default` | Namespace for every `KubernetesClient` call, the watches and the autoscaler |
| `adhar.kubernetes.master-url` | String | — | Cluster API address for `KubernetesClient`; found automatically when unset |
| `adhar.kubernetes.discovery.cache-enabled` | boolean | `true` | Creates `CachedServiceDiscovery` (needs a `KubernetesClient` bean) |
| `adhar.kubernetes.discovery.cache-refresh-interval` | long (ms) | `30000` | How long a service lookup is cached; `0` or less turns caching off |
| `adhar.kubernetes.config-map.watch-enabled` | boolean | `true` | Allows ConfigMap watches |
| `adhar.kubernetes.secret.watch-enabled` | boolean | `true` | Allows Secret watches |
| `adhar.kubernetes.leader-election.enabled` | boolean | `false` | Starts leader election for `@LeaderElected` beans |
| `adhar.kubernetes.graceful-shutdown.enabled` | boolean | `true` | Creates `GracefulShutdownHandler` |
| `adhar.kubernetes.graceful-shutdown.pre-stop-drain-seconds` | long | `5` | Seconds to keep serving after readiness turns false; `0` or less skips the wait |
| `adhar.kubernetes.probes.enabled` | boolean | `true` | Creates the readiness and liveness health checks |

> **Note:** `KubernetesProperties` also accepts `api-version` (`v1`), `discovery.enabled` (`true`), `discovery.all-namespaces` (`false`), `discovery.service-label` (`app`), `config-map.enabled`/`.name`/`.watch-interval` (`true`/—/`10000`), `secret.enabled`/`.name`/`.watch-interval` (same), `leader-election.lock-name`/`.lease-duration`/`.renew-deadline`/`.retry-period` (`leader-election`/`15000`/`10000`/`2000`) and `pod.*`. **Nothing reads these.** Setting them has no effect.

## Operations

```diagram
nkc-kubernetes-shutdown
```

- **Clean shutdown.** `GracefulShutdownHandler` starts last and stops first. On stop it marks readiness false, waits `pre-stop-drain-seconds`, then lets the app close. It also runs from `@PreDestroy`. Leader election and the autoscale helper stop after it. Leader election releases its Leases. The HPAs the autoscale helper created stay in the cluster.
- **Health.** `kubernetesReadiness` is `OUT_OF_SERVICE` until the handler starts, and again while draining (details `ready`, `draining`). `kubernetesLiveness` is always `UP` (detail `running`). Both add `leaderElection` (`leader`/`follower`), `leaderLock`, `leaderIdentity`, `configMapWatches` and `secretWatches` when those beans exist. No Micrometer metrics are published.
- **Reads fail quietly.** Every `KubernetesClient` and service call catches errors, logs at ERROR, and returns an empty map, empty list, empty `PodInfo`, `null` or `false`. A "permission denied" (403) looks exactly like a missing object. Check the result and fail loudly where a value matters.
- **Creating things does throw.** `new KubernetesClient(...)` throws `RuntimeException("Failed to create Kubernetes client")`. The services that build their own Fabric8 client throw from the constructor. Guard these beans with a profile or property. `LeaderElectionService` and the watch services catch the error instead and do nothing (`isLeader()` stays `false`, `watch` logs a warning).
- **Permissions (RBAC).** Grant only what you use. A namespaced `Role` is almost always enough.

| Feature | API group | Resources | Verbs |
|---|---|---|---|
| Pod info, `getPod`, `listPods` | `""` | `pods` | `get`, `list` |
| `discoverServices` | `""` | `services` | `list` |
| `getConfigMap` / ConfigMap watch | `""` | `configmaps` | `get` / `get`, `list`, `watch` |
| `createOrUpdateConfigMap` | `""` | `configmaps` | `get`, `create`, `update` |
| `getSecret` / Secret watch | `""` | `secrets` | `get` / `get`, `list`, `watch` |
| Leader election | `coordination.k8s.io` | `leases` | `get`, `create`, `update` |
| `DeploymentService` | `apps` | `deployments`, `replicasets` | `get`, `list`, `patch`, `update` |
| HPA creation | `autoscaling` | `horizontalpodautoscalers` | `get`, `create`, `update`, `delete` |
| `IngressService` | `networking.k8s.io` | `ingresses` | `get`, `list` |
| `ResourceMonitoringService` | `""` | `pods`, `resourcequotas` | `get`, `list` |
| `NamespaceService` | `""` | `namespaces` (cluster-wide) | `get`, `list`, `create`, `delete` |

## Limits

- **Namespace falls back to `default`.** Both `adhar.kubernetes.namespace` and `KubernetesUtils.getNamespace()` do this. Set the property from `POD_NAMESPACE`.
- **Leadership is a hint, not a lock.** Losing the Lease sets `isLeader()` to false and runs `onStoppedLeading`. It does not stop running work. For a short time (bounded by the lease timings), two replicas can both act. Keep work short and safe to repeat. Callbacks run on the election thread; an exception there is logged at ERROR and ignored.
- **Annotations are read from the bean's own class.** None is inherited, so a proxied bean (for example one with `@Transactional`) is never picked up. Keep annotated classes free of annotations that force a proxy, or call the service directly.
- **Ignored attributes.** `reloadOnChange` on `@KubernetesConfigMap`/`@KubernetesSecret`, `customMetrics` on `@KubernetesAutoScale`, and the whole `@KubernetesResource` annotation are not read.
- **`ResourceMonitoringService` does not show live usage.** It reports container requests as usage. It does not ask the metrics server.
- **Service discovery cache.** An entry refreshes only on the next call after it expires, and entries are never removed. Use a fixed set of selectors.
- **`KubernetesUtils` reads `System.getenv`.** Wrap it behind an interface if you need to fake it in tests.

## Next steps

- [Health](/adhar-kit/modules/health) — the health model the probe checks feed.
- [Config](/adhar-kit/modules/config) — configuration sources alongside ConfigMaps.
- [Concepts](/adhar-kit/concepts) — module switches, auto-configuration and the facade.
- [Production](/docs/operations/production) — rollout, probes and drain behaviour on the platform.
