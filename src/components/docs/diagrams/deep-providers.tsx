import type { ComponentType } from "react";
import { Box, C, Caption, Frame, GroupBox, Ladder, Flow, Split, Stack } from "@/components/docs/diagram-kit";
/** Diagrams owned by the deep-providers pages. Every key is prefixed "dp-". */

/* ------------------------------------------------------------------ *
 * Resource topology — one parameterised layout used by every provider
 * page: who reaches the platform, which DNS zone answers, what fronts
 * the nodes, and the network the nodes live in. Only the labels change
 * per cloud, so the pages can be compared side by side.
 * ------------------------------------------------------------------ */

type Node = { title: string; lines?: string[] };

type Topology = {
  label: string;
  client: Node;
  dns: Node;
  edge: Node;
  /** Label on the arrow from the client to the edge (default "HTTPS :443"). */
  clientLink?: string;
  /** Label on the arrow from the DNS zone to the edge. */
  dnsLink: string;
  /** Label on the arrow from the edge into the network. */
  edgeLink: string;
  network: string;
  left: Node;
  right: Node;
  /** Label on the link between the two boxes inside the network. */
  innerLink: string;
  /** Which box inside the network the edge forwards to. */
  edgeTarget?: "left" | "right";
  /** Short lines printed along the bottom of the network group. */
  networkNotes?: string[];
  /** Optional boxes in a row underneath the network group. */
  below?: Node[];
  belowLabel?: string;
  caption?: string;
};

const W = 880;

const arrow = (x1: number, y1: number, x2: number, y2: number, dashed = false) => (
  <line
    x1={x1}
    y1={y1}
    x2={x2}
    y2={y2}
    stroke={C.strong}
    strokeWidth={1.5}
    strokeDasharray={dashed ? "5 4" : undefined}
    markerEnd="url(#dk-arrow)"
  />
);

const topology = (t: Topology): ComponentType =>
  function TopologyDiagram() {
    const boxH = 72;
    const topY = 12;
    const edgeY = 132;
    const netY = 252;
    const innerY = netY + 44;
    const notes = t.networkNotes ?? [];
    const netH = 44 + boxH + 26 + notes.length * 15 + 10;
    const belowTop = netY + netH + 34;
    const belowBoxH = 64;
    const below = t.below ?? [];
    const height =
      (below.length ? belowTop + belowBoxH + 12 : netY + netH + 12) + (t.caption ? 24 : 0);

    const leftX = 48;
    const leftW = 340;
    const rightX = 492;
    const rightW = 340;
    const target = t.edgeTarget ?? "right";
    const targetCx = target === "right" ? rightX + rightW / 2 : leftX + leftW / 2;

    const belowGap = 20;
    const belowW = below.length
      ? (W - 40 - belowGap * (below.length - 1)) / below.length
      : 0;

    return (
      <Frame width={W} height={height} label={t.label} minWidth={640}>
        {/* client and DNS zone */}
        <Box x={40} y={topY} w={320} h={boxH} title={t.client.title} lines={t.client.lines} tone="primary" />
        <Box x={520} y={topY} w={320} h={boxH} title={t.dns.title} lines={t.dns.lines} tone="muted" />

        {/* edge */}
        <Box x={270} y={edgeY} w={340} h={boxH} title={t.edge.title} lines={t.edge.lines} tone="accent" />
        {arrow(200, topY + boxH + 4, 330, edgeY - 6)}
        <Caption x={170} y={edgeY - 22} anchor="middle">{t.clientLink ?? "HTTPS :443"}</Caption>
        {arrow(680, topY + boxH + 4, 550, edgeY - 6, true)}
        <Caption x={720} y={edgeY - 22} anchor="middle">{t.dnsLink}</Caption>

        {/* network */}
        <GroupBox x={20} y={netY} w={W - 40} h={netH} label={t.network} />
        {arrow(440, edgeY + boxH + 4, targetCx, innerY - 8)}
        <Caption x={target === "right" ? 556 : 300} y={edgeY + boxH + 30} anchor="middle">
          {t.edgeLink}
        </Caption>

        <Box x={leftX} y={innerY} w={leftW} h={boxH} title={t.left.title} lines={t.left.lines} />
        {/* the right box is drawn as a small stack: it stands for several machines */}
        <rect x={rightX + 10} y={innerY - 10} width={rightW} height={boxH} rx={10}
          fill="none" stroke={C.line} strokeWidth={1} />
        <rect x={rightX + 5} y={innerY - 5} width={rightW} height={boxH} rx={10}
          fill="hsl(var(--card))" stroke={C.line} strokeWidth={1} />
        <Box x={rightX} y={innerY} w={rightW} h={boxH} title={t.right.title} lines={t.right.lines} />
        <line x1={leftX + leftW + 6} y1={innerY + boxH / 2} x2={rightX - 6} y2={innerY + boxH / 2}
          stroke={C.strong} strokeWidth={1.5} markerStart="url(#dk-arrow)" markerEnd="url(#dk-arrow)" />
        <Caption x={(leftX + leftW + rightX) / 2} y={innerY + boxH / 2 - 8} anchor="middle" size={10}>
          {t.innerLink}
        </Caption>

        {notes.map((n, i) => (
          <Caption key={i} x={40} y={innerY + boxH + 30 + i * 15} size={10.5}>
            {n}
          </Caption>
        ))}

        {/* things that live outside the node network */}
        {below.length > 0 && t.belowLabel && (
          <Caption x={20} y={belowTop - 10} size={10.5} weight={600}>
            {t.belowLabel}
          </Caption>
        )}
        {below.map((b, i) => (
          <Box key={i} x={20 + i * (belowW + belowGap)} y={belowTop} w={belowW} h={belowBoxH}
            title={b.title} lines={b.lines} tone="muted" titleSize={12} />
        ))}

        {t.caption && <Caption x={20} y={height - 6}>{t.caption}</Caption>}
      </Frame>
    );
  };

/* ------------------------------------------------------------------ *
 * Per-provider topologies
 * ------------------------------------------------------------------ */

const KindTopology = topology({
  label:
    "Local Kind topology: the browser resolves *.adhar.localtest.me to 127.0.0.1 through public DNS, host ports 8443 and 8080 are mapped into the single Kind node container, and nine pull-through registry caches sit beside it on the kind network.",
  client: { title: "your browser", lines: ["https://console.adhar.localtest.me:8443"] },
  dns: { title: "public DNS", lines: ["*.adhar.localtest.me → 127.0.0.1", "nothing to configure"] },
  dnsLink: "loopback answer",
  clientLink: "HTTPS :8443",
  edge: { title: "host ports 8443 / 8080", lines: ["mapped into the node container", "→ Gateway node ports 30443 / 30080"] },
  edgeLink: "port mapping",
  edgeTarget: "left",
  network: "your machine — docker / podman / nerdctl / finch · engine network \"kind\"",
  left: { title: "Kind node (cluster adhar)", lines: ["control plane + workloads", "Cilium (no kindnet, no kube-proxy)"] },
  right: { title: "registry caches ×9", lines: ["adhar-registry-cache-<host>", "registry:3.0.0, volume adhar-registry-cache"] },
  innerLink: "certs.d mirrors",
  networkNotes: [
    "TLS: a certificate signed by a local CA that adhar up trusts for your user — localtest.me is not yours to delegate, so no ACME challenge is possible.",
  ],
  caption: "adhar down stops the caches and keeps the volume; --purge-image-cache removes both.",
});

const DigitalOceanTopology = topology({
  label:
    "DigitalOcean topology: DigitalOcean DNS answers for the delegated platform zone with the load balancer's IP, the cloud-controller-manager's load balancer forwards 80 and 443 to the Gateway node ports, and the control-plane and worker droplets share one VPC behind a cluster firewall.",
  client: { title: "you / your users", lines: ["https://console.<defaultHost>"] },
  dns: { title: "DigitalOcean DNS zone", lines: ["<defaultHost> (you create it)", "A records written by external-dns"] },
  dnsLink: "A → LB IP",
  edge: { title: "DigitalOcean load balancer", lines: ["created by the in-cluster CCM", "for the Gateway Service, 80 / 443"] },
  edgeLink: "node ports",
  network: "VPC vpc_cidr 10.3.0.0/16 · cluster firewall",
  left: { title: "<cluster>-cp-0", lines: ["droplet, kubeadm control plane", "etcd · API server :6443"] },
  right: { title: "<cluster>-workers-N", lines: ["droplets, g-8vcpu-32gb", "autoscaled minWorkers…maxWorkers"] },
  innerLink: "kubeadm join",
  networkNotes: [
    "Firewall in: 22, 6443, 80, 443, 30000-32767 tcp/udp from anywhere; all tcp/udp inside the cluster.",
    "Storage: adhar-local (node disk) is the default; adhar-block = DO volumes, max 7 per droplet.",
  ],
  below: [
    { title: "per-cluster SSH key", lines: ["ed25519, ~/.adhar/clusters/<cluster>/"] },
    { title: "block volumes", lines: ["only for adhar-block claims", "tagged adhar-cluster-id:<id>"] },
    { title: "Let's Encrypt", lines: ["DNS-01 via the DO solver", "*.<defaultHost> wildcard"] },
  ],
  belowLabel: "Also in the account",
});

const GcpTopology = topology({
  label:
    "Google Cloud topology: Cloud DNS answers for the delegated zone, a forwarding rule and target pool created by cloud-provider-gcp forward to the Gateway node ports, and the GCE control plane and workers, each with an ephemeral external IP, share one VPC subnet guarded by tag-scoped firewall rules.",
  client: { title: "you / your users", lines: ["https://console.<defaultHost>"] },
  dns: { title: "Cloud DNS managed zone", lines: ["<defaultHost> (you create it)", "records by external-dns (key file)"] },
  dnsLink: "A → forwarding rule",
  edge: { title: "forwarding rule + target pool", lines: ["created by cloud-provider-gcp", "health-checked from Google ranges"] },
  edgeLink: "node ports",
  network: "VPC adhar-vpc · subnet adhar-subnet 10.20.0.0/16 · per-cluster network tag",
  left: { title: "control plane (GCE)", lines: ["Ubuntu 24.04 LTS image family", "ephemeral external IP"] },
  right: { title: "workers (GCE)", lines: ["e2-highmem-8 · disk_type auto", "SA with cloud-platform scope"] },
  innerLink: "kubeadm join",
  networkNotes: [
    "Firewall: 22 and 6443 (admin_source_ranges, else open), internal from subnet_cidr, HTTP/HTTPS + node ports,",
    "and Google's load-balancer health-check ranges. No Cloud NAT.",
  ],
  below: [
    { title: "persistent disks", lines: ["only for adhar-block", "pvc-* names"] },
    { title: "k8s-* firewall rules", lines: ["created by the CCM", "swept on teardown"] },
    { title: "Let's Encrypt", lines: ["DNS-01 via Cloud DNS", "needs projectId + key"] },
  ],
  belowLabel: "Also in the project",
});

const CivoTopology = topology({
  label:
    "Civo topology in the shipped compute mode: Civo DNS answers for the delegated zone with the nodes' public IPs, Envoy on every node serves ports 80 and 443 on the host network as the Cilium Gateway, and the kubeadm control plane and worker instances share one Civo network behind a cluster firewall.",
  client: { title: "you / your users", lines: ["https://console.<defaultHost>"] },
  dns: { title: "Civo DNS zone", lines: ["<defaultHost> (you create it)", "records by external-dns"] },
  dnsLink: "A → node IPs",
  edge: { title: "every node :80 / :443", lines: ["host-network Gateway (Envoy)", "no Civo load balancer"] },
  edgeLink: "Gateway",
  network: "Civo network adhar-network · cluster firewall",
  left: { title: "control plane", lines: ["g3.2xlarge instance", "kubeadm · API server :6443"] },
  right: { title: "workers", lines: ["g3.2xlarge instances", "autoscaled minWorkers…maxWorkers"] },
  innerLink: "kubeadm join",
  networkNotes: [
    "Firewall in: 22, 6443, 80 and 443 from anywhere; the NodePort range is closed. Storage: adhar-local (node disk) only.",
  ],
  below: [
    { title: "per-cluster SSH key", lines: ["ed25519, ~/.adhar/clusters/<cluster>/"] },
    { title: "DNS-01 webhook", lines: ["okteto civo-webhook 0.5.4", "when dnsProvider: civo"] },
    { title: "quota preflight", lines: ["cores, RAM and disk,", "counted at maxWorkers"] },
  ],
  belowLabel: "Also in the account",
});

/* ------------------------------------------------------------------ *
 * Cluster modes — what Adhar creates, and what it may delete, in each
 * of the three `clusterMode` values.
 * ------------------------------------------------------------------ */

const ClusterModes = () => (
  <Ladder
    width={880}
    boxW={240}
    heading={["clusterMode", "who builds the cluster · what adhar down removes"]}
    label="The three cluster modes: compute, where Adhar builds the cluster with kubeadm on raw instances and adhar down deletes it; managed, where the cloud's hosted Kubernetes is created through its API and adhar down deletes it; and provided, where the cluster already exists and adhar down deletes nothing."
    caption="The same three words on every provider. eks / aks / gke / doks / k3s and useManagedK8s are rejected, not mapped. Civo refuses managed for the platform cluster."
    rungs={[
      {
        name: "compute",
        detail: "default",
        tone: "primary",
        adds: [
          "Adhar creates network, firewall, instances; kubeadm init/join over SSH",
          "adhar down deletes all of it · the node autoscaler can add machines",
        ],
      },
      {
        name: "managed",
        detail: "EKS / AKS / GKE / DOKS",
        adds: [
          "Adhar creates the network, then the cloud's control plane + node pools",
          "adhar down deletes all of it · no kubeadm, no node SSH",
        ],
      },
      {
        name: "provided",
        detail: "existing cluster",
        tone: "accent",
        adds: [
          "Adhar creates nothing; installs the platform through your kubeconfig",
          "adhar down deletes NOTHING · autoscaler refuses to act",
        ],
      },
    ]}
  />
);

/** New diagrams from the docs rewrite. Every key is prefixed "npa-". */

/* Overview: the provider is the only cloud-aware part of the path from config to platform. */
const ProviderBoundary = () => (
  <Flow
    label="Where the provider sits: config.yaml names a provider; the provider authenticates, runs preflight and creates or adopts a cluster; the platform bootstrap then installs Cilium, the Gateway, ArgoCD, Gitea and Crossplane; and ArgoCD syncs the package catalogue. Only the provider step differs between clouds."
    caption="Only the provider step knows which cloud you are on. Everything to its right is identical everywhere."
    nodes={[
      { title: "config.yaml", lines: ["provider: <key>", "clusterMode"] },
      { title: "Provider", lines: ["authenticate · preflight", "create or adopt a cluster"], tone: "primary" },
      { title: "Cluster", lines: ["compute · managed", "· provided"] },
      { title: "Platform bootstrap", lines: ["Cilium · Gateway · ArgoCD", "Gitea · Crossplane"], tone: "accent" },
      { title: "GitOps sync", lines: ["the package catalogue"], tone: "accent" },
    ]}
    edges={[{ label: "selects" }, { label: "builds" }, { label: "kubeconfig" }, { label: "seeds" }]}
  />
);

/* Kind: how an image pull travels through the pull-through cache. */
const KindImageCache = () => (
  <Flow
    label="An image pull on the Kind node: containerd consults its certs.d mirror for the image's registry, which points at the matching adhar-registry-cache container on the kind network. The cache serves the image from the shared adhar-registry-cache volume, or fetches it from the upstream registry and keeps it. If the cache is down, containerd pulls from the upstream registry directly."
    caption="A cache that is down is skipped: containerd falls back to the upstream registry."
    nodes={[
      { title: "Kind node", lines: ["containerd", "certs.d mirrors"], tone: "primary" },
      { title: "adhar-registry-cache-<host>", lines: ["registry:3.0.0, one per registry", "volume adhar-registry-cache"] },
      { title: "upstream registry", lines: ["docker.io, quay.io,", "ghcr.io, …"], tone: "muted" },
    ]}
    edges={[{ label: "pull" }, { label: "on a miss", dashed: true }]}
  />
);

/* DigitalOcean: what one `adhar up` does, in order. */
const DigitalOceanSequence = () => (
  <Ladder
    width={880}
    boxW={250}
    heading={["stage", "what happens"]}
    label="The DigitalOcean provisioning sequence in compute mode: preflight; VPC, firewall and SSH key; droplets created and prepared in parallel; kubeadm init and join with kube-proxy skipped; the DigitalOcean cloud-controller-manager and CSI driver installed over SSH; the platform bootstrap; and the GitOps sync of the package catalogue."
    caption="The CLI runs the first five stages. The in-cluster AdharPlatform controller drives the last two."
    rungs={[
      {
        name: "preflight",
        detail: "token, API access",
        tone: "primary",
        adds: ["lists Kubernetes clusters and VPCs to prove the token works", "✖ any fail → stop; nothing was created"],
      },
      { name: "VPC", detail: "firewall · SSH key", adds: ["a matching VPC is reused; a per-cluster ed25519 key is generated"] },
      {
        name: "droplets",
        detail: "prepared in parallel",
        adds: ["containerd, pinned kubeadm stream, swap off,", "Cilium images pre-pulled"],
      },
      {
        name: "kubeadm init / join",
        detail: "kube-proxy skipped",
        adds: ["Cilium replaces kube-proxy; nodes stay NotReady until it arrives"],
      },
      {
        name: "DO CCM + CSI",
        detail: "installed over SSH",
        adds: ["the cluster is serving; kubeconfig fetched over SSH"],
      },
      {
        name: "platform bootstrap",
        adds: ["Gateway API CRDs → Cilium → Gateway → ArgoCD → Gitea → Crossplane →", "seed platform/stack into Gitea"],
      },
      {
        name: "GitOps sync",
        detail: "ArgoCD",
        tone: "accent",
        adds: ["packages converge to Synced + Healthy; the autoscaler adds workers"],
      },
    ]}
  />
);

/* Civo: the shipped compute-mode sequence. */
const CivoSequence = () => (
  <Ladder
    width={880}
    boxW={250}
    heading={["stage", "what happens"]}
    label="The Civo provisioning sequence in the shipped compute mode: preflight confirms the token, the region, the machine sizes and the quota, and refuses managed mode; the network, firewall and SSH key are created; instances are created and prepared; kubeadm init and join run with kube-proxy skipped; no Civo cloud-controller-manager or CSI driver is installed, so storage is node-local; the platform bootstrap installs Cilium with a host-network Gateway, then ArgoCD, Gitea and Crossplane; and ArgoCD syncs the package catalogue."
    caption="No Civo load balancer is involved: the Gateway listens on :80/:443 on every node."
    rungs={[
      {
        name: "preflight",
        detail: "token, region, sizes, quota",
        tone: "primary",
        adds: ["cores, RAM and disk counted at maxWorkers; clusterMode: managed is refused", "✖ any fail → stop; nothing was created"],
      },
      { name: "network", detail: "firewall · SSH key", adds: ["the firewall opens 22, 6443, 80 and 443; a per-cluster ed25519 key is generated"] },
      {
        name: "instances",
        detail: "control plane + workers",
        adds: ["containerd, pinned kubeadm stream, swap off,", "Cilium images pre-pulled"],
      },
      {
        name: "kubeadm init / join",
        detail: "kube-proxy skipped",
        adds: ["no Civo CCM or CSI is installed; adhar-local is the only StorageClass"],
      },
      {
        name: "platform bootstrap",
        adds: ["Gateway API CRDs → Cilium (host-network Gateway) → ArgoCD →", "Gitea → Crossplane → seed the stack into Gitea"],
      },
      { name: "GitOps sync", detail: "ArgoCD", tone: "accent", adds: ["packages converge to Synced + Healthy"] },
    ]}
  />
);

/* Custom: how traffic reaches the platform when no cloud can supply a load balancer. */
const CustomTopology = () => (
  <Flow
    label="Custom provider topology: clients resolve the platform hostnames through a DNS zone, either one a dnsProvider manages or your own. The records point at every host's IP, or at an optional load balancer you run in front of the hosts. Each host runs Envoy on the host network, bound to ports 80 and 443, as the Cilium Gateway. The cluster is the control-plane hosts from masterIPs (one, or three, five or seven behind your controlPlaneEndpoint) and the worker hosts from workerIPs, built with kubeadm over SSH."
    caption="No cloud load balancer exists here, so the Gateway binds :80/:443 on every host."
    nodes={[
      { title: "you / your users", lines: ["https://console.<defaultHost>"] },
      { title: "DNS", lines: ["dnsProvider zone,", "or records you manage"] },
      { title: "your load balancer", lines: ["optional", "80 / 443 → every host"], tone: "muted" },
      { title: "every host :80 / :443", lines: ["Envoy on the host network", "(Cilium Gateway)"], tone: "primary" },
      { title: "cluster", lines: ["masterIPs + workerIPs", "kubeadm over SSH"], tone: "accent" },
    ]}
    edges={[{ label: "resolve" }, { label: "A records" }, { label: "forward", dashed: true }, { label: "routes" }]}
    gap={40}
  />
);

/* Custom: what one `adhar up` does on hosts you own. */
const CustomSequence = () => (
  <Ladder
    width={880}
    boxW={250}
    heading={["stage", "what happens"]}
    label="The custom provider sequence: SSH and root checks on every host; node preparation on each host in turn; kubeadm init on the first control-plane host with kube-proxy skipped; kubeadm join on each worker; the local-path provisioner installed as the default StorageClass; the platform bootstrap with a host-network Gateway; and the GitOps sync."
    caption="Every stage is safe to repeat: prepared hosts, an initialised control plane and joined workers are skipped."
    rungs={[
      {
        name: "SSH + root checks",
        detail: "every host, port 22",
        tone: "primary",
        adds: ["passphrase-less key; id -u must print 0 (root or passwordless sudo)"],
      },
      {
        name: "node prep",
        detail: "one host at a time",
        adds: ["containerd, pinned kubeadm stream, swap off, sysctls, resolver"],
      },
      {
        name: "kubeadm init",
        detail: "masterIPs[0]",
        adds: ["kube-proxy skipped; no CNI yet, so nodes stay NotReady"],
      },
      { name: "kubeadm join", detail: "workerIPs", adds: ["hosts already in the node list are skipped"] },
      {
        name: "storage",
        detail: "local-path provisioner",
        adds: ["StorageClass local-path, marked default; node-local, not replicated"],
      },
      {
        name: "platform bootstrap",
        adds: ["Cilium → host-network Gateway (:80/:443 on every host) →", "ArgoCD → Gitea → Crossplane → seed platform/stack"],
      },
      { name: "GitOps sync", detail: "ArgoCD", tone: "accent", adds: ["packages converge to Synced + Healthy"] },
    ]}
  />
);

/** New diagrams from the docs rewrite. Every key is prefixed "npb-". */

/* ------------------------------------------------------------------ *
 * AWS
 * ------------------------------------------------------------------ */

/* AWS: the request path from a browser to the EC2 nodes. */
const AwsTopology = () => (
  <Flow
    label="AWS topology in compute mode: a browser resolves console.<defaultHost> in the Route 53 public hosted zone, whose records external-dns writes. The record points at an ELB or NLB created by the in-cluster aws-cloud-controller-manager, which forwards to the Gateway node ports on the EC2 workers. The control plane and workers sit in the public subnet 10.0.1.0/24 of one VPC, 10.0.0.0/16, behind one security group, with an internet gateway and no NAT gateway."
    caption="One VPC (10.0.0.0/16), one public subnet, one security group. Nodes take a public IP on launch: no NAT gateway, no Elastic IP."
    nodes={[
      { title: "browser", lines: ["https://console.", "<defaultHost>"] },
      { title: "Route 53 zone", lines: ["you create and delegate it", "records by external-dns"] },
      { title: "ELB or NLB", lines: ["created by the in-cluster", "cloud-controller-manager"], tone: "accent" },
      { title: "EC2 workers", lines: ["Gateway node ports", "minWorkers…maxWorkers"], tone: "primary" },
      { title: "EC2 control plane", lines: ["kubeadm · Ubuntu 24.04", "256 GiB gp3 root"] },
    ]}
    edges={[{ label: "DNS" }, { label: "record → LB" }, { label: "80 / 443" }, { label: "kubeadm join", dashed: true }]}
  />
);

/* AWS: what one `adhar up` does, in order. */
const AwsSequence = () => (
  <Ladder
    width={880}
    boxW={250}
    heading={["stage", "what happens"]}
    label="The AWS provisioning sequence in compute mode: a preflight of EC2 permissions, vCPU quota, instance-type availability and ELB access; the VPC, subnets, internet gateway, security group and key pair; EC2 instances joined with kubeadm; the AWS cloud-controller-manager, EBS CSI driver and adhar-block StorageClass installed over SSH; the platform bootstrap; and the GitOps sync of the package catalogue."
    caption="A failed preflight stops the run before the first create call."
    rungs={[
      {
        name: "preflight",
        detail: "before any create call",
        tone: "primary",
        adds: ["EC2 permissions · vCPU quota L-1216C47A · instance type offered · ELB access", "✖ any fail → stop; nothing was created"],
      },
      { name: "network", detail: "VPC · subnets · IGW", adds: ["VPC 10.0.0.0/16, public + private subnet, 0.0.0.0/0 route,", "one security group, one key pair"] },
      { name: "EC2 instances", detail: "kubeadm init / join", adds: ["Ubuntu 24.04, containerd; nodes stay NotReady until Cilium arrives"] },
      {
        name: "cloud integration",
        detail: "installed over SSH",
        adds: ["aws-cloud-controller-manager + aws-ebs-csi-driver (kube-system/aws-secret),", "adhar-block gp3 StorageClass"],
      },
      { name: "platform bootstrap", adds: ["Gateway API CRDs → Cilium → Gateway → ArgoCD → Gitea → Crossplane"] },
      { name: "GitOps sync", detail: "ArgoCD", tone: "accent", adds: ["packages converge to Synced + Healthy; the autoscaler adds workers"] },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Azure
 * ------------------------------------------------------------------ */

/* Azure: the request path from a browser to the VMs. */
const AzureTopology = () => (
  <Flow
    label="Azure topology in compute mode: a browser resolves console.<defaultHost> in the Azure DNS zone, whose records external-dns writes. The record points at a Standard load balancer created by the in-cluster cloud-provider-azure, which forwards to the Gateway node ports on the worker VMs. The control-plane VM and the worker VMs each have a NIC, a public IP and a 256 GiB OS disk, and share one VNet, subnet and network security group inside one resource group."
    caption="Everything the cluster owns lives in one resource group: VNet 10.30.0.0/16, subnet 10.30.1.0/24, one NSG, a NIC and public IP per VM."
    nodes={[
      { title: "browser", lines: ["https://console.", "<defaultHost>"] },
      { title: "Azure DNS zone", lines: ["in config.dnsResourceGroup", "records by external-dns"] },
      { title: "Standard load balancer", lines: ["created by the in-cluster", "cloud-provider-azure"], tone: "accent" },
      { title: "worker VMs", lines: ["clusterConfig.machineType", "Gateway node ports"], tone: "primary" },
      { title: "control-plane VM", lines: ["config.vmSize", "kubeadm · 256 GiB OS disk"] },
    ]}
    edges={[{ label: "DNS" }, { label: "A → LB IP" }, { label: "80 / 443" }, { label: "kubeadm join", dashed: true }]}
  />
);

/* Azure: one service principal, used on both sides. */
const AzureCredentials = () => (
  <Split
    width={820}
    label="How Azure credentials are used. On your machine, adhar up provisions as the service principal when clientId, tenantId and a client secret are all set, and falls back to the az login session otherwise. Inside the cluster, cloud-provider-azure and the Azure Disk CSI driver read the same principal from azure.json, and external-dns and the cert-manager DNS-01 solver use it to write records in the Azure DNS zone. The az login session never reaches the cluster."
    caption="One service principal does both jobs. Give it Contributor on the cluster's resource group and access to the DNS zone."
    left={{
      heading: "your machine — adhar up",
      tone: "primary",
      items: [
        "complete service principal → provisions with it",
        "otherwise → the az login session",
        "creates VNet, NSG, NICs, public IPs, VMs",
        "needs Contributor on the resource group",
      ],
      note: "compute mode refuses to start without a principal",
    }}
    right={{
      heading: "inside the cluster",
      tone: "accent",
      items: [
        "cloud-provider-azure → the load balancer",
        "Azure Disk CSI → adhar-block disks",
        "  both read azure.json (the principal)",
        "external-dns + cert-manager DNS-01 → the zone",
      ],
      note: "the az login session never reaches the cluster",
    }}
  />
);

/* Azure: what one `adhar up` does, in order. */
const AzureSequence = () => (
  <Ladder
    width={880}
    boxW={250}
    heading={["stage", "what happens"]}
    label="The Azure provisioning sequence in compute mode: a preflight of the resource group, the service-principal credential, resource-provider registration, VM size availability and the regional vCPU quota; a VM-family quota check at the start of the create; the VNet, subnet, network security group, NICs, public IPs and VMs; kubeadm init and join; cloud-provider-azure, the Azure Disk CSI driver and the storage classes; the platform bootstrap; and the GitOps sync of the package catalogue."
    caption="Every check runs before the first resource exists."
    rungs={[
      {
        name: "preflight",
        detail: "before any create call",
        tone: "primary",
        adds: ["resource group · service principal · resource providers · VM size · regional vCPU", "✖ any fail → stop; nothing was created"],
      },
      { name: "family quota", detail: "start of the create", adds: ["the VM family's vCPU quota, still before any resource exists"] },
      { name: "network + VMs", detail: "one resource group", adds: ["VNet, subnet, NSG; a NIC, public IP and 256 GiB OS disk per VM"] },
      { name: "kubeadm init / join", adds: ["Ubuntu, containerd; nodes stay NotReady until Cilium arrives"] },
      {
        name: "cloud integration",
        adds: ["cloud-provider-azure (azure.json) + Azure Disk CSI,", "adhar-block StorageClass, adhar-local as the default"],
      },
      { name: "platform bootstrap", adds: ["Gateway API CRDs → Cilium → Gateway → ArgoCD → Gitea → Crossplane"] },
      { name: "GitOps sync", detail: "ArgoCD", tone: "accent", adds: ["packages converge to Synced + Healthy; the autoscaler adds workers"] },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * Google Cloud
 * ------------------------------------------------------------------ */

/* GCP: what one `adhar up` does, in order. */
const GcpSequence = () => (
  <Ladder
    width={880}
    boxW={250}
    heading={["stage", "what happens"]}
    label="The Google Cloud provisioning sequence in compute mode: a credentials and API-access preflight; the provider's quota check of CPUS, CPUS_ALL_REGIONS and the disk quota against the starting node count; the VPC, subnet and firewall rules; Compute Engine instances joined with kubeadm; cloud-provider-gcp, the Persistent Disk CSI driver and the adhar-block StorageClass; the platform bootstrap; and the GitOps sync of the package catalogue."
    caption="The quota check counts the starting nodes, not maxWorkers. Size quotas for the full cluster yourself."
    rungs={[
      {
        name: "preflight",
        detail: "credentials, API access",
        tone: "primary",
        adds: ["the project is set and the provider answers", "✖ fail → stop; nothing was created"],
      },
      {
        name: "quota check",
        detail: "starting nodes only",
        adds: ["CPUS · CPUS_ALL_REGIONS · SSD_TOTAL_GB or DISKS_TOTAL_GB", "a shortfall stops the run and names the metric"],
      },
      { name: "network", detail: "VPC · subnet · firewall", adds: ["rules built from subnet_cidr, including Google's health-check ranges"] },
      { name: "GCE instances", detail: "kubeadm init / join", adds: ["ephemeral external IP each; nodes stay NotReady until Cilium arrives"] },
      {
        name: "cloud integration",
        adds: ["cloud-provider-gcp + Persistent Disk CSI (gce-pd-csi-driver/cloud-sa),", "adhar-block StorageClass"],
      },
      { name: "platform bootstrap", adds: ["Gateway API CRDs → Cilium → Gateway → ArgoCD → Gitea → Crossplane"] },
      { name: "GitOps sync", detail: "ArgoCD", tone: "accent", adds: ["packages converge to Synced + Healthy; the autoscaler adds workers"] },
    ]}
  />
);

/* ------------------------------------------------------------------ *
 * CLI reference
 * ------------------------------------------------------------------ */

/* CLI: the command groups, exactly as `adhar --help` prints them. */
const CliMap = () => (
  <Stack
    width={900}
    label="The adhar command map, grouped as adhar --help groups it. Develop: ai, application, batch, bucket, cache, database, environment, function, gitops, pipeline, project, release, repo, routes, storage, workflow. Observe: events, get, health, logs, metrics, network, traces. Operate: backup, cluster, gameday, restore, scale, upgrade. Administer: auth, compliance, config, controller, cost, down, fleet, policy, secrets, security, stack, up, webhook. Utilities: completion, dev, help, push, version."
    caption="adhar <command> --help is authoritative for flags. The binary also answers to a and ad."
    layers={[
      {
        name: "Develop — build, ship, self-serve",
        items: "ai · application · batch · bucket · cache · database · environment · function · gitops · pipeline · project · release · repo · routes · storage · workflow",
        tone: "primary",
      },
      { name: "Observe — health, logs, metrics, traces", items: "events · get · health · logs · metrics · network · traces" },
      { name: "Operate — day-2 operations", items: "backup · cluster · gameday · restore · scale · upgrade", tone: "accent" },
      {
        name: "Administer — lifecycle and governance",
        items: "auth · compliance · config · controller · cost · down · fleet · policy · secrets · security · stack · up · webhook",
      },
      { name: "Utilities — tooling", items: "completion · dev · help · push · version", tone: "muted" },
    ]}
  />
);

/* CLI: how a package change travels from an edit to the cluster. */
const StackChangeFlow = () => (
  <Flow
    label="How a platform package change reaches the cluster: adhar stack enable or disable edits the ApplicationSet and environment config in the platform stack directory; adhar upgrade --diff-only shows what would change; adhar upgrade --yes converges the foundation and force-pushes the stack to the Gitea packages repository; ArgoCD then syncs the change into the cluster."
    caption="adhar stack only edits files. Nothing reaches the cluster until adhar upgrade pushes."
    nodes={[
      { title: "adhar stack enable", lines: ["edits files in", "platform/stack"], tone: "primary" },
      { title: "adhar upgrade --diff-only", lines: ["shows the stack diff", "changes nothing"] },
      { title: "adhar upgrade --yes", lines: ["converges the foundation", "pushes the stack"], tone: "primary" },
      { title: "Gitea", lines: ["adhar/packages"] },
      { title: "ArgoCD", lines: ["syncs the cluster"], tone: "accent" },
    ]}
    edges={[{ label: "review" }, { label: "apply" }, { label: "force-push" }, { label: "sync" }]}
  />
);

export const deep_providers = {
  "dp-kind-topology": KindTopology,
  "dp-digitalocean-topology": DigitalOceanTopology,
  "dp-gcp-topology": GcpTopology,
  "dp-civo-topology": CivoTopology,
  "dp-cluster-modes": ClusterModes,
  "npa-provider-boundary": ProviderBoundary,
  "npa-kind-image-cache": KindImageCache,
  "npa-digitalocean-sequence": DigitalOceanSequence,
  "npa-civo-sequence": CivoSequence,
  "npa-custom-topology": CustomTopology,
  "npa-custom-sequence": CustomSequence,
  "npb-aws-topology": AwsTopology,
  "npb-aws-sequence": AwsSequence,
  "npb-azure-topology": AzureTopology,
  "npb-azure-credentials": AzureCredentials,
  "npb-azure-sequence": AzureSequence,
  "npb-gcp-sequence": GcpSequence,
  "npb-cli-map": CliMap,
  "npb-stack-change-flow": StackChangeFlow,
} as Record<string, ComponentType>;
