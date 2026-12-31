---
title: "Test Commons"
section: "Modules"
order: 34
path: "/adhar-kit/modules/test-commons"
---

# Test Commons

`adhar-kit-test-commons` makes integration tests easy to write. Put `@AdharIntegrationTest` on a test class, name the services it needs (PostgreSQL, MongoDB, Redis, Kafka, LocalStack, Toxiproxy, Dapr), and the library starts them in Docker and points Spring at them. It also has base classes, WireMock and network-fault helpers, contract checks, `@AdharBatchTest` for Spring Batch jobs, and `@AdharTemporalTest` and `HistoryReplayer` for Temporal workers.

Use it when your tests need a real database or broker, not a mock, and you do not want to write the container setup in every project.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-test-commons` (package `com.adhar.kit.test`); add it with `<scope>test</scope>` |
| Module toggle | None. It is not part of `adhar-kit-starter` |
| Facade | `TestContainerFacade` (start and stop containers from code) |
| Dependencies | **All `provided`**: Spring Boot Test, Testcontainers and its modules, WireMock, AssertJ, REST Assured, Awaitility, Spring Batch Test, `adhar-kit-commons`, `adhar-kit-batch`, `adhar-kit-temporal`, `io.temporal:temporal-testing`. Your build must add the ones you use |
| Needs | A Docker daemon, or a compatible endpoint, for every container helper |
| Frameworks | Spring Boot (`@SpringBootTest`) |

## Add it

With the BOM imported, add the module and the Testcontainers modules for the containers you use. Spring Boot's BOM manages the Testcontainers versions.

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-test-commons</artifactId>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-test</artifactId>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>org.testcontainers</groupId>
    <artifactId>testcontainers-junit-jupiter</artifactId>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>org.testcontainers</groupId>
    <artifactId>testcontainers-postgresql</artifactId>
    <scope>test</scope>
</dependency>
```

| Container | Testcontainers module to add |
|---|---|
| `POSTGRES` | `testcontainers-postgresql` (plus your PostgreSQL driver) |
| `MONGO` | `testcontainers-mongodb` |
| `KAFKA` | `testcontainers-kafka` |
| `LOCALSTACK` | `testcontainers-localstack` |
| `TOXIPROXY` | `testcontainers-toxiproxy` |
| `REDIS`, `DAPR` | `testcontainers` (core) |

## Write an integration test

`@AdharIntegrationTest` combines `@ExtendWith(AdharKitExtension.class)`, `@SpringBootTest` and the setup that passes container addresses to Spring:

```java
import com.adhar.kit.test.junit.AdharContainer;
import com.adhar.kit.test.junit.AdharIntegrationTest;
import com.adhar.kit.test.junit.ContainerProperty;

@AdharIntegrationTest({AdharContainer.POSTGRES, AdharContainer.KAFKA})
class OrderServiceIT {

    @ContainerProperty("spring.datasource.url")
    String jdbcUrl;

    @Autowired
    OrderService orders;

    @Test
    void storesAnOrder() {
        assertThat(orders.create(new OrderRequest("ada"))).isNotNull();
    }
}
```

> **Check:** the test log shows each container starting once. A second test class with the same containers reuses them.

Besides `@ContainerProperty` fields and parameters, the extension can inject a `ContainerConnectionInfo` (`get(key)`, `asMap()`) or the `TestContainerRegistry`.

## How it works

```diagram
nka-test-containers
```

Each container helper (`PostgresTestContainer`, `KafkaTestContainer`, …) keeps one static instance, so all test classes in a JVM share one container of each type. `TestContainerRegistry` keeps track of them on a shared Docker network and stops them in order.

| `AdharContainer` | Image | Spring properties it sets |
|---|---|---|
| `POSTGRES` | `postgres:15-alpine` | `spring.datasource.url`, `.username`, `.password` |
| `MONGO` | `mongo:6.0` | `spring.data.mongodb.uri` |
| `REDIS` | `redis:7-alpine` | `spring.data.redis.host`, `spring.data.redis.port` |
| `KAFKA` | `confluentinc/cp-kafka:7.5.0` | `spring.kafka.bootstrap-servers` |
| `LOCALSTACK` | `localstack/localstack:3.4` | `aws.endpoint`, `aws.region`, `aws.accessKeyId`, `aws.secretAccessKey` |
| `TOXIPROXY` | `ghcr.io/shopify/toxiproxy:2.5.0` | `toxiproxy.control.port` |
| `DAPR` | `daprio/daprd:1.13.5` | `dapr.http.endpoint`, `dapr.grpc.port` |

## More ways to test

### Use a base class instead

Each container also has an abstract base class with its own `@DynamicPropertySource`: `BaseIntegrationTest` (PostgreSQL), `MongoIntegrationTest`, `RedisIntegrationTest`, `KafkaIntegrationTest`, `LocalStackIntegrationTest`, `ToxiproxyIntegrationTest`, `DaprIntegrationTest`, `WireMockIntegrationTest` and `CompositeIntegrationTest`.

For tests without containers there are `BaseUnitTest` (Mockito extension) and `BaseControllerTest` (`@SpringBootTest` + MockMvc). The tag annotations `@UnitTest` and `@IntegrationTest` are available too; `@IntegrationTest` also turns on the `test` profile.

### Simulate network problems

Toxiproxy sits between your code and a container and can slow or cut the connection. `NetworkToxics` controls it:

```java
ContainerProxy proxy = NetworkToxics.proxy(ToxiproxyTestContainer.getInstance(), postgres, 5432);
NetworkToxics.addLatency(proxy, "slow-db", 500, 50);   // delay and jitter, in ms
NetworkToxics.takeDown(proxy);                          // connection refused
NetworkToxics.bringUp(proxy);
```

### Other helpers

| Helper | Use |
|---|---|
| `WireMockTestServer.start()` | A WireMock server (a fake HTTP service); `baseUrl()`, `port()`, `rawServer()` |
| `MockRestServer.create(restClientBuilder)` | Expected calls on a `RestClient`, with no server ([below](#fake-a-restclient)) |
| `ContractLoader`, `JsonContractMatcher`, `ContractTestBase` | Load JSON contracts and check responses against them |
| `DatabaseSeeder.forDataSource(ds)` | `execute`, `runScript`, `insert` and `insertAll` for test data |
| `TestDataBuilder<T>` | Fluent test data, plus `randomId()`, `randomEmail()`, `randomName()` |
| `CustomAssertions` | `assertValidUUID`, `assertValidEmail`, `assertRecentTimestamp`, `assertSameProperties` |
| `TestContainerFacade.getInstance()` | Start containers from code, such as `startPostgres()` |

### Fake a RestClient

`MockRestServer` wraps Spring's `MockRestServiceServer`. Bind it to the `RestClient.Builder` **before** you build the client. Binding swaps the builder's request factory, so a client built earlier still makes real calls.

```java
RestClient.Builder builder = RestClient.builder();
MockRestServer server = MockRestServer.create(builder)
        .expectGet("http://example.com/users/1")
        .respondWithJson("http://example.com/users/1", "{\"id\":1}");
RestClient client = builder.build();

// ... call the code under test with client ...
server.verify();   // fails if an expected call did not happen
```

Also available: `expectPost`, `expectPut`, `expectDelete`, `respondWith(url, status)`, `respondWithError(url, status, message)` and `reset()`. `MockRestServer.create(RestTemplate)` still works but is deprecated for removal, because Spring Framework 7.1 deprecates `RestTemplate`.

### Test a batch job

`@AdharBatchTest` runs a batch application the way the platform does:

- `@SpringBootTest` with no web server;
- `@SpringBatchTest`'s `JobOperatorTestUtils` and `JobRepositoryTestUtils`;
- a fresh database on a PostgreSQL `postgres:18.4` container, set up by the kit's Flyway `batch` schema;
- Spring Boot's job runner at startup turned off.

`s3 = true` adds a LocalStack S3 endpoint. Without Docker, the test fails rather than being skipped.

```java
@AdharBatchTest
class ImportJobIT {

    @Autowired JobOperatorTestUtils jobs;

    @Test
    void importsTheDay() throws Exception {
        JobExecution run = jobs.startJob(new JobParametersBuilder()
                .addLocalDate("businessDate", LocalDate.of(2026, 11, 3)).toJobParameters());
        assertThat(run.getStatus()).isEqualTo(BatchStatus.COMPLETED);
    }
}
```

- **`RestartScenario`**, with a `FailureInjector` bean, makes the job fail at a chosen item. It then restarts the job with the same parameters. It checks that the job continued from its last commit and wrote each row exactly once.
- **`BatchContractAssertions.assertContract(context, DEFAULT_MANIFEST)`** compares the job's `@AdharBatchJob` parameters, memory and shutdown grace period with `deploy/base/batchjob.yaml`. It reports every difference at once.

See [Batch](/adhar-kit/modules/batch) for the job model that these helpers check.

### Test a Temporal worker

These helpers are for a service that uses [`adhar-kit-temporal`](/adhar-kit/modules/temporal). Add `io.temporal:temporal-testing` to the service's test scope yourself. Test Commons does not pass it on, so a service without Temporal gets none of it.

`@AdharTemporalTest` starts the whole application on Temporal's in-process test server. No Docker is needed. It is a `@SpringBootTest` with no web server, and it switches off what a test machine cannot have:

- the platform's server address, TLS and CA file;
- the Keycloak client settings, so a half-set client cannot make the kit refuse to start;
- the `AdharApplication` and `AdharEnvironment` search attributes, which the test server has not registered.

Your workers, task queue and beans stay as they are. The annotation's own `properties` win over all of this.

```java
@AdharTemporalTest
class OrderWorkerIT {

    @Autowired WorkflowClient client;
    @Value("${adhar.temporal.task-queue}") String queue;

    @Test
    void anOrderRunsThroughTheWorker() {
        OrderWorkflow order = client.newWorkflowStub(OrderWorkflow.class,
                WorkflowOptions.newBuilder().setTaskQueue(queue).setWorkflowId("order-1").build());
        assertThat(order.fulfil(request).status()).isEqualTo(COMPLETED);
    }
}
```

- **To skip time**, autowire the starter's `TestWorkflowEnvironment`. A workflow that waits a day then finishes in milliseconds.
- **To read the actuator over HTTP**, set `webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT`.

`HistoryReplayer` protects runs that are in flight when you deploy. A running workflow continues on the new code, and the new code must take the same path through the run's recorded history. If it does not, the run fails in production. Replaying recorded histories in the build turns that into a test failure:

```java
@Test
void everyRecordedRunReplaysOnTheCurrentCode() {
    HistoryReplayer.forWorkflows(OrderWorkflowImpl.class).replayAll("histories");
}
```

- **`replayAll(directory)`** replays every `*.json` file in that classpath directory, such as `src/test/resources/histories`. It reports every failure at once, each with its file name.
- **An empty directory fails.** A replay test that replays nothing proves nothing.
- **`replay(path)`** replays one history file.
- **`HistoryReplayer.record(client, workflowId, directory)`** writes a run's history as `<workflowId>.json`. Run it on purpose, never in CI: recording again replaces what the build checks.
- **Only workflow classes are registered.** Activities do not run in a replay; their results are in the history.

When a replay fails after a change you meant to make, guard the change with Temporal's `Workflow.getVersion`. The old histories then replay again.

## Limits

- **Provided-scope dependencies.** Nothing is brought in automatically. A missing Testcontainers module shows up as `NoClassDefFoundError` when its container starts.
- **Fixed images.** The helpers use the images in the table above. `PostgresTestContainer.PLATFORM_IMAGE` (`postgres:18.4`) is used only by `@AdharBatchTest`.
- **Shared state.** One container per type serves the whole JVM. A test that writes data should clean up or use unique keys.

## Next steps

- [Batch](/adhar-kit/modules/batch): the job model that `@AdharBatchTest` and the contract checks test.
- [Temporal](/adhar-kit/modules/temporal): the module that `@AdharTemporalTest` and `HistoryReplayer` test.
- [Building & Contributing](/adhar-kit/build#running-tests): how the kit's own build runs unit and integration tests.
- [Modules Overview](/adhar-kit/modules/overview): the other modules.
