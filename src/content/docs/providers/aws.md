---
title: "AWS"
section: "Cloud Providers"
order: 4
path: "/docs/providers/aws"
---

# AWS

Run Adhar on AWS, on EC2 virtual machines. Use it when your team already works in AWS. You clear the account and IAM checks, raise one quota, delegate a Route 53 zone, write one `config.yaml` and run `adhar up`. This page then shows how to check, scale, upgrade and tear the cluster down.

## At a glance

| | |
|---|---|
| **Provider key** | `aws` |
| **Status** | `status:complete` |
| **Default model** | EC2 + kubeadm (`clusterMode: compute`; Ubuntu 24.04, containerd, Cilium from the bootstrap) |
| **Other modes** | `managed` = EKS (needs the `aws` CLI) · `provided` = an existing cluster |
| **Kubernetes** | `v1.37.0` unless pinned with `--kube-version` or `clusterConfig.kubeVersion` |
| **Credentials** | `useEnvironment: true` (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`), or the default AWS credential chain (`AWS_PROFILE`, `~/.aws`, SSO, instance role) |
| **DNS / trusted TLS** | Route 53 DNS-01 wildcard; needs **static** keys |
| **Key quota** | EC2 vCPU `L-1216C47A`, sized for `maxWorkers` (44 vCPU for the shipped config) |
| **Default StorageClass** | `adhar-local` (node-local); `adhar-block` (gp3) is installed but not default |
| **Best for** | Teams that already use AWS |

## How it works

```diagram
npb-aws-topology
```

The provider creates:

- one VPC (private network), with a public subnet for the nodes and a private subnet tagged for internal load balancers (created, not used yet)
- an internet gateway with a `0.0.0.0/0` route through it
- one security group (firewall) and one key pair
- the EC2 instances

Nodes get a public IP when they start, so there is no NAT gateway and no Elastic IP to pay for. The ELB or NLB in front of the Gateway is created later, by the cloud-controller-manager (CCM) inside the cluster. That is why teardown cleans up load balancers separately.

### The three identities

An Adhar cluster on AWS uses three AWS identities, not one. Most first-run failures happen when one is missing while the other two work.

```diagram
pv-aws-ownership
```

| # | Identity | Used by | Needs |
|---|---|---|---|
| 1 | Provisioning | `adhar up` on your machine | EC2, ELB, quota and STS calls. Never Route 53 |
| 2 | Node | The cloud-controller-manager and the EBS CSI driver | Reads `kube-system/aws-secret` |
| 3 | DNS | external-dns and the cert-manager DNS-01 solver | Route 53 record changes, from the `adhar-dns-provider` Secret |

**By default, identities 2 and 3 are copies of identity 1.** Adhar takes the credential it built the cluster with and writes it into both Secrets. On the kubeadm path the workers get no instance profile, so that Secret is identity 2's only credential. Until the cloud-controller-manager runs with it, every node keeps the `node.cloudprovider.kubernetes.io/uninitialized:NoSchedule` taint and nothing starts.

> **Warning:** Use static access keys. If identity 1 is temporary (an SSO session or an instance role), Adhar copies the temporary credentials with a warning. They stop working when they expire. The cert-manager Route 53 solver cannot use a session token at all, so a trusted certificate is never issued. A long-lived key pair for a dedicated IAM user, given through the environment, is the path that works end to end.

In managed mode, identity 2 is the `adhar-<cluster>-eks-node` role that Adhar creates and the managed node group uses.

## Before you start

Work through these in order. Each one blocks everything after it.

| # | What | Who fixes it | Fails as |
|---|---|---|---|
| 1 | No Service Control Policy denying EC2 | The organization's **management** account | `explicit deny in a service control policy` |
| 2 | Provisioning permissions on identity 1 | This account's IAM admin | `no identity-based policy allows …` |
| 3 | EC2 vCPU quota `L-1216C47A` at full cluster size | A support case asking for a quota increase | `adhar up` stops in preflight, naming the shortfall |
| 4 | A delegated Route 53 zone for `defaultHost` | You and your registrar | Self-signed certificates; the platform still runs |

You also need `adhar`, `kubectl`, `dig` and the `aws` CLI on your PATH. The platform stack is built into the `adhar` binary, so `adhar up` works from any folder; there is no repository to clone. See [Installation](/docs/getting-started/installation).

### Service Control Policies

A Service Control Policy (SCP) is a rule set by your AWS organization. It can block an action even when `AdministratorAccess` allows it, and nothing inside your account can undo that. The end of the error line tells the two cases apart:

| Phrase in the error | Means | Fixed by |
|---|---|---|
| `explicit deny in a service control policy` | An organization-level block above IAM | The management account |
| `no identity-based policy allows` | A missing permission | This account's IAM admin |

While an SCP is being edited, calls can pass and then fail again. Test with repeated calls, not one:

```bash
for i in $(seq 1 30); do
  aws ec2 describe-availability-zones >/dev/null 2>&1 && printf . || printf D
  sleep 5
done; echo
```

> **Check:** 30 dots. Any `D` means the policy has not settled yet.

### Provisioning permissions

Attach this IAM policy to identity 1. It lists the API calls the provider makes. `AmazonEC2FullAccess` plus the ELB, quota and STS entries also works.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "NetworkAndCompute",
      "Effect": "Allow",
      "Action": [
        "ec2:DescribeRegions", "ec2:DescribeAvailabilityZones",
        "ec2:DescribeImages", "ec2:DescribeInstanceTypes", "ec2:DescribeInstanceTypeOfferings",
        "ec2:CreateVpc", "ec2:DeleteVpc", "ec2:DescribeVpcs", "ec2:ModifyVpcAttribute",
        "ec2:CreateSubnet", "ec2:DeleteSubnet", "ec2:DescribeSubnets", "ec2:ModifySubnetAttribute",
        "ec2:CreateInternetGateway", "ec2:DeleteInternetGateway", "ec2:DescribeInternetGateways",
        "ec2:AttachInternetGateway", "ec2:DetachInternetGateway",
        "ec2:CreateRoute", "ec2:DescribeRouteTables", "ec2:DeleteRouteTable",
        "ec2:CreateSecurityGroup", "ec2:DeleteSecurityGroup", "ec2:DescribeSecurityGroups",
        "ec2:AuthorizeSecurityGroupIngress", "ec2:RevokeSecurityGroupIngress",
        "ec2:RevokeSecurityGroupEgress",
        "ec2:ImportKeyPair", "ec2:DeleteKeyPair", "ec2:DescribeKeyPairs",
        "ec2:RunInstances", "ec2:TerminateInstances", "ec2:DescribeInstances",
        "ec2:CreateVolume", "ec2:DeleteVolume", "ec2:DescribeVolumes",
        "ec2:CreateTags",
        "ec2:DescribeAddresses", "ec2:DisassociateAddress", "ec2:ReleaseAddress",
        "ec2:DescribeNetworkInterfaces", "ec2:DeleteNetworkInterface",
        "ec2:DescribeNatGateways", "ec2:DeleteNatGateway"
      ],
      "Resource": "*"
    },
    {
      "Sid": "LoadBalancerCleanup",
      "Effect": "Allow",
      "Action": [
        "elasticloadbalancing:DescribeLoadBalancers", "elasticloadbalancing:DescribeTags",
        "elasticloadbalancing:DeleteLoadBalancer",
        "elasticloadbalancing:DescribeTargetGroups", "elasticloadbalancing:DeleteTargetGroup"
      ],
      "Resource": "*"
    },
    { "Sid": "QuotaPreflight", "Effect": "Allow", "Action": ["servicequotas:GetServiceQuota"], "Resource": "*" },
    { "Sid": "WhoAmI", "Effect": "Allow", "Action": ["sts:GetCallerIdentity"], "Resource": "*" }
  ]
}
```

The NAT and address entries are there only so that teardown can remove what an in-cluster controller created. Managed mode (`clusterMode: managed`) also needs `eks:*` on the cluster and node groups, plus `iam:CreateRole`, `TagRole`, `GetRole`, `DeleteRole`, `AttachRolePolicy`, `DetachRolePolicy`, `ListAttachedRolePolicies` and `PassRole`. An account that has never run EKS also needs `iam:CreateServiceLinkedRole` for `eks.amazonaws.com` and `eks-nodegroup.amazonaws.com`. The preflight asks IAM about these before anything is built.

> **Note:** Too few permissions can look like a missing image. The first denied call is usually `ec2:DescribeImages`, which shows up as "no AMI found", not as a permissions error.

**Check** the identity and one real permission:

```bash
aws sts get-caller-identity          # the identity you expect
aws ec2 run-instances --image-id <ami-id> --instance-type r6i.xlarge --dry-run
```

The second command must fail with `DryRunOperation` (allowed), not `UnauthorizedOperation`. Use a real AMI ID from your region; a made-up one fails on the ID before the permission check.

### vCPU quota

`L-1216C47A` is *Running On-Demand Standard (A, C, D, H, I, M, R, T, Z) instances*. It counts **vCPUs, not machines**, and a new account often starts at 5. Size it for `maxWorkers`. The shipped `examples/aws-config.yaml` runs one `r6i.xlarge` control plane (4 vCPU), up to four `r6i.2xlarge` workers (8 vCPU each) and the 8-vCPU models node: 4 + (4 × 8) + 8 = **44 vCPU**. A lower `maxWorkers` needs less. Raising the quota takes a support case.

```bash
aws service-quotas get-service-quota --service-code ec2 --quota-code L-1216C47A \
  --query 'Quota.Value' --output text --region ap-southeast-1
```

> **Check:** the value is at least 44 for the shipped config.

Elastic IP, NAT gateway and load balancer quotas are not checked first. If the identity cannot call `servicequotas:GetServiceQuota`, the vCPU check only warns and the run continues, so grant that permission.

### Route 53 zone

`globalSettings.defaultHost` is the name every URL ends in, and the wildcard certificate covers `*.<defaultHost>`. This name must be a subdomain delegated to a Route 53 **public** hosted zone. Adhar never creates the zone.

1. Create the zone and read its nameservers:

   ```bash
   aws route53 create-hosted-zone --name platform.example.com \
     --caller-reference "adhar-$(date +%s)" --query 'HostedZone.Id' --output text
   aws route53 get-hosted-zone --id <zone-id> \
     --query 'DelegationSet.NameServers' --output text
   ```

2. At your registrar, add four NS records named `platform` in the `example.com` zone, with those values. This **delegates** the subdomain to Route 53. `example.com` itself stays where it is.

3. Identity 3 needs `route53:ChangeResourceRecordSets`, `route53:ListHostedZonesByName` and `route53:GetChange` on that zone, as static keys.

**Check:**

```bash
dig +short NS platform.example.com      # the four Route 53 nameservers
dig +short NS example.com               # your registrar's, unchanged
dig +noall +comment CAA example.com     # status: NOERROR (an empty answer is correct)
```

> **Warning:** Delegate the subdomain, not the whole domain, unless you also host `example.com` in Route 53. Let's Encrypt reads CAA records up the tree, so issuing `*.platform.example.com` also asks about `example.com`. If `example.com` is delegated to nameservers holding no zone for it, the order fails with a message naming CAA, while every app still resolves.

You can skip DNS. The platform runs self-signed, and cert-manager issues a trusted certificate once the delegation is fixed.

### Access keys

Export static keys. The same keys then serve all three identities:

```bash
export AWS_ACCESS_KEY_ID="<access-key-id>" AWS_SECRET_ACCESS_KEY="<secret-access-key>"
aws sts get-caller-identity     # prints the IAM user you expect
```

Without `useEnvironment`, Adhar falls back to the default AWS credential chain: environment variables, `AWS_PROFILE` and `~/.aws`, SSO, then an instance role. That works for creating the cluster, but see the warning about temporary credentials above. Don't put keys in `config.yaml` (`accessKeyId` / `secretAccessKey` are accepted): the file gets committed.

## Write config.yaml

Start from the shipped example `examples/aws-config.yaml` and change `defaultHost`, `email` and `region`. Here it is, shortened, with a comment on each important line:

```yaml
globalSettings:
  adharContext: adhar-mgmt
  defaultHost: platform.example.com    # your delegated Route 53 zone; every URL ends in this
  defaultHttpPort: 80
  defaultHttpsPort: 443                # a real load balancer is in front, so URLs need no port
  enableHAMode: false                  # true: extra ArgoCD, redis and CNPG copies, and in compute
                                       # mode three control planes (see below)
  email: admin@example.com             # Let's Encrypt expiry notices
  dnsProvider: aws                     # Route 53 for DNS records + DNS-01; `none` = self-signed

providers:
  aws:
    type: aws                          # use the AWS provider
    region: ap-southeast-1             # the AWS region
    primary: true                      # only AWS's Crossplane packages install
    useEnvironment: true               # read AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (+ AWS_SESSION_TOKEN)
    clusterMode: compute               # EC2 + kubeadm; `managed` = EKS; `provided` = existing cluster
    vpcConfig:                         # one VPC; must not overlap the pod range 10.244.0.0/16
      cidr: 10.0.0.0/16
      subnetCidrs:
        - 10.0.1.0/24                  # public subnet: every node
        - 10.0.2.0/24                  # private subnet: tagged for internal load balancers
    config:                            # machines, once for the whole cluster
      controlPlaneMachineType: r6i.xlarge   # 4 vCPU / 32 GiB (the default)
      workerMachineType: r6i.2xlarge        # 8 vCPU / 64 GiB (the default)
      diskSizeGb: 128                  # each node's disk: image cache + node-local volumes
      diskType: gp3
      # ami: ami-0123456789abcdef0     # pin an exact image; default: the newest Ubuntu 24.04

environmentTemplates:                   # what every environment of a kind shares
  non-production:
    type: non-production
    provider: aws                       # must match the provider block above
    isolation: namespace                # the default; `cluster` = a cluster of its own
    clusterConfig:
      - { key: nodeCount, value: "2" }  # workers at creation
    autoscaling: { enabled: true, minWorkers: 2, maxWorkers: 4 }  # maxWorkers = spend and quota ceiling
  production:
    type: production                    # sizes the shared cluster when no --env is given
    provider: aws
    isolation: namespace
    clusterConfig:
      - { key: nodeCount, value: "3" }
    autoscaling: { enabled: true, minWorkers: 2, maxWorkers: 4 }

environments:                           # dev, test and prod: namespaces on ONE cluster
  dev:
    template: non-production            # states only what is its own; its own entries win
    clusterConfig:
      - { key: name, value: adhar-dev }  # the Cilium cluster-mesh name, not the cluster name
  test:
    template: non-production
    clusterConfig:
      - { key: name, value: adhar-test }
  prod:
    template: production
    clusterConfig:
      - { key: name, value: adhar-prod }
```


### What the main fields mean

| Field | Meaning |
|---|---|
| `clusterMode` | `compute`, `managed` or `provided`. `clusterMode: eks` and the removed `useManagedK8s` are **rejected** with a message naming `managed`. |
| `controlPlaneMachineType`, `workerMachineType` | The size of each role, set once under the provider's `config:`. An environment's `clusterConfig` can override them (`controlPlaneMachineType`, and `machineType` or `nodeSize` for workers). |
| `diskSizeGb`, `diskType`, `ami`, `imageNameFilter`, `imageOwner`, `imageArchitecture` | Node settings, under the provider's `config:`. The same key in an environment's `clusterConfig` wins. With no value anywhere, the disk is 256 GiB gp3. |
| `ami` | Pin it for repeatable builds. The default is the newest Ubuntu 24.04 LTS AMI that Canonical publishes for x86_64 in the region, so two runs can start different images. |
| `vpcConfig` | The VPC range and its two subnets. The defaults are `10.0.0.0/16` with `10.0.1.0/24` and `10.0.2.0/24`. Give two clusters different ranges if you plan to mesh them. `availabilityZones` picks the zones; the default is the region's first two. |
| `nodeCount`, `kubeVersion` | Matched ignoring case and separators, so `nodeCount` and `node_count` are the same key. |
| `useInstanceProfile`, `roleArn` / `externalId`, `profile`, `credentialsFile` | Not read from `config.yaml` (assume-role is not built). For a named profile, `export AWS_PROFILE=<name>`. |

### Node sizing

| Node | Size | Why |
|---|---|---|
| Control plane | 4 vCPU / 32 GiB (`r6i.xlarge`) | The platform has many CRDs, which makes a smaller API server unstable. Its memory also grows with every resource stored, so `adhar config validate` warns below 32 GiB. Burstable types (`t3.*`) slow etcd down in ways that look like a network fault. |
| Workers | 8 vCPU / 64 GiB (`r6i.2xlarge`), at least two | With node-local storage as the default, memory per worker is the limit, and vCPU is what the quota counts. Two is the minimum; the autoscaler adds more during the first sync. |
| Disk | 128 GiB gp3 in the example | The image cache (about 35 GiB) and the small node-local volumes share this disk. The stores that keep growing (RustFS, Harbor's registry, Loki) use `adhar-block` volumes of their own. Too small a disk, and the kubelet adds a `disk-pressure:NoSchedule` taint that looks like a CPU shortage. |

**Quota for the example:** one 4-vCPU control plane, up to four 8-vCPU workers and the 8-vCPU models node come to **44 vCPU**.

### Highly available control plane

`status:complete`

A compute-mode cluster has one control plane by default. With `enableHAMode: true` it asks for **three**, with stacked etcd, behind a Network Load Balancer named `<cluster>-api` that Adhar creates.

- Three `r6i.xlarge` control planes use 12 vCPU of quota before the first worker.
- To keep one control plane with `enableHAMode: true`, add `- { key: controlPlaneReplicas, value: "1" }` to the environment's `clusterConfig`.
- The load balancer and the control planes sit in one subnet, and so in one availability zone. The control plane survives the loss of a machine, but not of the zone.
- A cluster built with one control plane cannot become highly available in place. Build a new cluster.
- EKS ignores this setting: AWS runs that control plane.

### Use managed EKS instead

`status:complete`

EKS is AWS's managed Kubernetes. AWS runs the control plane, and every Adhar command works the same way. Change one line:

```yaml
providers:
  aws:
    type: aws
    clusterMode: managed     # EKS instead of EC2 + kubeadm
```

Managed mode creates the same VPC, subnets and security group, then:

- two IAM roles, `adhar-<cluster>-eks-cluster` and `adhar-<cluster>-eks-node`
- the EKS control plane
- one managed node group per node group
- the CoreDNS and `aws-ebs-csi-driver` add-ons

Three things differ from compute mode:

- **The `aws` CLI is required.** The kubeconfig logs in through `aws eks get-token`, so the `aws` CLI must be on PATH on the machine that runs `adhar up` and wherever the kubeconfig is used.
- **The node subnet must be large.** Cilium is still the network plugin, and on EKS every pod takes an address from the node subnet. The preflight refuses a subnet smaller than a `/22`. The shipped `/24` in `vpcConfig.subnetCidrs` is too small: remove `subnetCidrs` to get the managed defaults (`10.0.0.0/20` and `10.0.16.0/20`), or set a `/22` or larger.
- **Scaling is by hand.** Resize a node group with `adhar cluster scale`. The Adhar autoscaler cannot add workers to a managed node group.

Node-local `adhar-local` is the default StorageClass here too. EKS adds a control-plane charge. `adhar down` deletes the node groups, the cluster and the two roles, then the network.

## Deploy

**Step 1: check the file.** `--dry-run` prints the environment, provider, region, type and merged `clusterConfig`. It creates nothing and **checks no permissions, quota or DNS**, so it passes even on an account that cannot create anything. Use it to catch mistakes in the file.

```bash
adhar up -f config.yaml --env dev --dry-run
```

**Step 2: build the cluster and install the platform.**

```bash
adhar up -f config.yaml --env dev
```

```diagram
npb-aws-sequence
```

The preflight runs before anything is created. A `✖` line stops the run and names the limit and the fix. Passing checks fold into the `Preflight ✓` stage; `--verbose` prints them:

```text
preflight ● EC2 permissions: all 13 required actions permitted
            (reads and dry-run writes)
preflight ● EC2 vCPU quota: 64 vCPU limit, 44 needed at full size
preflight ● instance type r6i.xlarge: offered in 3 zone(s):
            ap-southeast-1a, ap-southeast-1b, ap-southeast-1c
preflight ● ELB access (needed by teardown): load balancers are listable
```

Then the CLI shows the same checklist as on every cloud:

```terminal
$ adhar up -f config.yaml --env dev

  Provisioning Adhar Platform
  ✓  Preflight
  ⠋  Cloud cluster  adhar · aws · ap-southeast-1 — creating machines
  ○  Kubeconfig & TLS
  ○  Cilium & Gateway
  ○  ArgoCD
  ○  Gitea
  ○  GitOps repos
  ○  Crossplane
  ○  GitOps sync - platform stack
```

After the first nodes join, compute mode installs these over SSH on the control plane:

- the `aws-cloud-controller-manager` chart
- the `aws-ebs-csi-driver` chart, reading `kube-system/aws-secret`
- the `adhar-block` gp3 StorageClass (the chart also adds a non-default `gp3` class)
- the CSI startup-taint toleration
- `local-path-provisioner`, with the default node-local `adhar-local` StorageClass

The CLI ends with a panel of platform URLs and warns if TLS is still self-signed. **The packages keep installing after the CLI returns**, and the autoscaler adds workers while they do. `--apps-timeout` (default 45m on a cloud) only sets how long the CLI waits.

> **Note:** Without `--env`, `adhar up -f config.yaml` builds **one** cluster for every `isolation: namespace` environment, sized from the production-type environment, and creates the `dev`, `test` and `prod` namespaces on it. Each `isolation: cluster` environment gets its own cluster.

## Check it works

```bash
export KUBECONFIG=~/.adhar/clusters/adhar/kubeconfig     # or: kubectl config use-context adhar
kubectl get nodes                                        # all Ready, none tainted uninitialized
kubectl -n kube-system get pods | grep -E 'cloud-controller|ebs-csi'
kubectl -n adhar-system get gateway adhar-gateway        # ADDRESS = the ELB/NLB hostname
kubectl -n adhar-system get certificate adhar-cert       # READY True once DNS-01 completes
adhar get status                                         # platform + per-package health
```

If a node still has `node.cloudprovider.kubernetes.io/uninitialized`, identity 2 has no working credential. See [Troubleshooting](#troubleshooting).

## Sign in

Open `https://console.<defaultHost>`. Get the platform passwords:

```bash
adhar get secrets              # all platform credentials
adhar get secrets -p argocd    # one package
```

A cloud platform has **no test users** (`user1@noreply.com` exists only on Kind). Sign in to `https://keycloak.<defaultHost>/admin/` as `adhar-admin` (the **Keycloak (admin)** row of `adhar get secrets`), create your own user in the `adhar` realm and add it to the `platform-admin` group. Your username is your email address. The [DigitalOcean page](/docs/providers/digitalocean#sign-in) walks through it. For SSO, kubeconfig access and group-to-role mapping, see [Accessing the Platform](/docs/operations/accessing-the-platform).

## Scale, upgrade and tear down

Always pass `--file` to `adhar cluster` commands. The cluster is named `adhar` unless you passed `--name` to `adhar up`; `clusterConfig.name` is not the cluster name.

```bash
adhar cluster list --file config.yaml
```

### Scale

With autoscaling on in `config.yaml`, the worker count moves between `minWorkers` and `maxWorkers` by itself. To set a count by hand:

```bash
adhar cluster scale adhar --workers 4 --env dev -f config.yaml   # --env: the environment that built it
```

Raise `autoscaling.maxWorkers`, and the vCPU quota with it, before you turn on more of the catalogue.

### Upgrade

```bash
adhar upgrade --name dev --diff-only                               # show what would change
adhar upgrade --name dev --yes                                     # update foundation + stack
adhar cluster upgrade adhar --version 1.37.2 -p aws -f config.yaml # Kubernetes itself
```

On a cloud, the `AdharPlatform` resource is named after the environment you built (`dev` here). `adhar upgrade` looks for one named `adhar` unless you pass `--name`. Find the name with `kubectl -n adhar-system get adharplatform`.

### Tear down

```bash
adhar down -f config.yaml --env dev
adhar down -f config.yaml --env dev --keep-volumes             # keep the cluster's EBS volumes
adhar down -f config.yaml --env dev --purge-orphaned-volumes   # also sweep untagged leftovers
```

`adhar down` shows what it will delete and asks you to type `yes` (skip with `--yes` or `--force`). Use the same config file you used for `up`. With any other file, it prints `Nothing was deleted.` and names the providers it searched.

> **Warning:** `--env dev` removes the whole cluster. With `isolation: namespace`, `dev`, `test` and `prod` share the one cluster `adhar`, so tearing down any of them deletes all three. If you passed `--name` to `adhar up`, pass the same `--name` to `adhar down`.

| Created by | Resource | Removed by teardown |
|---|---|---|
| Provider | Instances, ENIs, EIPs, NAT gateways, route tables, security groups, subnets, IGW, VPC, key pair | Yes, in dependency order |
| Provider (highly available control plane) | The API load balancer `<cluster>-api` and its target group | Yes, before the network |
| Cloud-controller-manager | One load balancer per `LoadBalancer` Service: classic ELB or NLB | Yes |
| Load-balancer controller | Target groups, the `k8s-elb-*` security group | Yes |
| EBS CSI driver | Volumes tagged with this cluster's install id (`adhar.io/cluster-id`) | Yes, after the instances are gone; `--keep-volumes` keeps them |
| EBS CSI driver | Unattached volumes with **no** install id and no cluster tag | Only with `--purge-orphaned-volumes` |
| Anything | A resource tagged for two clusters (`shared`) | Never |

`adhar up` gives each cluster an **install id**, and the EBS CSI driver tags every volume it creates with it. That is how teardown finds this cluster's `adhar-block` volumes and no other cluster's. See [Block volumes on teardown](/docs/providers/overview#block-volumes-on-teardown).

Load balancers are removed before the security group, subnets and VPC. A deleted load balancer does not release its network interfaces at once, so teardown waits up to five minutes for them, retries, and then reads the VPC back. It reports success only when the VPC is gone. If something remains, it keeps the local cluster state so that you can run `adhar down` again.

**Check** that nothing is still costing money:

```bash
R=ap-southeast-1
aws ec2 describe-instances --region $R --filters Name=instance-state-name,Values=running \
  --query 'Reservations[].Instances[].InstanceId' --output text
aws elbv2 describe-load-balancers --region $R --query 'LoadBalancers[].LoadBalancerName' --output text
aws elb describe-load-balancers --region $R --query 'LoadBalancerDescriptions[].LoadBalancerName' --output text
aws ec2 describe-volumes --region $R --filters Name=status,Values=available \
  --query 'Volumes[].VolumeId' --output text
```

### Cost

While the cluster runs, you pay for:

- node hours: `maxWorkers` is your spend ceiling as well as your quota ceiling
- one load balancer per `LoadBalancer` Service
- each node's disk, plus one EBS volume per `adhar-block` volume

Node-local volumes cost nothing extra. Adhar creates no NAT gateway, so there are no NAT hours. EKS adds a control-plane charge.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `explicit deny in a service control policy` | An organization-level SCP above IAM | Change it from the **management** account; IAM changes in this account do nothing |
| "no AMI found" | `ec2:DescribeImages` is denied | Add the read permissions; it is not an image problem |
| Preflight `✖ EC2 vCPU quota` | The quota is sized for the starting node count | Raise `L-1216C47A` to cover `maxWorkers` (44 for the example) |
| `clusterMode "eks" names a cloud service` | An old config spelling | `clusterMode: managed` |
| Every pod `Pending`; nodes keep `…/uninitialized` | The cloud-controller-manager has no working credential (identity 2), often expired temporary credentials | Use static keys (`useEnvironment: true`); check `kube-system/aws-secret` |
| A setting on the provider block has no effect | Unknown provider-level keys are dropped (`useInstanceProfile`, `roleArn`, `credentialsFile`, …) | Put node settings under the provider's `config:`; use `AWS_PROFILE` for profiles |
| EKS: preflight `✖ EKS pod addresses` | The node subnet is smaller than a `/22` | Remove `vpcConfig.subnetCidrs`, or set a `/22` or larger |
| EKS: `kubectl` cannot log in on another machine | The kubeconfig logs in through `aws eks get-token` | Install the `aws` CLI there and give it credentials |
| Order fails with `SERVFAIL looking up CAA` | `example.com` is delegated to nameservers holding no zone | Delegate only the platform subdomain |
| A trusted certificate is never issued, although the cluster builds | Adhar used an instance role or SSO session, so DNS-01 got temporary credentials | Use static keys; Route 53 DNS-01 needs them |
| Pods `Pending` with `exceed max volume count` | More `adhar-block` claims than the instances can attach | Add workers, or move the workload to `adhar-local` |
| Node tainted `disk-pressure` soon after boot | The disk is too small for the image cache plus node-local volumes | Raise `diskSizeGb` under the provider's `config:` |
| `down` says `Nothing was deleted.` | The config file does not define the provider that built the cluster | Use the file you ran `up` with |

## Next steps

- [Providers Overview](/docs/providers/overview): the shared model, storage classes and the comparison table
- [Accessing the Platform](/docs/operations/accessing-the-platform): SSO, kubeconfig and platform identity
- [Configuration](/docs/getting-started/configuration): the full config schema
- [Troubleshooting](/docs/reference/troubleshooting): autoscaler and volume failures
