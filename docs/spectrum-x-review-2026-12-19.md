# Spectrum-X Ethernet back-end, 2026-12-19

The back-end fabric planner now offers Spectrum-X Ethernet next to Quantum-X800 InfiniBand. This note records the sources behind the new catalog figures, what the planner reproduces from NVIDIA’s reference design and what remains an assumption.

## Scope

GB300 NVL72 uses the 400G Ethernet rack (`sx`). Vera Rubin NVL72 uses the 800G rack (`sx6`). Each speed has its own slots, wiring, cable counts and phase requirements. GB200, DGX B200, Kyber, Helios, MI355X and CloudMatrix 384 stay out for the reasons in the [network review](network-review-2026-12-18.md).

## GB300 on Spectrum-X

All figures come from NVIDIA’s Enterprise Reference Architecture for GB300 NVL72, [Network Logical Architecture](https://docs.nvidia.com/reference-architectures/nvl72-ai-factory/network-logical-architecture) and [Appendix B](https://docs.nvidia.com/reference-architectures/nvl72-ai-factory/appendix-node-configurations) (page metadata dated 2026-11-17).

- **Links.** Each compute tray has four ConnectX-8 SuperNICs. Each 800 Gb/s port splits into two 400 Gb/s links, one per plane. A rack of 18 trays has 144 links at 400 Gb/s, against 72 at 800 Gb/s on InfiniBand. The bandwidth is the same.
- **Topology.** Two planes of four rails each. Each plane has one leaf per rail for every two racks: “Each leaf switch is capable of serving three racks but is configured for two.” The catalog records this as 36 NIC ports per leaf (`leafNics`), which the planner applies only for rail-optimized 1:1 plans.
- **Switch counts.** Table 6 counts both planes together.

| Racks | GPUs | Leaves | Spines | Links per leaf and spine |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 144 | 8 | 4 | 18 |
| 4 | 288 | 16 | 8 | 9 |
| 8 | 576 | 32 | 12 | 6 |

The planner reproduces all three rows (`web/tests/fabric.test.ts`). Leaves follow from the two-rack rule. Spines at 2 and 8 racks follow from port capacity and an even spread of uplinks. At 4 racks port capacity would allow three spines per plane, so the catalog’s `referenceSpines` supplies the published four. Other rack counts and other options use the planner’s own arithmetic.

## One Spectrum-X switch rack

- **Switch.** The reference architecture’s tables name the SN5600 as a 128-port 400 Gb/s switch. NVIDIA’s [ordering page](https://networking-docs.nvidia.com/sn5000hw/ordering-information) marks the SN5600 as end of life, and the same architecture’s [hardware page](https://docs.nvidia.com/reference-architectures/nvl72-ai-factory/networking-hardware) describes the SN5610. The catalog uses the SN5610. Its [manual](https://networking-docs.nvidia.com/sn5000hw/introduction) gives 64 OSFP ports at 800GbE in 2U, “fully splittable to up to 128 ports of 200GbE/400GbE”.
- **Power and cooling.** The [specifications](https://networking-docs.nvidia.com/sn5000hw/specifications) give 900 W typical with passive cables and 2.08 kW typical with 64 optical modules. No maximum is published. The model uses 2.08 kW per switch, all to air: the switch has fan modules with connector-to-power airflow.
- **Switches per rack.** No NVIDIA document reached states how many of these switches share a network rack. The catalog places four 2U switches in one cell, giving 512 ports and 8.3 kW. This is an assumption, labeled as one in the catalog and the methodology dialog. An InfiniBand rack holds two 4U switches by the same kind of assumption.
- **Budget.** [Colfax Direct](https://www.colfaxdirect.com/store/pc/viewPrd.asp?idproduct=4326) listed the SN5610 (920-9N42F-00RI-3C1) at $68,000 and the [MMA4Z00-NS](https://www.colfaxdirect.com/store/pc/viewPrd.asp?idproduct=4272) twin-port multimode module at $2,125. Filling every cage gives 4 × $68,000 + 256 × $2,125 = $816,000, rounded to $0.82M per rack. Like the InfiniBand rack, this excludes fiber, NIC-side optics and installation.

The power-on check still reserves one switch port per GPU and counts the ports of all three switch rack types. The fabric planner reports how many racks the chosen network really needs.

## Cable classes at 400 Gb/s

| Connection | Maximum modeled run | Evidence |
| --- | ---: | --- |
| Switch to switch, passive copper | 2 m | [MCP4Y10](https://networking-docs.nvidia.com/mcp4y10nxxx2x400pub): “0.5, 1, 1.5, and 2-meter lengths”, for “Spectrum-4 Ethernet switches to each other” |
| Either connection, multimode SR4 | 50 m | [MMA4Z00-NS specifications](https://networking-docs.nvidia.com/800gmma4z00ns/specifications): 50 m on OM4 |

The reference architecture uses twin-port 2×400G multimode optics for both NIC-to-leaf and leaf-to-spine links and lists no copper. In this model, copper appears only between two switches in the same rack. Every run between racks is at least 2.9 m and uses multimode optics. The longest run the grid allows is well under 50 m, so no single-mode class is needed. The MCP4Y10 documents do not mention ConnectX-8, so the copper class is not offered for NIC links.

## Vera Rubin on Spectrum-X

NVIDIA’s [network design, Table 5 and Figures 16–17](https://docs.nvidia.com/reference-architectures/vera-rubin-nvl72-ai-factory/network-logical-architecture) gives each of 72 GPUs one 800G path to each of two planes. Each plane has four rails with 18 endpoints per rack per rail. A leaf serves up to three racks on one rail. The totals below include both planes.

| Compute racks | Leaves | Spines | Uplinks per leaf | Leaf-to-spine links |
| ---: | ---: | ---: | ---: | ---: |
| 3 | 8 | 4 | 54 | 432 |
| 6 | 16 | 8 | 56 | 896 |
| 9 | 24 | 12 | 54 | 1,296 |
| 12 | 32 | 14 | 56 | 1,792 |
| 15 | 40 | 18 | 54 | 2,160 |
| 18 | 48 | 22 | 55 | 2,640 |
| 21 | 56 | 28 | 56 | 3,136 |
| 24 | 64 | 28 | 56 | 3,584 |
| 27 | 72 | 36 | 54 | 3,888 |

For rail-optimized 1:1 plans at these sizes, round 54 uplinks up to a multiple of the spine count **per plane**. At 18 racks the table lists 2,664 switch-side transceivers and 2,640 switch-to-switch cables. DataHall counts logical links. The cable column agrees with 48 leaves × 11 spines per plane × 5 links per pair. Other sizes, ratios and rail settings use the generic planner.

### SN6600 rack assumptions

- The [hardware reference](https://docs.nvidia.com/reference-architectures/vera-rubin-nvl72-ai-factory/networking-hardware) describes the 3U air-cooled SN6600 with 64 OSFP cages and 128 logical 800G ports. The [rack layouts](https://docs.nvidia.com/reference-architectures/vera-rubin-nvl72-ai-factory/data-center-design) allow up to eight switches per cabinet. The simulator budgets a full cabinet of 1,024 ports even when some slots are empty.
- The [hardware manual](https://networking-docs.nvidia.com/sn6000hw/specifications) lists 3.94 kW typical per switch with fully retimed optics. Eight draw 31.52 kW, modeled as 31.5 kW of air-cooled load. This exceeds the reference layout’s approximate 30 kW planning target. The simulation does not enforce a rack power limit.
- Use [2×DR4 single-mode optics](https://networking-docs.nvidia.com/9iau000xmosfptcvr1600) for every 800G Ethernet run, including in-cabinet links. This is a cable-class assumption. The Quantum-X800 copper classes remain specific to InfiniBand.
- The $1.71M rack estimate uses SwitchInfra reference prices checked on December 19 for [eight SN6600 switches](https://www.switchinfra.com/products/7771) at $91,584 each and [512 twin-port modules](https://www.switchinfra.com/products/7697) at $1,911.60 each. The module is a price proxy. Verify cooling, connector and switch compatibility separately. The estimate excludes NIC optics, fiber, tax and installation.
- Existing Spectrum-X links keep the same network setting and coordinates. A previously skipped Rubin rack now contributes its own planes and may expose missing 800G slots. The default InfiniBand plan is unchanged. Model version 1.2 identifies these planning rules in exports.

## Lab export

`web/src/lab-export.ts` turns one plane of the plan into a topology for [NVIDIA DSX Air](https://docs.nvidia.com/dsx-air/custom-topology), the service formerly called NVIDIA Air, which runs Cumulus Linux virtual switches.

- **What it keeps.** Every switch of the plane and which leaves each rack connects to.
- **What it reduces.** Each bundle of parallel links becomes one link. One to four hosts stand in for a rack’s 18 compute trays, each with one port per rail. The free trial allows 60 vCPUs and 60 GiB at once. Two racks need about 14 vCPUs and 26 GiB at the documented 2 vCPU and 4 GiB per switch. The panel warns when a plan exceeds the trial.
- **Configuration.** Each switch receives two files of NVUE commands under `/home/cumulus/datahall`. `fabric.txt` sets the hostname, loopback, routed host ports and eBGP unnumbered sessions. By default it is only an answer key; an option applies it at boot with `nv config patch`, which merges, because replacing the startup configuration deletes the `cumulus` account. `roce-practice.txt` holds the RoCE and adaptive routing commands and is never applied: the Cumulus Linux documentation lists adaptive routing and QoS buffer management as unsupported in the virtual image. Adaptive routing uses `state enabled` from release 5.15 and `enable on` before it.
- **Addresses.** Leaves use AS 65101 upward and the spines share 65200, as in the Cumulus Linux BGP examples. Host links are /31 subnets of 10.1.0.0/16. NVIDIA’s Spectrum-X deployment guide is not public, so none of this claims to reproduce it.

- **Host routes.** A host has one port per rail and reaches the fabric through each of them. Every interface gets its own route metric and its own routing table selected by source address. Two routes to the same destination with the same metric cannot both be installed, and without the tables a host would answer on its first rail whatever rail a packet arrived on. The first version of the export had neither.

The [two example labs](../samples/dsx-air/) cover both switch startup settings. Their offline checks compare the exported JSON with the plan, including each link endpoint and the instructions for each node.

**Not yet tested against the service.** The file follows the documented JSON import format. Importing needs an NGC organization that is eligible for the free trial. On 2026-12-19 two accounts, one with a Gmail address and one with a custom domain, were both told they were not eligible; NVIDIA’s documentation states no email requirement and gives no reason. Open points for the first real import: whether the default image name is offered, whether `instructions` with the `file` executor can write under `/home/cumulus` and `/etc/netplan`, and whether `nv config apply -y` runs from an instruction.

## Practice lab in the browser

`web/src/lab-sim.ts` models the same lab in the page, so practice does not depend on access to DSX Air. `web/src/lab-sim-panel.tsx` shows it as a flat topology beside a terminal.

- **What is modeled.** Each switch’s configuration is read from the same `nv set` commands the export writes. Interface state follows from the configuration and from which links are connected. A BGP session is established when its link is up and both ends configure a neighbor that accepts the other’s AS. Routes come from a path-vector calculation: shortest AS path, then lowest router id, loop rejection on the switch’s own AS, and multipath over identical AS paths. `ping` and `traceroute` walk the routing tables hop by hop in both directions.
- **What follows from the design.** The spines share one AS, so a spine never learns the other spines’ loopbacks, and a leaf that loses a spine keeps forwarding through the rest. Both show up in the lab without special cases.
- **Configuration exercises.** Use the reference configuration, clear switch settings or diagnose a missing neighbor, a mismatched remote AS or missing connected redistribution. Guided faults change the first uplink’s leaf configuration. The [random challenge](https://datahall.qfc.network/?lang=en&lab=challenge) chooses a trunk and fault once per round and hides the answer key. Restart reuses that pair. Next fault draws another cause. All exercises use the same checks. In the redistribution exercise the leaf stops advertising its connected prefixes to all spines. The checks use the session on the target port, the spine’s BGP route back to the leaf loopback and a ping round trip. The two switches must also retain their planned local AS numbers. [Walkthrough](../samples/dsx-air/#practice-without-an-account).
- **Terminal input.** Each device keeps a draft and its last 50 commands for the current exercise. Checks and shortcut buttons run independently of the draft. Browsing history preserves the unfinished line even if a shortcut adds a new entry. Guided exercises label the device whose draft an example will replace. Restart, changing cases or exercises, and close clear the inputs. No draft enters a share link or debrief.
- **Resume work.** The terminal lists devices in topology order with separate labels for nonblank drafts and staged configurations. Only device names and status appear in the list. Selecting a device focuses its terminal and restores any draft directly, leaving the applied and staged settings unchanged.
- **Review staged changes.** The optional read-only overview uses the same comparison as `nv config diff` on each switch. It reads only the applied and staged command sets in topology order. Opening the overview or jumping to a terminal runs no commands. Each application or discard removes just that switch from the overview.
- **BGP session preview.** Rebuild just the selected switch from its staged commands, then solve a separate network with the current cable state and applied peers. Compare established sessions by local port. This counts each link once, including neighbor additions and removals. It compares final states only, so a restart that returns to established does not appear. The preview never writes to the terminal, changes the live network or completes a challenge.
- **Exercise connectivity preview.** Reuse the projected network for the exercise path, even when the selected switch has no session changes. For each column, check whether the target spine learned the planned leaf /32 via BGP and trace the ping request and reply using that column’s device addresses. The preview and grader share these checks. Only the live exercise evaluates completion. Compare the projection against the applied outcome for all 24 starter cases.
- **Local AS preview.** Compare both endpoints of the exercise link with their planned AS numbers using the same check as grading. Show a row only if the applied or projected value is missing or differs from the plan. In starter case 18, changing the spine AS to match the incorrect neighbor setting restores ping but leaves a local AS mismatch. The preview shows the discrepancy without running commands or revealing the repair.
- **Optional hints.** Starter and custom challenges share two levels of help. The first names the devices and fields to inspect. The second reads the live repair checks, so disconnecting a link or changing a local AS can change the explanation. Opening a hint runs no commands. Hints reset on restart or case change.
- **Applied local AS checks.** In guided exercises and challenges, a missing or incorrect applied local AS enables two buttons inside the first hint. Each runs `nv show router bgp` on the selected endpoint through the existing diagnostic shortcut. The second hint gives the planned values for comparison. Staging a correction leaves the buttons available until the applied values match.
- **Neighbor checks.** When the local AS numbers match the plan and the session reports `Bad peer AS`, the second challenge hint offers a check on each endpoint using that switch’s own interface name. Each button runs `nv show vrf default router bgp neighbor <port>` against the applied settings. The checks follow the live failure even if the original case concerned a different fault.
- **Interface checks.** When the live session reports `Interface down`, the second challenge hint offers `nv show interface <port> link` on both ends of the target link. A cable cut leaves enabled ports administratively up. Disabling a port changes its own administrative state and brings down the operational state at both ends. Checks read applied settings and leave drafts and staged edits intact.
- **Waiting for a peer.** When the leaf reports `Waiting for peer`, the second hint checks the neighbor on the matching spine port. A missing neighbor produces a diagnostic without a session row. A configured neighbor on a spine without a local AS reports `idle` with `No local AS`. The local AS checks and planned values remain available in that case. Staging a correction leaves the diagnostic unchanged until apply.
- **Missing return route.** For an established session without a return route, the second hint checks the leaf loopback and the exact planned /32 in the leaf’s local BGP table. The prefix comes from the design even after the learner removes the address. A loopback showing only `127.0.0.1/8` is missing its fabric address. A configured address absent from local BGP points to connected route redistribution. Both checks use the applied configuration.
- **Forward path checks.** When BGP is established and the spine has the return route but ping fails, the second hint looks up the planned spine /32 in the leaf routing table and checks the applied spine loopback. The lookup uses the same destination as the ping check even if the learner removed the address. These checks distinguish a missing loopback from missing redistribution on the spine. Both preserve drafts and pending edits.
- **Repeatable challenges.** Each of the eight leaf–spine links on the two-rack GB300 starter has three possible faults. The 24 public v1 case numbers map to switch names and faults independently of link order. A [case link](https://datahall.qfc.network/?lang=en&lab=case-v1-18) carries only the language and versioned case number. Unknown numbers or versions show a warning and open the configured fabric. Custom planes do not offer case links.
- **Troubleshooting debrief.** Only a passing starter challenge offers **Copy debrief**. It uses the same original cause and checks as the panel, including the leaf loopback prefix learned by the spine. The text adds the case link and omits terminal content, configuration edits and personal layouts. If a check fails again, the button and any manual copy field disappear.
- **Switch edits.** The lab models a subset of the [NVUE CLI](https://docs.nvidia.com/networking-ethernet-software/cumulus-linux-516/System-Configuration/NVIDIA-User-Experience-NVUE/NVUE-CLI/). Use `nv set` and `nv unset` paths, with keywords shortened to any unique prefix if you like, for interfaces, planned IP addresses, BGP AS number and planned router ID, unnumbered neighbors on uplinks and redistribution of connected routes. A neighbor accepts `external` or a numeric AS. Tab suggests values from the original plan. `nv config patch /home/cumulus/datahall/fabric.txt` stages the built-in reference for this switch. No command reads local files or runs in a system shell.
- **Scope.** `nv config diff` lists removed and added command lines. `nv config show --pending -o commands` shows the candidate. Ordinary show commands, BGP and packet forwarding use the applied settings until `nv config apply` or `nv config apply -y`. Each switch has its own pending changes. Discard, restart and close act within the exercise. The lab never edits the hall, reference files or DSX Air export.
- **RoCE and adaptive routing.** The settings in `roce-practice.txt` can be staged, applied and inspected: `nv set qos roce` (lossless by default, or `mode lossless` and `mode lossy`), adaptive routing for the switch and for each planned uplink, `nv show qos roce`, `nv show router adaptive-routing`, `nv show interface <port> router adaptive-routing`, `nv show interface <port> qos roce status`, `nv show interface <port> qos roce counters` and `nv config patch /home/cumulus/datahall/roce-practice.txt`. The [RoCE exercise](https://datahall.qfc.network/?lang=en&lab=roce) starts from a working fabric where the last spine runs lossy RoCE and one leaf uplink is outside adaptive routing, and is complete when every switch is lossless and every planned uplink is covered. These are settings only. No RoCE traffic is modeled, so nothing shows pause frames, ECN marks, buffer use or load balancing, and the per-port usage and counters all read zero. A lossy switch reports PFC as not enabled on its ports, which is this project's reading. The `nv show qos roce` layout follows the [RoCE page](https://docs.nvidia.com/networking-ethernet-software/cumulus-linux-516/Layer-1-and-Switch-Ports/Quality-of-Service/RDMA-over-Converged-Ethernet-RoCE/) of the 5.16 documentation, whose example is the single-pool profile. The pool rows for the lossless and lossy modes, the output when RoCE is off and the per-port adaptive routing output are this project's reading and have not been compared with a switch.
- **What is not modeled.** There is no startup persistence, revision history, arbitrary addressing, iBGP (a session where both ends name the same AS stays down and gives that as the reason), RoCE traffic and counters, the other RoCE modes, EVPN, VRF other than the default, IPv6 routing, `vtysh` or JSON output.
- **Output format.** Tables and the `operational` / `applied` layout follow the examples in the Cumulus Linux 5.16 documentation for `nv show interface`, BGP neighbors, the RIB and `nv show router bgp`. They were written from those examples and not compared with a running switch. Counters, timers, nexthop group ids and MAC addresses are made up. Messages that come from the lab itself and not from the device start with “Practice lab:”.

