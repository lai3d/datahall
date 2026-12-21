# Comparing Ethernet switches

In [Design](https://datahall.qfc.network/?lang=en#layout=5,2,gb300:3.3-4.3,mi355:6.3,helios:8.3~2,gb200:11.3,@2:4.3), expand **Compare Arista and Cisco Ethernet switches** below the back-end plan. Select one rack type in the viewed phase or try a single-rack example. The comparison uses the rail and oversubscription settings above it. It does not require a switch rack in the editor.

## Worked example

Select **Phase 1** in the linked example. This leaves one GB300 rack, with two independent planes of 72 Ethernet endpoints each. At 1:1 with rail optimization, each plane has four rails, each with 18 endpoints. One leaf per rail takes 18 downlinks and 18 uplinks. A switch with 64 ports needs a second spine to accept all 72 uplinks. A 128-port switch needs only one. Both plans use 144 NIC links and 144 leaf-to-spine links across the two planes.

| Both planes at 400G | Arista 7060X6-32PE | Arista 7060X6-64PE | Cisco N9364D-GX2A |
| --- | ---: | ---: | ---: |
| Logical ports per switch | 64 | 128 | 64 |
| Leaves | 8 | 8 | 8 |
| Spines | 4 | 2 | 4 |
| Switches | 12 | 10 | 12 |
| Occupied switch ports | 432 | 432 | 432 |
| Chassis space | 12U | 20U | 24U |

Select **2:1**. Each leaf now needs nine uplinks and each plane needs one spine. Turn off rail optimization to pool endpoints. A single 128-port switch now fits a whole plane. The two planes never share switches. Try the Helios example to compare 800G options.

## Published inputs and modeling choices

The [Arista 7060X6 specifications](https://www.arista.com/en/products/7060x6-series/specifications) give the 1U 32PE and 2U 64PE limits at both speeds. At 400G the estimate uses their split-port maxima. At 800G it uses 32 and 64 ports respectively. Cisco options use the 2U, 64-port [N9364D-GX2A for 400G](https://www.cisco.com/site/us/en/products/collateral/networking/switches/nexus-9000-series-switches/nexus-9300-gx2-series-fixed-switches-data-sheet.html) and [N9364E-SG2 for 800G](https://www.cisco.com/c/en/us/products/collateral/switches/nexus-9000-series-switches/nexus-9364e-sg2-switch-ds.html). The comparison covers these selected port configurations only. The [specifications](../web/src/ethernet-specs.ts) were checked on 2026-12-21 and are included in the regular 90-day review.

| Rack | Endpoint assumption for this comparison |
| --- | --- |
| GB300 | Follow the two planes and four rails per plane from [NVIDIA’s Ethernet example](https://docs.nvidia.com/reference-architectures/nvl72-ai-factory/network-logical-architecture), with 144 × 400G connections per rack. |
| Vera Rubin | Follow [NVIDIA’s compute plane split](https://docs.nvidia.com/reference-architectures/vera-rubin-nvl72-ai-factory/network-logical-architecture), with 18 trays, each providing four 800G links to each of two planes. |
| MI355X | Combine the eight servers in [GIGABYTE’s rack](https://www.gigabyte.com/Enterprise/GIGAPOD-Rack-Scale/AI-DLC-Rack_AMD-Instinct-MI355X) with the eight 400G Pollara links per server in [Oracle’s OCI example](https://docs.oracle.com/en-us/iaas/Content/Compute/gpu-quick-start/amd/MI355X/README-MI355X-Pollara.htm). Using both together in one eight-rail plane is a teaching assumption. |
| Helios | Choose the two 800G links per GPU option under Rack Configuration in [Supermicro’s Helios specifications](https://www.supermicro.com/en/products/rack/srs-helios-orw1-m0). Assume one plane with eight rails across 18 compute boards. The three-link option and separate DPUs are excluded. |

## Reading the counts

- Each rack type is independent. A missing profile is named and excluded. The active phase includes all planned compute racks, regardless of failure drills. Sample selection changes only the comparison.
- Switches are sized from scratch at one speed per plane. No vendor-specific minimum spine count or reserved port pattern is carried over. When the requested ratio does not divide evenly into the switch radix, the calculation leaves ports free to stay within that ratio.
- At one tier, one switch serves the entire plane. At two tiers, leaves connect to spines. At three tiers, a pod has up to half the switch radix in leaves. It needs one aggregation switch per leaf uplink position, even in the last, partially filled pod. Each aggregation switch connects half its ports to cores. A design that would need more pods than ports on a core is beyond this model.
- A NIC link consumes one switch port. A link between switches consumes two. Unused ports are distributed across devices and planes and cannot necessarily be pooled. The total rack units cover switch chassis only, excluding clearances and cable management.
- These are logical port budgets. A split port can carry more than one logical link. The counts do not establish cabling, interoperability, congestion behavior, transceiver support, availability, cooling, cost or performance. They never change the installed fabric, power check, exports or DSX Air lab.

## 中文示例

打开[分期机房](https://datahall.qfc.network/?lang=zh#layout=5,2,gb300:3.3-4.3,mi355:6.3,helios:8.3~2,gb200:11.3,@2:4.3)，进入「设计」，选择第 1 阶段，在后端网络规划下展开「对比 Arista 与 Cisco 以太网交换机」。也可以直接选择单柜示例，不会替换当前布局。

以一台 GB300 为例。两个平面各有 72 个 400G 接口，分成四轨。按 1:1 计算，每轨一台叶交换机，各接 18 条下行和 18 条上行。每平面共 72 条上行，需要两台 64 端口脊交换机，或者一台 128 端口脊交换机。两平面合计，Arista 32PE、64PE 和 Cisco GX2A 分别需要 12、10、12 台交换机，占用 12U、20U、24U。改为 2:1 后再关闭分轨，观察上行链路数和交换机台数的变化。

机柜按型号独立统计。MI355X 采用每台服务器八个 400G 接口的假设，Helios 采用每块 GPU 两条 800G 链路的配置，两者都按单平面试算。面板提供网卡与交换机资料链接。端口预算只表示逻辑需求，不能证明设备能互通，未计入布线空间、光模块、成本或功耗。试算结果不修改机房设备、通电检查和导出。
