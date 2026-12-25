import type { ComponentType } from "react";
import { Box, C, Caption, Frame, GroupBox, MONO, Flow, Ladder, Pipeline, Split, Stack } from "@/components/docs/diagram-kit";
/**
 * Diagrams for the Adhar Kit pages. Registered in `diagrams/index.tsx`.
 *
 * Most of these pictures are nested or branching — a facade that contains its
 * own adapter layer, a filter chain that feeds an aspect, a fan-out from one
 * bus to three subscribers — so they place their own coordinates inside a
 * `Frame` rather than going through a layout primitive. The few that are a
 * plain left-to-right chain use `Flow`, and the few that are a plain
 * top-to-bottom chain use `Ladder`.
 */

/* ---------------- small local helpers ---------------- */

function Mono({
  x,
  y,
  children,
  anchor = "start",
  size = 11.5,
  color = C.text,
  weight = 400,
}: {
  x: number;
  y: number;
  children: string;
  anchor?: "start" | "middle" | "end";
  size?: number;
  color?: string;
  weight?: number;
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontFamily={MONO}
      fontSize={size}
      fontWeight={weight}
      fill={color}
    >
      {children}
    </text>
  );
}

function VArrow({
  x,
  y1,
  y2,
  tone,
  dashed,
}: {
  x: number;
  y1: number;
  y2: number;
  tone?: "primary";
  dashed?: boolean;
}) {
  const p = tone === "primary";
  return (
    <line
      x1={x}
      y1={y1}
      x2={x}
      y2={y2}
      stroke={p ? C.primary : C.strong}
      strokeWidth={1.5}
      strokeDasharray={dashed ? "4 4" : undefined}
      markerEnd={p ? "url(#dk-arrow-primary)" : "url(#dk-arrow)"}
    />
  );
}

function HArrow({ y, x1, x2 }: { y: number; x1: number; x2: number }) {
  return (
    <line
      x1={x1}
      y1={y}
      x2={x2}
      y2={y}
      stroke={C.strong}
      strokeWidth={1.5}
      markerEnd="url(#dk-arrow)"
    />
  );
}

function Rail({
  x1,
  x2,
  y,
}: {
  x1: number;
  x2: number;
  y: number;
}) {
  return (
    <line x1={x1} y1={y} x2={x2} y2={y} stroke={C.strong} strokeWidth={1.5} />
  );
}

function Plate({
  x,
  y,
  w,
  h,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
}) {
  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      rx={10}
      fill={C.fill}
      stroke={C.line}
      strokeWidth={1.25}
    />
  );
}

/* ---------------- 00-overview: the facade sandwich ---------------- */

function FacadeLayers() {
  const CX = 360;
  return (
    <Frame
      width={720}
      height={440}
      label="Your application code calls shortcuts on AdharFacade; the facade exposes lazy, gated module sub-facades and sits on a framework adapter layer for Spring, Quarkus, Micronaut, Helidon and Vert.x, which in turn talks to the infrastructure."
    >
      <Box
        x={56}
        y={14}
        w={608}
        h={56}
        title="YOUR APPLICATION CODE"
        lines={["OrderService · PaymentService · …"]}
        tone="primary"
      />
      <VArrow x={CX} y1={70} y2={112} tone="primary" />
      <Caption x={CX + 14} y={86} color={C.primary} weight={600}>
        adhar.safe(…)   adhar.cached(…)
      </Caption>
      <Caption x={CX + 14} y={100} color={C.primary} weight={600}>
        adhar.publish(…)   adhar.save(…)
      </Caption>

      <GroupBox
        x={24}
        y={112}
        w={672}
        h={204}
        label="AdharFacade — framework-neutral · 23 accessors · shortcuts"
      />
      <Plate x={44} y={142} w={632} h={76} />
      <Mono x={CX} y={164} anchor="middle" size={11} color={C.dim}>
        LoggingFacade · MetricsFacade · TracingFacade
      </Mono>
      <Mono x={CX} y={180} anchor="middle" size={11} color={C.dim}>
        CacheFacade · SecurityFacade · MessagingFacade …
      </Mono>
      <Mono x={CX} y={196} anchor="middle" size={11} color={C.dim}>
        (lazy, gated by AdharModuleAccess)
      </Mono>
      <Box
        x={44}
        y={234}
        w={632}
        h={60}
        title="FRAMEWORK ADAPTER LAYER"
        lines={["Spring · Quarkus · Micronaut · Helidon · Vert.x"]}
        tone="accent"
      />

      <VArrow x={CX} y1={316} y2={344} />
      <Box
        x={56}
        y={344}
        w={608}
        h={84}
        title="INFRASTRUCTURE"
        lines={[
          "Kafka · RabbitMQ · JPA/Postgres · Caffeine",
          "OpenTelemetry · Micrometer/Prometheus",
          "Kubernetes · Dapr · OAuth2/JWT providers",
        ]}
      />
    </Frame>
  );
}

/* ---------------- 03-concepts: annotation path vs facade path ---------------- */

function AnnotationVsFacade() {
  const LX = 120;
  const RX = 520;
  const MX = 320;
  return (
    <Frame
      width={720}
      height={350}
      label="Two ways into one module: an @CircuitBreaker annotation handled by ResilienceAspect, and a direct adhar.resilient call. Both converge on CircuitBreakerFacade, which delegates to the Resilience4j registry via SpringCircuitBreakerAdapter."
    >
      <Caption x={8} y={16} size={11} weight={600} color={C.text}>
        Two ways into one module — identical implementation behind both
      </Caption>

      <Mono x={20} y={44} size={12} color={C.primary} weight={600}>
        @CircuitBreaker(&quot;payments&quot;)
      </Mono>
      <Mono x={20} y={60} size={11} color={C.dim}>
        public Receipt charge(Order o) &#123;…&#125;
      </Mono>
      <Mono x={410} y={44} size={12} color={C.accent} weight={600}>
        adhar.resilient(&quot;payments&quot;, …)
      </Mono>

      <VArrow x={LX} y1={70} y2={96} />
      <Box
        x={36}
        y={96}
        w={168}
        h={56}
        title="ResilienceAspect"
        tone="primary"
      />
      <Caption x={216} y={118}>
        AOP proxy, opt-in
      </Caption>
      <Caption x={216} y={132}>
        per annotated method
      </Caption>

      <line
        x1={LX}
        y1={152}
        x2={LX}
        y2={180}
        stroke={C.strong}
        strokeWidth={1.5}
      />
      <line
        x1={RX}
        y1={70}
        x2={RX}
        y2={180}
        stroke={C.strong}
        strokeWidth={1.5}
      />
      <Rail x1={LX} x2={RX} y={180} />
      <VArrow x={MX} y1={180} y2={204} />

      <Box
        x={216}
        y={204}
        w={208}
        h={46}
        title="CircuitBreakerFacade"
        tone="accent"
      />
      <Caption x={436} y={231}>
        module public API
      </Caption>

      <VArrow x={MX} y1={250} y2={272} />
      <Box
        x={192}
        y={272}
        w={256}
        h={58}
        title="Resilience4j registry"
        lines={["via SpringCircuitBreakerAdapter"]}
      />
    </Frame>
  );
}

/* ---------------- modules/event-sourcing: append, then fan out ---------------- */

function EventSourcingFlow() {
  const LEFT = 8;
  const BOXW = 404;
  const CX = LEFT + BOXW / 2;
  const TX = 428;
  const fanW = 240;
  const fanXs = [8, 268, 528];
  const fanCs = fanXs.map((x) => x + fanW / 2);

  return (
    <Frame
      width={780}
      height={376}
      minWidth={640}
      label="A command loads an aggregate through AggregateRepository, the aggregate decides and emits uncommitted domain events, EventStore.saveEvents appends them under an expected version, and EventBus.publish fans them out to projections, the saga manager and catch-up subscriptions."
    >
      <Box x={LEFT} y={14} w={BOXW} h={40} title="Command" tone="primary" />
      <VArrow x={CX} y1={54} y2={68} />

      <Box
        x={LEFT}
        y={68}
        w={BOXW}
        h={40}
        title="AggregateRepository.load(id, Order.class)"
        titleSize={12}
      />
      <Caption x={TX} y={83}>
        snapshot (if any) → applySnapshot
      </Caption>
      <Caption x={TX} y={98}>
        + getEventsAfterVersion → apply(event) per event
      </Caption>
      <VArrow x={CX} y1={108} y2={122} />

      <Box x={LEFT} y={122} w={BOXW} h={40} title="AggregateRoot" />
      <Caption x={TX} y={146}>
        business decision → uncommitted DomainEvent(s)
      </Caption>
      <VArrow x={CX} y1={162} y2={176} />

      <Box
        x={LEFT}
        y={176}
        w={BOXW}
        h={40}
        title="EventStore.saveEvents(id, events, expectedVersion)"
        titleSize={12}
      />
      <Caption x={TX} y={191}>
        version mismatch → ConcurrencyException
      </Caption>
      <Caption x={TX} y={206}>
        every snapshot-interval events → SnapshotStore.save
      </Caption>
      <VArrow x={CX} y1={216} y2={230} />

      <Box
        x={LEFT}
        y={230}
        w={BOXW}
        h={40}
        title="EventBus.publish(event)"
        tone="accent"
      />

      <line
        x1={CX}
        y1={270}
        x2={CX}
        y2={288}
        stroke={C.strong}
        strokeWidth={1.5}
      />
      <Rail x1={fanCs[0]} x2={fanCs[2]} y={288} />
      {fanCs.map((c, i) => (
        <VArrow key={i} x={c} y1={288} y2={304} />
      ))}

      <Box
        x={fanXs[0]}
        y={304}
        w={fanW}
        h={56}
        title="Projections"
        lines={["read models, checkpointed"]}
      />
      <Box
        x={fanXs[1]}
        y={304}
        w={fanW}
        h={56}
        title="SagaManager"
        lines={["multi-step workflows"]}
      />
      <Box
        x={fanXs[2]}
        y={304}
        w={fanW}
        h={56}
        title="CatchUpSubscription"
        lines={["rebuild / late subscriber"]}
      />
    </Frame>
  );
}

/* ---------------- modules/grpc: two halves plus the interceptor order ------- */

function GrpcServerClient() {
  const colW = 386;
  const sX = 8;
  const cX = 434;
  const sC = sX + colW / 2;
  const cC = cX + colW / 2;
  const chain = [
    "Metrics",
    "ConcurrencyLimit",
    "Auth",
    "Tracing",
    "Logging",
    "Exception",
  ];
  const bw = 126;
  const gap = 9;
  const xs = chain.map((_, i) => 8 + i * (bw + gap));
  const cs = xs.map((x) => x + bw / 2);

  return (
    <Frame
      width={828}
      height={396}
      minWidth={660}
      label="On the server GrpcServiceRegistrar hands @GrpcService beans to AdharGrpcServer; on the client GrpcClientBeanPostProcessor injects channels from AdharGrpcClientFactory, which caches one channel per name. They meet over HTTP/2 on port 9090, and the server interceptor chain runs Metrics, ConcurrencyLimit, Auth, Tracing, Logging and Exception outermost-first before your service implementation."
    >
      <Caption x={sX} y={18} size={11} weight={700} color={C.primary}>
        SERVER
      </Caption>
      <Caption x={cX} y={18} size={11} weight={700} color={C.accent}>
        CLIENT
      </Caption>

      <Box x={sX} y={30} w={colW} h={40} title="@GrpcService beans" />
      <VArrow x={sC} y1={70} y2={84} />
      <Box
        x={sX}
        y={84}
        w={colW}
        h={52}
        title="GrpcServiceRegistrar"
        lines={["(afterSingletons…)"]}
      />
      <VArrow x={sC} y1={136} y2={150} />
      <Box
        x={sX}
        y={150}
        w={colW}
        h={52}
        title="AdharGrpcServer"
        lines={["addService / start"]}
        tone="primary"
      />

      <Box x={cX} y={30} w={colW} h={40} title={'@GrpcClient("payments")'} />
      <VArrow x={cC} y1={70} y2={84} />
      <Box x={cX} y={84} w={colW} h={52} title="GrpcClientBeanPostProc." />
      <VArrow x={cC} y1={136} y2={150} />
      <Box
        x={cX}
        y={150}
        w={colW}
        h={52}
        title="AdharGrpcClientFactory"
        lines={["getChannel(name) cached"]}
        tone="accent"
      />

      <path
        d={`M ${cC} 202 L ${cC} 230 L ${sC} 230 L ${sC} 206`}
        fill="none"
        stroke={C.strong}
        strokeWidth={1.5}
        markerEnd="url(#dk-arrow)"
      />
      <Caption x={(sC + cC) / 2} y={224} anchor="middle" size={11} weight={600}>
        HTTP/2 :9090
      </Caption>

      <Caption x={8} y={268} size={11} weight={600} color={C.text}>
        server interceptor chain, outermost first
      </Caption>
      {chain.map((name, i) => (
        <g key={name}>
          <Box
            x={xs[i]}
            y={280}
            w={bw}
            h={40}
            title={name}
            titleSize={11}
            tone={i === 0 ? "primary" : "plain"}
          />
          {i < chain.length - 1 && (
            <HArrow y={300} x1={xs[i] + bw + 2} x2={xs[i] + bw + gap - 2} />
          )}
        </g>
      ))}
      <VArrow x={cs[5]} y1={320} y2={342} />
      <Box
        x={cs[5] - 75}
        y={342}
        w={150}
        h={40}
        title="your service impl"
        titleSize={11}
        tone="accent"
      />
    </Frame>
  );
}

/* ---------------- modules/persistence: four concerns, one session ----------- */

function PersistenceLayers() {
  const concerns: [string, string][] = [
    ["AuditableEntity", "@CreatedDate / @CreatedBy / @Version"],
    ["SoftDeletableEntity", '@SQLRestriction("deleted=false")'],
    ["Multi-tenancy", "TenantContext → schema resolver"],
    ["Outbox", "row written in the SAME transaction"],
  ];

  return (
    <Frame
      width={740}
      height={408}
      label="PersistenceFacade delegates to SpringPersistenceAdapter over the same JPA session that carries auditing, soft delete, multi-tenancy and the outbox; the business row and the outbox row commit together, and OutboxPublisher polls with SELECT FOR UPDATE SKIP LOCKED before handing each event to OutboxRelay."
    >
      <Box
        x={8}
        y={14}
        w={300}
        h={40}
        title="your @Service (@Transactional)"
        tone="primary"
      />
      <VArrow x={158} y1={54} y2={74} />

      <Box x={8} y={74} w={300} h={40} title="PersistenceFacade" />
      <HArrow y={94} x1={312} x2={396} />
      <Caption x={354} y={85} anchor="middle">
        delegate
      </Caption>
      <Box
        x={400}
        y={66}
        w={332}
        h={56}
        title="SpringPersistenceAdapter"
        lines={["EntityManager + TxManager"]}
      />

      <VArrow x={158} y1={114} y2={138} />
      <Plate x={8} y={138} w={724} h={116} />
      {concerns.map(([name, detail], i) => (
        <g key={name}>
          <Mono x={28} y={164 + i * 26} size={11.5} weight={600}>
            {name}
          </Mono>
          <Mono x={200} y={164 + i * 26} size={11} color={C.dim}>
            {detail}
          </Mono>
        </g>
      ))}

      <VArrow x={158} y1={254} y2={282} />
      <Caption x={158} y={298} anchor="middle" size={11} weight={600}>
        COMMIT
      </Caption>

      <VArrow x={561} y1={254} y2={278} />
      <Box
        x={390}
        y={278}
        w={342}
        h={56}
        title="OutboxPublisher polls"
        lines={["SELECT … FOR UPDATE SKIP LOCKED"]}
      />
      <VArrow x={561} y1={334} y2={356} />
      <Box
        x={430}
        y={356}
        w={262}
        h={40}
        title="OutboxRelay.relay(event)"
        tone="accent"
      />
    </Frame>
  );
}

/** Adhar Kit docs diagrams. Every key is prefixed "nka-". */

/* Quick Start: from the pom to a running, inspectable service. */
const QuickstartFlow = () => (
  <Flow
    label="The Quick Start service: the pom inherits adhar-kit-parent and adds adhar-kit-starter; application.yml sets the module gates and opens every path for the demo; GreetingService takes AdharFacade by injection and uses traced, count and cached; GET /greet/ada answers Hello, ada; /actuator/adhar reports eleven modules enabled and eleven disabled."
    caption="One dependency, one injected object. The actuator endpoint shows which facade modules are live."
    nodes={[
      { title: "pom.xml", lines: ["adhar-kit-parent", "adhar-kit-starter"], tone: "primary" },
      { title: "application.yml", lines: ["adhar.kit.modules.*", "permit-all (demo)"] },
      { title: "GreetingService", lines: ["AdharFacade injected", "traced · count · cached"] },
      { title: "GET /greet/ada", lines: ["Hello, ada"] },
      { title: "/actuator/adhar", lines: ["11 enabled", "11 disabled"], tone: "accent" },
    ]}
    edges={[{ label: "builds" }, { label: "wires" }, { label: "serves" }, { label: "reports" }]}
    gap={40}
  />
);

/* Concepts: what Spring Boot wires at startup, and which switch controls each part. */
const SpringWiring = () => (
  <Ladder
    label="Spring Boot startup. adhar.kit.enabled turns on AdharKitAutoConfiguration, which prints the banner and registers the module registry, the actuator endpoint and graceful shutdown. adhar.kit.modules.<id> becomes one AdharModuleAccess map. SpringAdharFacadeConfiguration then creates the AdharFacade bean from that map, wires the Tracer and CircuitBreakerRegistry beans into it and applies customizers. Separately, each module's own auto-configuration is controlled by adhar.<module>.enabled. The first getX() call checks the gate and builds the sub-facade once."
    heading={["switch or class", "what it controls"]}
    width={800}
    boxW={290}
    caption="Two independent switch families: the facade gate (adhar.kit.modules.*) and each module's own adhar.<module>.enabled."
    rungs={[
      {
        name: "adhar.kit.enabled",
        detail: "default true",
        adds: ["AdharKitAutoConfiguration: banner, module registry,", "/actuator/adhar, graceful shutdown"],
        tone: "primary",
      },
      {
        name: "adhar.kit.modules.<id>",
        detail: "22 ids · 11 on by default",
        adds: ["AdharModuleAccess: one map, read by AdharFacade", "and by the module registry"],
      },
      {
        name: "SpringAdharFacadeConfiguration",
        detail: "runs after the above",
        adds: ["AdharFacade bean; wires the Tracer and", "CircuitBreakerRegistry beans; applies customizers"],
      },
      {
        name: "adhar.<module>.enabled",
        detail: "one per module · mostly true",
        adds: ["each module's own @AutoConfiguration: its beans,", "aspects and filters — independent of the gate"],
      },
      {
        name: "adhar.getCache()",
        detail: "first call",
        adds: ["checks the gate, then builds the sub-facade once"],
        tone: "accent",
      },
    ]}
  />
);

/* Concepts: the facade gate versus a module's own switch. */
const TwoSwitches = () => (
  <Split
    label="Two switches. adhar.kit.modules.<id> gates AdharFacade accessors and shortcuts; it is read on Spring Boot only, eleven ids are on by default, a disabled accessor throws IllegalStateException, and it never stops a module's beans. adhar.<module>.enabled gates the module's own Spring auto-configuration; each module reads it with @ConditionalOnProperty, it is on when absent for almost every module, and turning it off removes that module's beans, aspects and filters without changing the facade gate."
    width={760}
    left={{
      heading: "adhar.kit.modules.<id>",
      tone: "primary",
      items: [
        "Gates AdharFacade accessors and shortcuts",
        "Read on Spring Boot only",
        "11 on, 11 off by default",
        "Off: getX() throws IllegalStateException",
        "Never stops a module's beans",
      ],
      note: "Reported by the banner and /actuator/adhar",
    }}
    right={{
      heading: "adhar.<module>.enabled",
      tone: "accent",
      items: [
        "Gates the module's own auto-configuration",
        "Read by each module's @ConditionalOnProperty",
        "On when absent, for almost every module",
        "Off: no beans, aspects or filters from it",
        "Leaves the facade gate unchanged",
      ],
      note: "Example: adhar.security.enabled=false",
    }}
  />
);

/* Framework Support: how each runtime obtains the one AdharFacade singleton. */
const FrameworkAdapters = () => (
  <Stack
    label="Every runtime reaches the same AdharFacade singleton. Spring Boot's SpringAdharFacadeConfiguration builds it from adhar.kit.modules.*. Quarkus and Helidon MP use one CDI producer, Micronaut a factory with generated bean definitions, Helidon SE and Vert.x a static bootstrap. Each declares its runtime to FrameworkDetector and binds the container's MeterRegistry, OpenTelemetry and CircuitBreakerRegistry to the facade. Without a container, call getInstance() yourself."
    caption="Outside Spring Boot the module switches come from the Micronaut Environment, system properties, ADHAR_KIT_MODULES_<ID> and MicroProfile Config."
    width={780}
    layers={[
      { name: "Your code", items: "the same AdharFacade calls on every runtime", tone: "primary" },
      { name: "Spring Boot — SpringAdharFacadeConfiguration", items: "@Bean from adhar.kit.modules.*; Spring's Tracer, MeterRegistry and CircuitBreakerRegistry" },
      { name: "Quarkus / Helidon MP — CdiAdharFacadeProducer", items: "CDI @Produces; declares QUARKUS or HELIDON; binds the container's beans" },
      { name: "Micronaut — MicronautAdharFacadeFactory", items: "@Factory @Context, bean definitions in the jar; reads the Environment" },
      { name: "Helidon SE / Vert.x — HelidonSeBootstrap, VertxAdharFacadeBootstrap", items: "static adhar(); Vert.x can also store it in sharedData()" },
      { name: "AdharFacade.getInstance()", items: "one process-wide singleton; switches from configuration; customizers applied once", tone: "accent" },
    ]}
  />
);

/* Modules Overview: the real dependency edges between kit artifacts. */
const ModuleDependencies = () => (
  <Frame
    width={760}
    height={452}
    label="Module dependencies. adhar-kit-starter requires twenty-three modules and declares adhar-kit-batch optional; it does not include temporal, test-commons or the maven plugin. Nineteen artifacts require adhar-kit-commons at compile scope. docs, kubernetes, security and tracing depend on commons only optionally, test-commons depends on commons, batch and temporal at provided scope, and core, grpc and temporal have no kit dependency at all. Every other edge between sibling modules is optional."
  >
    <Box
      x={8}
      y={8}
      w={744}
      h={56}
      title="adhar-kit-starter"
      lines={["requires 23 modules · adhar-kit-batch is optional · no temporal, test-commons or maven-plugin"]}
      tone="primary"
    />
    <line x1={380} y1={68} x2={380} y2={86} stroke={C.strong} strokeWidth={1.5} markerEnd="url(#dk-arrow)" />
    <Box
      x={8}
      y={90}
      w={744}
      h={92}
      title="Require adhar-kit-commons (compile scope)"
      lines={[
        "ai · analytics · batch · cache · config · dapr · event-sourcing",
        "graphql · health · logging · maven-plugin · messaging · metrics",
        "notification · perf-profiler · persistence · resilience · rewrite",
      ]}
    />
    <Box
      x={8}
      y={194}
      w={366}
      h={56}
      title="commons is optional"
      lines={["docs · kubernetes · security · tracing"]}
      tone="muted"
    />
    <Box
      x={386}
      y={194}
      w={366}
      h={56}
      title="provided scope"
      lines={["test-commons → commons, batch, temporal"]}
      tone="muted"
    />
    <line x1={380} y1={254} x2={380} y2={272} stroke={C.strong} strokeWidth={1.5} markerEnd="url(#dk-arrow)" />
    <Box
      x={8}
      y={276}
      w={744}
      h={56}
      title="adhar-kit-commons"
      lines={["framework detection · AdharCloudEvent · DDD annotations · tenant and correlation context"]}
      tone="accent"
    />
    <Box
      x={8}
      y={344}
      w={744}
      h={44}
      title="No kit dependency: adhar-kit-core · adhar-kit-grpc · adhar-kit-temporal"
      tone="muted"
    />
    <Caption x={8} y={410} weight={600} color={C.text}>
      Optional sibling edges (never resolved transitively)
    </Caption>
    <Caption x={8} y={428}>
      resilience → metrics · analytics → persistence, messaging · batch → logging
    </Caption>
    <Caption x={8} y={444}>
      cache, config, event-sourcing, messaging, notification, persistence, security → dapr
    </Caption>
  </Frame>
);

/* Building & Contributing: what each Maven phase enforces in the kit build. */
const BuildLifecycle = () => (
  <Pipeline
    label="The kit build by phase. validate runs the Maven Enforcer: Java 25 or later and Maven 3.8 or later. compile builds Java 25 sources with Lombok and keeps parameter names. test runs Surefire on *Test and *Tests classes with a five-minute per-test timeout. integration-test runs Failsafe on *IT classes in modules that bind it, with Docker for TestContainers. verify runs the JaCoCo check: 80 percent instruction coverage per module."
    caption="CI runs mvn verify -Djacoco.skip=true on JDK 25. Run the coverage gate locally before you merge."
    stages={[
      { name: "validate", detail: "maven-enforcer", guarantee: "Java 25+\nMaven 3.8+" },
      { name: "compile", detail: "Java 25 + Lombok", guarantee: "-parameters" },
      { name: "test", detail: "Surefire", guarantee: "*Test, *Tests\n5 m per-test timeout" },
      { name: "integration-test", detail: "Failsafe, opt-in", guarantee: "*IT, IT*, *ITCase\nneeds Docker" },
      { name: "verify", detail: "jacoco:check", guarantee: "80% instructions\nper module", tone: "accent" },
    ]}
  />
);

/* API Docs: the spec-first path from a written contract to Swagger UI. */
const DocsSpecFirst = () => (
  <Flow
    label="Spec-first API documentation. You write api/v1/openapi.yaml. The adhar:openapi-lint goal checks it at validate; adhar:openapi generates the <basePackage>.api.v1 interfaces and models and copies the spec into the jar. adhar-kit-commons serves it at GET /api/v1/openapi.yaml, and adhar-kit-docs points Swagger UI at it through ShippedSpecSwaggerUi."
    caption="springdoc's /v3/api-docs, derived from the code, stays available for tools."
    nodes={[
      { title: "api/v1/openapi.yaml", lines: ["the contract you write"], tone: "primary" },
      { title: "adhar:openapi-lint", lines: ["validate phase"] },
      { title: "adhar:openapi", lines: ["<basePackage>.api.v1", "spec copied into the jar"] },
      { title: "GET /api/v1/openapi.yaml", lines: ["adhar-kit-commons"] },
      { title: "Swagger UI", lines: ["ShippedSpecSwaggerUi", "adhar-kit-docs"], tone: "accent" },
    ]}
    edges={[{}, {}, {}, {}]}
    gap={34}
  />
);

/* Test Commons: what @AdharIntegrationTest does before your test runs. */
const TestContainers = () => (
  <Flow
    label="@AdharIntegrationTest lists containers such as POSTGRES and KAFKA. AdharKitExtension starts each one once per JVM through TestContainerRegistry, publishes its connection details as Spring properties such as spring.datasource.url and spring.kafka.bootstrap-servers, the @SpringBootTest context binds to them, and your test reads them through @ContainerProperty fields or ContainerConnectionInfo."
    caption="Containers start before the Spring context, so the context binds to them with no @DynamicPropertySource in your test."
    nodes={[
      { title: "@AdharIntegrationTest", lines: ["POSTGRES, KAFKA, …"], tone: "primary" },
      { title: "AdharKitExtension", lines: ["starts each container", "once per JVM"] },
      { title: "Spring properties", lines: ["spring.datasource.url", "spring.kafka.bootstrap-servers"] },
      { title: "@SpringBootTest", lines: ["context binds to", "the containers"] },
      { title: "your test", lines: ["@ContainerProperty", "ContainerConnectionInfo"], tone: "accent" },
    ]}
    edges={[{}, {}, {}, {}]}
    gap={34}
  />
);

/* Rewrite: the two ways to use the recipes. */
const RewritePaths = () => (
  <Split
    label="Two ways to use adhar-kit-rewrite. At build time, add it as a dependency of the OpenRewrite Maven plugin, name a recipe, and run rewrite:dryRun to get a patch or rewrite:run to change the sources. In code, RewriteFacade's dryRun and apply write a rewrite.yml and return the Maven command, runInProcess runs recipes on in-memory sources and returns a RewriteImpactReport with per-file diffs, and validateCatalog lists recipe names that do not resolve."
    width={760}
    left={{
      heading: "Build time: rewrite-maven-plugin",
      tone: "primary",
      items: [
        "Add adhar-kit-rewrite as a plugin dependency",
        "Name a recipe class or FullModernization",
        "rewrite:dryRun writes a patch, changes nothing",
        "rewrite:run applies the changes",
      ],
      note: "Upstream recipes need their own artifact on the plugin",
    }}
    right={{
      heading: "In code: RewriteFacade",
      tone: "accent",
      items: [
        "dryRun / apply: write rewrite.yml + the command",
        "runInProcess: run recipes on in-memory sources",
        "Impact report: per-file diffs, Markdown or JSON",
        "validateCatalog: list names that do not resolve",
      ],
      note: "adhar.getRewrite() needs adhar.kit.modules.rewrite=true",
    }}
  />
);

/** Adhar Kit docs diagrams. Every key is prefixed "nkb-". */

/** Adhar Kit docs diagrams. Every key is prefixed "nkc-". */

/* ---- kubernetes ---- */
// KEY nkc-kubernetes-wiring = NkcKubernetesWiring
const NkcKubernetesWiring = () => (
  <Split
    label="KubernetesAutoConfiguration registers only the pieces that are safe anywhere: the graceful-shutdown readiness gate, the kubernetesReadiness and kubernetesLiveness health indicators, and CachedServiceDiscovery once a KubernetesClient bean exists. You declare the KubernetesClient, the deployment, ingress, autoscaler and monitoring services, and the three bean post-processors that act on the annotations."
    caption="Services, watches and leader election also open their own default Fabric8 client, so they ignore master-url."
    left={{
      heading: "Auto-configured",
      tone: "primary",
      items: [
        "GracefulShutdownHandler (readiness gate)",
        "kubernetesReadiness indicator (Actuator)",
        "kubernetesLiveness indicator (Actuator)",
        "CachedServiceDiscovery (needs a client bean)",
      ],
      note: "Safe outside a cluster",
    }}
    right={{
      heading: "You declare",
      tone: "accent",
      items: [
        "KubernetesClient (master-url, namespace)",
        "Deployment / Ingress / HPA / monitoring services",
        "LeaderElectedBeanPostProcessor",
        "KubernetesWatchBeanPostProcessor + watchers",
        "AutoScaleBeanPostProcessor",
      ],
      note: "Guard with a profile: construction needs a cluster",
    }}
  />
);

// KEY nkc-kubernetes-shutdown = NkcKubernetesShutdown
const NkcKubernetesShutdown = () => (
  <Flow
    label="On SIGTERM the context stops GracefulShutdownHandler first because it has the highest lifecycle phase. Readiness turns OUT_OF_SERVICE, the handler sleeps for pre-stop-drain-seconds while the pod keeps serving, and only then do the leader-election and other lifecycle beans stop and the context close."
    caption="The handler has the highest SmartLifecycle phase, so it stops before everything else."
    nodes={[
      { title: "SIGTERM", lines: ["context close"], tone: "muted" },
      { title: "readiness", lines: ["OUT_OF_SERVICE"], tone: "primary" },
      { title: "drain", lines: ["pre-stop-drain-seconds", "still serving"] },
      { title: "other beans stop", lines: ["Leases released"] },
      { title: "exit", tone: "muted" },
    ]}
    edges={[{}, { label: "endpoints drop pod" }, {}, {}]}
  />
);

/* ---- logging ---- */
// KEY nkc-logging-paths = NkcLoggingPaths
const NkcLoggingPaths = () => (
  <Split
    label="Two output paths in adhar-kit-logging. Left: log statements and the @Loggable, @LogExecutionTime, @LogExceptions, @Audit and @LogMetrics aspects write straight to SLF4J and are masked by MaskingJsonEncoder in logback. Right: @BusinessEvent, @LogOperation, @TrackPerformance, @LogBatchJob, the typed event loggers and the REST API filter build AppLogEvents that AppLogEventPublisher enriches from the MDC, masks with LogDataMasker and hands to every AppLogEventSink."
    caption="Both paths end in the logback appenders from the bundled logback-spring.xml."
    left={{
      heading: "SLF4J path",
      items: [
        "log.info, LoggingFacade, AdharLogger",
        "@Loggable  @LogExecutionTime  @LogExceptions",
        "@Audit -> AUDIT.*   @LogMetrics -> METRICS.*",
        "masked in logback by MaskingJsonEncoder",
        "11 fixed keys, value always ********",
      ],
      note: "key=value and key: value pairs only",
    }}
    right={{
      heading: "Event path",
      tone: "primary",
      items: [
        "@BusinessEvent  @LogOperation  @TrackPerformance",
        "@LogBatchJob, typed loggers, REST API filter",
        "AppLogEventPublisher: enrich from MDC",
        "LogDataMasker: strategy, extra keys, patterns",
        "sinks -> Slf4jAppLogEventSink (ADHAR_EVENT.*)",
      ],
      note: "synchronous, on the calling thread",
    }}
  />
);

/* ---- maven-plugin ---- */
// KEY nkc-maven-plugin-phases = NkcMavenPluginPhases
const NkcMavenPluginPhases = () => (
  <Ladder
    label="Default lifecycle phase of each adhar-kit-maven-plugin goal. validate: openapi-lint, validate, version, deps, bom. generate-sources: openapi and generate. verify: openapi-diff and cve. deploy: release. No phase, run explicitly: scaffold, adr, catalog."
    caption="A goal runs in its phase only once it is listed in <executions>; adhar-kit-parent binds openapi-lint and openapi."
    heading={["Default phase", "Goals"]}
    boxW={196}
    rungs={[
      { name: "validate", tone: "primary", adds: ["adhar:openapi-lint · adhar:validate", "adhar:version · adhar:deps · adhar:bom"] },
      { name: "generate-sources", tone: "primary", adds: ["adhar:openapi → target/generated-sources/openapi", "adhar:generate → target/generated-sources/adhar"] },
      { name: "verify", tone: "primary", adds: ["adhar:openapi-diff (against a git revision or release)", "adhar:cve (Sonatype OSS Index)"] },
      { name: "deploy", tone: "primary", adds: ["adhar:release (version, changelog, tag, optional deploy)"] },
      { name: "none", detail: "run explicitly", tone: "muted", adds: ["adhar:scaffold · adhar:adr · adhar:catalog"] },
    ]}
  />
);

/* ---- messaging ---- */
// KEY nkc-messaging-pipeline = NkcMessagingPipeline
const NkcMessagingPipeline = () => (
  <Ladder
    label="MessagingFacade publishes through the selected MessagePublisher (Kafka, RabbitMQ or Dapr). On the consume side the MessageListener hands each message to an optional deduplication handler, then an optional retry handler, then your consumer; when retries are exhausted the dead-letter publisher sends the message to the topic plus .dlq."
    caption="Dedup and retry are added per subscription only when enabled; the DLQ step needs retry enabled and a publisher."
    heading={["Stage", "What it does"]}
    boxW={270}
    rungs={[
      {
        name: "publish(topic, key, payload)",
        detail: "MessagePublisher",
        adds: ["Kafka, RabbitMQ or Dapr - first match wins", "Blocks until sent; a failure logs WARN, does not throw"],
        tone: "primary",
      },
      {
        name: "MessageListener",
        detail: "subscribe(topic, group, type, fn)",
        adds: ["Kafka container, Rabbit queue or Dapr stream", "Your handler runs on the broker's consumer thread"],
      },
      {
        name: "DeduplicatingMessageHandler",
        detail: "common.dedup.enabled (off)",
        adds: ["Key: ce-id header, then messageId header", "Seen within ttl-ms: skipped and treated as success"],
      },
      {
        name: "RetryingMessageHandler",
        detail: "common.retry.enabled (on)",
        adds: ["Any exception retries, up to max-attempts", "Exponential backoff, slept on the consumer thread"],
      },
      {
        name: "Consumer<T>",
        detail: "your handler",
        adds: ["Must be idempotent: delivery is at-least-once at best"],
        tone: "accent",
      },
      {
        name: "DeadLetterPublisher",
        detail: "common.dlq.enabled (on)",
        adds: ["After the last attempt: publish to <topic>.dlq", "Adds x-dlq, x-dlq-attempts, x-dlq-exception-* headers"],
      },
    ]}
  />
);

/* ---- metrics ---- */
// KEY nkc-metrics-http-path = NkcMetricsHttpPath
const NkcMetricsHttpPath = () => (
  <Flow
    label="HttpMetricsFilter times each servlet request, resolves the uri tag from the handler pattern or a path normalised to {id}, passes it through TagCardinalityLimiter which admits the first max-uri-tags values and maps the rest to other, records the adhar.http.server.requests timer in the MeterRegistry alongside the annotation, facade and JVM meters, and the registry is scraped at /actuator/prometheus or pushed over OTLP."
    caption="The same limited uri feeds SloRecorder, which publishes error budget and burn rate per configured target."
    nodes={[
      { title: "HttpMetricsFilter", lines: ["times each request", "method, status, outcome"] },
      { title: "uri tag", lines: ["handler pattern,", "else path with {id}"] },
      { title: "TagCardinalityLimiter", lines: ["first max-uri-tags", "values, then other"] },
      { title: "MeterRegistry", lines: ["+ aspects, facade,", "JVM collectors"], tone: "primary" },
      { title: "Export", lines: ["/actuator/prometheus", "OTLP push (opt-in)"], tone: "accent" },
    ]}
    edges={[{ label: "path" }, { label: "value" }, { label: "timer" }, { label: "scrape / push" }]}
  />
);

/* ---- notification ---- */
// KEY nkc-notification-send = NkcNotificationSend
const NkcNotificationSend = () => (
  <Ladder
    label="DefaultNotificationService.send runs in a fixed order: it first picks the first channel whose supports(type) is true and throws UnsupportedOperationException if none does; then the opt-out, rate-limit and idempotency guards can each return early; then the channel sends, and a failure goes to the retry handler with exponential backoff; every delivery attempt outcome is written to history, and a CloudEvent only when a publisher is wired."
    caption="send() is synchronous; sendAsync() runs the same steps on the configured executor."
    heading={["Step", "What happens"]}
    rungs={[
      { name: "findChannel(type)", detail: "first supports(type)", adds: ["No match: UnsupportedOperationException,", "thrown before any guard runs"], tone: "primary" },
      { name: "opt-out", detail: "NotificationPreferenceStore", adds: ["Opted out: return quietly, no history entry"] },
      { name: "rate limit", detail: "rate-limit.enabled only", adds: ["Over the window: return, failure entry", "\"Rate limit exceeded\""] },
      { name: "idempotency", detail: "metadata idempotencyKey", adds: ["Key seen within ttl-ms: return quietly"] },
      { name: "channel.send", detail: "email, webhook, SMS, ...", adds: ["Success: history entry, CloudEvent if a", "publisher is wired (none by default)"], tone: "accent" },
      { name: "retry handler", detail: "backoff-ms x 2^n", adds: ["Exhausted: failure entry, then", "RuntimeException to the caller"] },
    ]}
  />
);

/* ---- perf-profiler ---- */
// KEY nkc-perf-profiler-paths = NkcProfilerPaths
const NkcProfilerPaths = () => (
  <Ladder
    label="Path of a @Profiled call through ProfilingAspect: the sample-rate gate lets an unsampled call run with nothing recorded. A sampled call is timed with System.nanoTime and always records a Micrometer timer named adhar.profiler.<name>. A call over slowThresholdMs logs a warning and publishes a SlowCallEvent. If the method fits under max-tracked-methods, the call is recorded in the ProfilingRegistry, which keeps a rolling window with HdrHistogram percentiles and publishes a debounced SlowCallThresholdBreachedEvent on a p99 breach. The registry is what /actuator/profiling reads."
    heading={["step", "what it records"]}
    width={800}
    boxW={240}
    caption="ProfilerFacade.profile(...) skips the gate and the timer and writes only to its own registry."
    rungs={[
      { name: "@Profiled call", detail: "through the Spring proxy", adds: ["self-calls bypass the aspect: nothing recorded"], tone: "primary" },
      { name: "sample-rate gate", detail: "ThreadLocalRandom draw", adds: ["not sampled: method runs, nothing recorded"] },
      { name: "time the call", detail: "System.nanoTime", adds: ["Micrometer timer adhar.profiler.<name>", "tags class, method, success, error"] },
      { name: "slow check", detail: "slowThresholdMs, logSlow", adds: ["WARN log + SlowCallEvent, once per slow call"] },
      { name: "max-tracked-methods", detail: "cap on distinct keys", adds: ["over the cap: timer only, no registry entry"] },
      { name: "ProfilingRegistry", detail: "rolling window, HdrHistogram", adds: ["avg/min/max/p95/p99 in whole ms", "p99 breach: SlowCallThresholdBreachedEvent"], tone: "accent" },
    ]}
  />
);

/* ---- persistence ---- */
// KEY nkc-persistence-outbox-states = NkcPersistenceOutboxStates
const NkcPersistenceOutboxStates = () => (
  <Ladder
    label="Outbox row lifecycle: DomainEventOutboxBridge inserts a PENDING row before your transaction commits; OutboxPublisher fetches due PENDING or FAILED rows and calls OutboxRelay.relay; success marks the row PROCESSED, a failure marks it FAILED with a backed-off next_attempt_at, and reaching max-attempts marks it DEAD."
    caption="DEAD rows are never retried automatically. Reset status to PENDING to redrive."
    heading={["Row state", "What moves it"]}
    boxW={236}
    rungs={[
      { name: "PENDING", detail: "attempts=0, due now", adds: ["Inserted BEFORE_COMMIT, inside your transaction,", "by DomainEventOutboxBridge (or your own save)"], tone: "primary" },
      { name: "relay(event)", detail: "every poll-interval-ms", adds: ["OutboxPublisher fetches due PENDING/FAILED rows;", "success → PROCESSED (processed_at set)"], tone: "accent" },
      { name: "FAILED", detail: "attempts+1, last_error", adds: ["relay() threw; next_attempt_at = now +", "min(initial × multiplier^(attempts−1), max)"] },
      { name: "DEAD", detail: "attempts ≥ max-attempts", adds: ["Logged at ERROR; no automatic redrive"], tone: "muted" },
    ]}
  />
);

/* ---- resilience ---- */
// KEY nkc-resilience-chain = NkcResilienceChain
const NkcResilienceChain = () => (
  <Ladder
    label="ResilienceAspect wraps an annotated method in one fixed decorator chain: Retry outermost, then CircuitBreaker, RateLimit, TimeLimiter and Bulkhead innermost, with the optional ChaosPolicy applied just before the method body. Only when the whole chain has failed does the caller get the fallbackMethod result, else a cached last good result, else the original exception."
    caption="One fallback for the whole chain; it runs after retries are exhausted, not on each failed attempt."
    heading={["Decorator", "What it does in this position"]}
    rungs={[
      {
        name: "caller",
        adds: ["on final failure: fallbackMethod,", "else FallbackCache, else rethrow"],
        tone: "primary",
      },
      { name: "@Retry", adds: ["outermost: re-runs everything below"] },
      { name: "@CircuitBreaker", adds: ["records every attempt; fails fast when OPEN"] },
      { name: "@RateLimit", adds: ["takes a permit only for calls the breaker let through"] },
      { name: "@TimeLimiter", adds: ["deadline for one attempt, starts after the permit"] },
      { name: "@Bulkhead", adds: ["innermost: semaphore permit held for one attempt"] },
      {
        name: "your method",
        detail: "+ ChaosPolicy, if enabled",
        adds: ["runs once per attempt"],
        tone: "accent",
      },
    ]}
  />
);

/* ---- security ---- */
// KEY nkc-security-layers = NkcSecurityLayers
const NkcSecurityLayers = () => (
  <Flow
    label="A request passes the opt-in servlet filters (rate limiting, API key), then the stateless SecurityFilterChain that decodes the JWT and applies URL rules ending in anyRequest().authenticated(), then AccessControlAspect checks @RequiresRole and @RequiresPermission before your method runs."
    caption="Each layer can stop the request: filters with 429/401, the chain with 401/403, the aspect with AccessDeniedException."
    nodes={[
      { title: "request" },
      { title: "servlet filters", lines: ["RateLimitingFilter", "ApiKeyAuthentication", "both opt-in"] },
      { title: "SecurityFilterChain", lines: ["STATELESS, JWT decode", "URL rules, then", "anyRequest().authenticated()"], tone: "primary" },
      { title: "AccessControlAspect", lines: ["@RequiresRole", "@RequiresPermission"] },
      { title: "your method", tone: "accent" },
    ]}
    edges={[{}, {}, { label: "SecurityContext" }, {}]}
  />
);

/* ---- tracing ---- */
// KEY nkc-tracing-pipeline = NkcTracingPipeline
const NkcTracingPipeline = () => (
  <Flow
    label="Spans come from Spring Boot observations (HTTP, Kafka, RabbitMQ, JDBC), the TracingAspect annotations and the AdharTracing or TracingFacade API. The OpenTelemetry SDK sampler records them by probability, or always in tail mode. In tail mode TailSamplingSpanProcessor keeps traces with an error, a slow root or a random draw. Kept spans go through a BatchSpanProcessor to the OTLP, Zipkin or Jaeger exporter. SpanMetricsProcessor sees every recorded span."
    caption="SpanMetricsProcessor sits beside the export path and sees every recorded span, kept or not (span.duration, span.errors)."
    nodes={[
      { title: "Span sources", lines: ["Boot observations", "@NewSpan aspect", "AdharTracing API"], tone: "primary" },
      { title: "Sampler", lines: ["ratio: probability", "tail: alwaysOn"] },
      { title: "Tail sampling", lines: ["mode=tail only", "error · latency · rate"], tone: "muted" },
      { title: "BatchSpanProcessor", lines: ["512 spans / 5 s"] },
      { title: "Exporter", lines: ["OTLP gRPC or HTTP", "Zipkin · Jaeger"], tone: "accent" },
    ]}
    edges={[{ label: "record" }, { label: "buffer" }, { label: "keep" }, { label: "export", tone: "primary" }]}
  />
);

/* ---- batch: the runner's safety checks ---- */
// KEY nkc-batch-safety-checks = NkcBatchSafetyChecks
const NkcBatchSafetyChecks = () => (
  <Ladder
    label="The checks adhar-kit-batch's runner makes around your job in a run pod. Before the job: a run whose business date is not a business day of its calendar, when started by the schedule, a dependency or a backfill, exits 0 as skipped with reason calendar; a restart whose earlier execution ran a step the new image no longer has exits 2 with reason definition-changed. While it runs: the execution's lease is renewed, and SIGTERM stops the job at the next chunk boundary. When a step ends: control totals compare the counts, and a mismatch fails the run with exit 3, reason control-totals. After a completed run: housekeeping deletes old JobRepository records, keeping the newest ones and any run that can still be restarted."
    heading={["when", "what the runner checks"]}
    width={820}
    boxW={170}
    caption="Each check either lets the job run as written, or stops it with an exit code that says why."
    rungs={[
      { name: "Before", detail: "calendar", adds: ["not a business day, for a schedule, dependency or backfill run", "→ exit 0, skipped (calendar)"], tone: "primary" },
      { name: "Before", detail: "restart guard", adds: ["a restart into steps the new image no longer has", "→ exit 2 (definition-changed), nothing changed"] },
      { name: "During", detail: "lease + stop", adds: ["the lease is renewed while it runs;", "SIGTERM stops at the next chunk boundary"] },
      { name: "Step end", detail: "control totals", adds: ["read, written, skipped and filtered must add up", "→ else exit 3 (control-totals)"] },
      { name: "After", detail: "housekeeping", adds: ["deletes old JobRepository records after a completed run;", "keeps the newest and anything still restartable"], tone: "accent" },
    ]}
  />
);

export const kit = {
  "kit-facade-layers": FacadeLayers,
  "kit-annotation-vs-facade": AnnotationVsFacade,
  "kit-event-sourcing-flow": EventSourcingFlow,
  "kit-grpc-server-client": GrpcServerClient,
  "kit-persistence-layers": PersistenceLayers,
  "nka-quickstart-flow": QuickstartFlow,
  "nka-spring-wiring": SpringWiring,
  "nka-two-switches": TwoSwitches,
  "nka-framework-adapters": FrameworkAdapters,
  "nka-module-dependencies": ModuleDependencies,
  "nka-build-lifecycle": BuildLifecycle,
  "nka-docs-spec-first": DocsSpecFirst,
  "nka-test-containers": TestContainers,
  "nka-rewrite-paths": RewritePaths,
  "nkc-logging-paths": NkcLoggingPaths,
  "nkc-kubernetes-wiring": NkcKubernetesWiring,
  "nkc-kubernetes-shutdown": NkcKubernetesShutdown,
  "nkc-maven-plugin-phases": NkcMavenPluginPhases,
  "nkc-messaging-pipeline": NkcMessagingPipeline,
  "nkc-notification-send": NkcNotificationSend,
  "nkc-perf-profiler-paths": NkcProfilerPaths,
  "nkc-metrics-http-path": NkcMetricsHttpPath,
  "nkc-persistence-outbox-states": NkcPersistenceOutboxStates,
  "nkc-security-layers": NkcSecurityLayers,
  "nkc-tracing-pipeline": NkcTracingPipeline,
  "nkc-resilience-chain": NkcResilienceChain,
  "nkc-batch-safety-checks": NkcBatchSafetyChecks,
  /* ---------------- modules/ai ---------------- */

  "nkb-ai-pipeline": () => (
    <Ladder
      width={760}
      boxW={250}
      heading={["Step", "What happens"]}
      label="AiServiceImpl.chat runs one pipeline for the facade, @AiChat methods and POST /api/v1/ai/chat: the ai-chat response cache is checked first, then request validation, the per-JVM rate limiter, the guardrail chain, the blocking ChatModel call, response PII redaction, and finally token and cost metrics."
      caption="A cache hit returns before validation, rate limiting and guardrails run."
      rungs={[
        {
          name: "AiServiceImpl.chat()",
          detail: "facade | @AiChat | REST",
          adds: ["All three entry points end here (facade only after connect())"],
          tone: "primary",
        },
        {
          name: "@Cacheable \"ai-chat\"",
          detail: "key: message + model",
          adds: ["Hit returns at once; skipped when sessionId is set"],
        },
        {
          name: "validateRequest",
          adds: ["Blank, >10,000 chars, or model not allowed → ValidationException"],
        },
        {
          name: "AiRateLimiter",
          detail: "userId | tenantId | anonymous",
          adds: ["Minute / hour / day counters, per JVM → RATE_LIMIT_EXCEEDED"],
        },
        {
          name: "GuardrailChain",
          detail: "content-safety, pii, sensitive",
          adds: ["Plus any Guardrail beans you add, in @Order"],
        },
        {
          name: "ChatModel.call(prompt)",
          adds: ["Spring AI provider; failures → ServiceException AI_CHAT_ERROR"],
        },
        {
          name: "sanitizeContent",
          adds: ["Emails, SSNs, cards, phones in the answer → [EMAIL_REDACTED] …"],
        },
        {
          name: "AiMetricsCollector",
          adds: ["ai.chat.requests, ai.chat.response.time, estimated cost"],
          tone: "accent",
        },
      ]}
    />
  ),

  "nkb-ai-wiring": () => (
    <Split
      width={760}
      label="What adhar-kit-ai registers on its own versus what needs a component scan. AiAutoConfiguration registers AiFacade, the four annotation aspects, the prompt template registry, the tool-calling service and the guardrail chain. AiServiceImpl, AiConfiguration, the rate limiter, the security validator, the metrics collector and the REST controller are plain stereotype classes that exist only when your component scan reaches them or you import them."
      caption="Without the right-hand beans, AiFacade stays on its no-op provider and @AiChat methods run their own bodies."
      left={{
        heading: "AiAutoConfiguration",
        tone: "primary",
        items: [
          "AiFacade + AiFacadeInitializer",
          "@AiChat, @AiEmbedding, @AiCache aspects",
          "@AiMetrics aspect (needs MeterRegistry)",
          "PromptTemplateRegistry (ai/prompts/*.txt)",
          "ToolCallingService (needs a ChatModel)",
          "Guardrails + GuardrailChain",
        ],
      }}
      right={{
        heading: "Only when scanned or imported",
        tone: "accent",
        items: [
          "AiServiceImpl (Chat/EmbeddingModel, VectorStore)",
          "AiConfiguration: ai-chat cache, aiTaskExecutor",
          "AiRateLimiter, AiSecurityValidator",
          "AiMetricsCollector",
          "AiController: /api/v1/ai/*",
        ],
      }}
    />
  ),

  /* ---------------- modules/analytics ---------------- */

  "nkb-analytics-pipeline": () => (
    <Flow
      label="An analytics call such as track or identify passes the consent gateway, which drops opted-out ids, then the PII scrubber, then the bounded batching queue, and is finally posted by OkHttpPostHogClient to PostHog's /batch/ endpoint. The client logs HTTP and network errors instead of throwing them."
      caption="Every step returns quietly on failure; nothing reaches your request path as an exception."
      nodes={[
        { title: "track()", lines: ["identify, alias,", "group, pageview"], tone: "primary" },
        { title: "ConsentGateway", lines: ["opted-out id", "→ dropped"] },
        { title: "PiiScrubber", lines: ["redacted keys,", "exact-match patterns"] },
        { title: "BatchingEventSender", lines: ["bounded queue", "DROP_OLDEST | BLOCK"] },
        { title: "PostHog", lines: ["POST /batch/", "errors logged"], tone: "accent" },
      ]}
      edges={[{}, {}, { label: "enqueue" }, { label: "flush" }]}
    />
  ),

  "nkb-analytics-flags": () => (
    <Flow
      label="isFeatureEnabled(userId, flagKey) first checks the in-memory flag cache. On a miss it calls PostHog's /decide endpoint synchronously on the calling thread and caches every returned flag for that user for the configured TTL. A missing flag, a failed call or any error returns false."
      caption="A failed /decide is cached as 'off' for the TTL, so flags fail closed."
      nodes={[
        { title: "isFeatureEnabled", lines: ["(userId, flagKey)"], tone: "primary" },
        { title: "FeatureFlagCache", lines: ["per user + flag", "TTL 60 s default"] },
        { title: "POST /decide/?v=3", lines: ["on the caller", "all flags for user"] },
        { title: "boolean", lines: ["missing or error", "→ false"], tone: "accent" },
      ]}
      edges={[{}, { label: "miss" }, { label: "cache all" }]}
    />
  ),


  /* modules/cache: the two caching paths */
  "nkb-cache-paths": () => (
    <Split
      label="Two caching paths in adhar-kit-cache. Left: the Adhar annotations run as aspects over the Caffeine CacheManager; @MultiLevelCache adds a SecondLevelCache L2 chosen as your bean, then Dapr, then Redis, then in-memory; CacheMetricsBinder publishes adhar.cache meters. Right: Spring's own @Cacheable goes through the Spring CacheManager the module registers: DaprCacheManager when adhar.cache.provider is dapr, RedisCacheManager when a Redis connection exists, KafkaCacheManager when adhar.cache.kafka.enabled is true; your own CacheManager bean always wins."
      caption="The two paths share nothing except the Redis or Dapr store an L2 may point at."
      left={{
        heading: "Adhar annotations",
        tone: "primary",
        items: [
          "@Cacheable, @CacheLock, @MultiLevelCache, ...",
          "Aspects over CacheManager (Caffeine L1)",
          "@MultiLevelCache L2: SecondLevelCache bean",
          "your bean > Dapr > Redis > in-memory",
          "adhar.cache.* meters via CacheMetricsBinder",
        ],
        note: "Needs aspectjweaver; adhar.cache.aspects.enabled",
      }}
      right={{
        heading: "Spring @Cacheable",
        tone: "accent",
        items: [
          "org.springframework.cache.annotation",
          "Spring CacheManager registered by the module",
          "provider=dapr: DaprCacheManager",
          "Redis connection: RedisCacheManager",
          "kafka.enabled=true: KafkaCacheManager",
        ],
        note: "Your own CacheManager bean always wins",
      }}
    />
  ),

  /* modules/cache: @MultiLevelCache read path */
  "nkb-cache-multilevel": () => (
    <Flow
      label="@MultiLevelCache read path: the SpEL key is looked up in the Caffeine L1 cache; on a miss the SecondLevelCache L2 is checked; on a second miss the annotated method runs. An L2 hit is copied into L1; a loaded value is written to L1, and to L2 when writeThrough is true."
      caption="An L2 hit is promoted into L1. A loaded value goes to L1, and to L2 when writeThrough is true."
      nodes={[
        { title: "@MultiLevelCache", lines: ["key = SpEL"], tone: "primary" },
        { title: "L1 Caffeine", lines: ["CacheManager", "l1Ttl (minutes)"] },
        { title: "L2", lines: ["SecondLevelCache", "l2Ttl (minutes)"] },
        { title: "your method", lines: ["runs on a miss"], tone: "accent" },
      ]}
      edges={[{ label: "get" }, { label: "miss" }, { label: "miss" }]}
    />
  ),

  /* modules/config: source priority stack */
  "nkb-config-sources": () => (
    <Stack
      label="ConfigManager sources by default priority, highest first: EnvironmentConfigSource at 200, DaprSecretConfigSource at 160, DaprConfigSource at 150, sources declared under adhar.config.sources with a default priority of 100, and ConfigSource beans at their own priority. They are merged into one map, and PropertyEncryptor decrypts ENC values on each read."
      caption="Sources are applied lowest priority first, so the highest-priority source that defines a key wins."
      layers={[
        { id: "200", name: "EnvironmentConfigSource", items: "System.getenv(): DATABASE_URL -> database.url", tone: "primary" },
        { id: "160", name: "DaprSecretConfigSource", items: "adhar.config.dapr.secret-store (needs adhar.dapr.enabled=true)" },
        { id: "150", name: "DaprConfigSource", items: "adhar.config.dapr.config-store, keys, subscribe" },
        { id: "100", name: "Declared sources", items: "adhar.config.sources.<name>: file, vault, consul, configmap" },
        { id: "any", name: "ConfigSource beans", items: "their own getPriority(); interface default 100" },
        { name: "ConfigManager merged map, then PropertyEncryptor", items: "key-level merge; ENC(...) decrypted on every read", tone: "accent" },
      ]}
    />
  ),


  "nkb-commons-request": () => (
    <Flow
      label="The adhar-kit-commons request path on Spring MVC. CorrelationIdFilter reads or generates X-Correlation-ID and X-Request-ID and puts them in CorrelationContext and the MDC. TenantContextFilter reads X-Tenant-ID into TenantContext and the MDC. ApiVersionHeaderFilter sets API-Version on /api/v<major> paths and rejects a contradicting request header. The controller and any @Idempotent bean run. Exceptions go to SpringGlobalExceptionHandler, which builds an ErrorResponse, and ProblemDetailsResponseAdvice rewrites it as application/problem+json on /api/v<major> paths."
      caption="Both context filters clear their thread-locals and MDC keys in a finally block."
      nodes={[
        { title: "Correlation filter", lines: ["X-Correlation-ID", "X-Request-ID", "-> context + MDC"], tone: "primary" },
        { title: "Tenant filter", lines: ["X-Tenant-ID", "-> TenantContext", "+ MDC tenantId"] },
        { title: "Version filter", lines: ["/api/v<major> only", "sets API-Version"] },
        { title: "Your code", lines: ["controller", "@Idempotent beans"] },
        { title: "Exception handler", lines: ["exception ->", "ErrorResponse"] },
        { title: "Problem details", lines: ["problem+json on", "/api/v<major>"], tone: "accent" },
      ]}
      edges={[{}, {}, {}, { label: "throws", dashed: true }, {}]}
    />
  ),

  "nkb-core-layers": () => (
    <Split
      label="What adhar-kit-core gives you with and without Spring Boot. With Spring Boot, CoreAutoConfiguration publishes the adharCoreAsyncExecutor, an ObjectMapper, a CoreFacade bean and the @Retry, @Memoize and @Async aspects. In any JVM, the static utilities and value types work with no container: CoreFacade.getInstance, Result, Either, Try, Specification, RetryUtil, AsyncUtil, Memoizer, Lazy, SnowflakeIdGenerator and ContextPropagatingExecutor."
      caption="The Spring CoreFacade bean and CoreFacade.getInstance() are two different objects."
      left={{
        heading: "Spring Boot — CoreAutoConfiguration",
        tone: "primary",
        items: [
          "adharCoreAsyncExecutor (bounded pool)",
          "ObjectMapper with JavaTimeModule",
          "CoreFacade bean",
          "@Retry, @Memoize, @Async aspects",
        ],
        note: "adhar.core.enabled / adhar.core.aspects.enabled",
      }}
      right={{
        heading: "Any JVM — no container",
        items: [
          "CoreFacade.getInstance()",
          "Result, Either, Try, Specification",
          "RetryUtil, AsyncUtil, Memoizer, Lazy",
          "SnowflakeIdGenerator",
          "ContextPropagatingExecutor",
        ],
        note: "Plain static utilities and value types",
      }}
    />
  ),

  "nkb-core-context-executor": () => (
    <Flow
      label="How ContextPropagatingExecutor carries context across a thread hop. On submit, the caller thread captures every registered ContextSnapshot. The task waits in the delegate pool's queue. On the worker thread the snapshots are restored, the task runs, and every snapshot is reset in a finally block. The default registry holds only MdcContextSnapshot."
      caption="By default only the SLF4J MDC travels; plain thread-locals need their own ContextSnapshot."
      nodes={[
        { title: "Caller thread", lines: ["submit(task)", "captureAll()"], tone: "primary" },
        { title: "Delegate pool", lines: ["queue / worker"] },
        { title: "Worker thread", lines: ["restoreAll()"] },
        { title: "Task runs", lines: ["MDC present"] },
        { title: "finally", lines: ["resetAll()", "MDC.clear()"], tone: "accent" },
      ]}
    />
  ),


  /* ---------------- modules/dapr ---------------- */

  "nkb-dapr-flow": () => (
    <Flow
      label="Application code and the Dapr annotations call DaprFacade, which records an adhar.dapr observation, applies a circuit breaker per target app id and raises DaprError on failure. The facade hands the call to a backend: in sidecar mode the SDK client and HTTP client reach the local daprd sidecar on port 3500 HTTP or 50001 gRPC, which resolves named components such as statestore, pubsub and secretstore; in memory mode the backend keeps everything inside the JVM."
      caption="In memory mode the call stops at the backend: nothing leaves the JVM."
      nodes={[
        { title: "your code", lines: ["DaprFacade calls", "@DaprState, @DaprPublish", "@DaprSubscribe handlers"], tone: "primary" },
        { title: "DaprFacade", lines: ["observation adhar.dapr", "breaker per app id", "DaprError on failure"] },
        { title: "backend", lines: ["sidecar: SDK + HTTP", "memory: in-process"] },
        { title: "daprd sidecar", lines: [":3500 HTTP", ":50001 gRPC"] },
        { title: "components", lines: ["statestore, pubsub", "secretstore, configstore", "lockstore"], tone: "accent" },
      ]}
      edges={[{ label: "call" }, {}, { label: "sidecar mode", tone: "primary" }, { label: "by name" }]}
    />
  ),

  "nkb-dapr-modes": () => (
    <Split
      label="adhar.dapr.mode auto picks sidecar mode when DAPR_HTTP_PORT, DAPR_HTTP_ENDPOINT or adhar.dapr.dapr-http-port is set, and memory mode otherwise. Sidecar mode builds one SDK client, waits for the sidecar at startup and supports every building block. Memory mode builds no client, keeps state, cache, pub/sub, locks, configuration and secrets in the JVM, and fails invocation, bindings, jobs, actors, crypto and workflows with DaprError."
      caption="mode: auto picks the left column when the injector has set DAPR_HTTP_PORT."
      left={{
        heading: "sidecar mode",
        tone: "primary",
        items: [
          "DAPR_HTTP_PORT or DAPR_HTTP_ENDPOINT set",
          "one SDK client bean (DaprClientImpl)",
          "waits for /v1.0/healthz/outbound",
          "every building block",
        ],
      }}
      right={{
        heading: "memory mode",
        items: [
          "no sidecar configured",
          "no SDK client; one startup warning",
          "state, cache, pub/sub, lock, config, secrets",
          "invoke, bindings, jobs, actors: DaprError",
        ],
        note: "per process: not shared between replicas",
      }}
    />
  ),

  /* ---------------- modules/health ---------------- */

  "nkb-health-groups": () => (
    <Flow
      label="Indicators — your AdharHealthIndicator beans, the readinessGate, the non-critical memory check and the optional certificate and circuit-breaker checks — are registered with HealthRegistry. The registry runs a group's indicators in parallel with a 5 second wait, caches results for 10 seconds and aggregates them worst-of, or by weighted score, into the default, readiness, liveness and startup groups. Nothing reaches Actuator or Kubernetes probes until you bridge a group into an Actuator HealthIndicator."
      caption="The module has no /health endpoint: bridge a group into Actuator for probes to see it."
      nodes={[
        { title: "indicators", lines: ["your beans (default)", "readinessGate", "memory (non-critical)"], tone: "primary" },
        { title: "HealthRegistry", lines: ["parallel, 5 s wait", "TTL cache 10 s", "worst-of or weighted"] },
        { title: "groups", lines: ["default, readiness", "liveness, startup"] },
        { title: "your bridge", lines: ["Actuator HealthIndicator", "probe groups"], tone: "accent" },
      ]}
      edges={[{ label: "register" }, { label: "checkGroup" }, { label: "you wire", dashed: true }]}
    />
  ),


  "nkb-graphql-request-path": () => (
    <Pipeline
      label="A GraphQL request passes the WebGraphQlInterceptor beans (persisted queries, allow-list, cost rate limit, security gate), then graphql-java parses and validates it, then the depth and complexity limits run before execution; @auth is checked as each protected field is fetched, and DataLoaders batch keys once per request."
      caption="Rejections before execution cost a parse, never a resolver call. Interceptor order is not fixed."
      stages={[
        { name: "Interceptors", detail: "APQ · allow-list", guarantee: "rate limit\nsecurity gate" },
        { name: "Parse + validate", detail: "graphql-java", guarantee: "schema-valid\ndocument" },
        { name: "Pre-execution", detail: "depth · complexity", guarantee: "abort before\nany fetcher", tone: "primary" },
        { name: "Data fetchers", detail: "@auth per field", guarantee: "denied field\nis null" },
        { name: "DataLoader", detail: "per request", guarantee: "one batch\nper loader" },
      ]}
    />
  ),
} as Record<string, ComponentType>;
