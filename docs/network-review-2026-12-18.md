# Network review, 2026-12-18

The December 21 check would flag 12 fields last reviewed on September 21. They cover three cable distances, six back-end network choices and the power, cooling and price of the IB rack. The switch manual also confirms its port count, speed and physical layout.

## One IB switch rack

- **Ports.** [NVIDIA’s switch manual](https://networking-docs.nvidia.com/xdrswitcheshw/1.6/introduction) gives each 4U Q3400-RA 72 OSFP cages with two 800 Gb/s ports each. Two switches per placement give 288 logical ports and 144 cages. The power-on check still reserves one port per GPU. The separate fabric planner counts links for each NIC, including leaf uplinks and spine ports.
- **Power and cooling.** [NVIDIA’s specifications](https://networking-docs.nvidia.com/xdrswitcheshw/1.6/specifications) give 2.9 kW typical with passive cables and 7 kW maximum with active cables. The model uses the active-cable maximum twice, giving 14 kW. The previous 24 kW included an unsupported extra 10 kW. We assign the entire load to air based on the [air-cooled Q3400 fan assembly](https://networking-docs.nvidia.com/xdrswitcheshw/1.6/accessory-and-replacement-parts). The model uses this fixed load for any mix of copper and optics.
- **Budget.** [Colfax Direct](https://www.colfaxdirect.com/store/pc/viewPrd.asp?idcategory=7&idproduct=4321) listed the 920-9B36F-00RX-8S0 switch at $119,450. [SHI](https://www.shi.com/product/50875684/TWINPORT-TRANSCVER-1600GBPSOSFP-2XDR4-2XMPO-APC-1310NM-SMF-500M-IHS) listed the MMS4A00-XM twin-port module at $3,067. Filling every cage gives 2 × $119,450 + 144 × $3,067 = $680,548. The simulator rounds this to $0.68M per rack, down from $0.90M. This estimate assumes full switch-side optics even when ports sit idle or use copper. It excludes cabling, NIC-side optics and installation.

The default eight-rack GB200 hall includes two IB racks. Its IT load falls from 1,048 to 1,028 kW and its hardware estimate from $27.16M to $26.72M. With three [Helios racks](rack-review-2026-12-18.md), three IB racks bring air demand to 119.55 kW. A fourth brings it to 133.55 kW and triggers a second 120 kW cooler.

## Cable distances at 800 Gb/s

| Connection | Maximum modeled run | Evidence |
| --- | ---: | --- |
| Switch to NIC, active copper | 2 m | [MCA7K10 ordering table](https://networking-docs.nvidia.com/9809iao500xxxxrhs2x800/ordering-information), part 980-9IAO5-00X002 |
| Switch to switch, active copper | 3 m | [MCA4K50 ordering table, p. 15](https://docs.nvidia.com/networking/display/mca4k50-1600gbps-to-1600gbps-osfp-active-copper-cable.pdf#page=15) |
| Either connection, single-mode DR4 | 500 m | [MMS4A00 twin-port](https://networking-docs.nvidia.com/9iahx00xmosfptcvr1600/) and [MMS4A20 single-port](https://networking-docs.nvidia.com/9iat0mosfp800sprhs/) |

All three limits stand. The model chooses the shortest compatible class that covers the full run. Even adjacent racks require 0.6 + 2 × 1.2 + 0.5 = 3.5 m along the overhead tray, so inter-rack links use DR4. Two switches in the same rack use a 1 m run. Counts are for logical 800 Gb/s links. The planner does not pair links into physical splitters or calculate optical loss.

## Back-end network selection

Only GB300 and Vera Rubin use the Quantum-X800 planner. The six other catalog choices remain unchanged.

| Rack | Selection and evidence |
| --- | --- |
| GB200 and DGX B200 | The [GB200](https://docs.nvidia.com/dgx-superpod/reference-architecture-scalable-infrastructure-gb200/latest/dgx-superpod-components.html) and [B200](https://docs.nvidia.com/dgx-superpod/reference-architecture-scalable-infrastructure-b200/latest/dgx-superpod-components.html) SuperPOD designs use QM9700 NDR400 for compute. |
| Kyber | [NVIDIA’s architecture overview](https://developer.nvidia.com/blog/nvidia-vera-rubin-pod-seven-chips-five-rack-scale-systems-one-ai-supercomputer/) describes the NVLink domain. The scale-out NIC count remains unverified, so Kyber stays outside the planner. |
| Helios | [Supermicro](https://www.supermicro.com/en/products/rack/srs-helios-orw1-m0) specifies AMD Pensando Vulcano 800 NICs with Ultra Ethernet support. |
| MI355X | [GIGABYTE](https://www.gigabyte.com/Enterprise/GIGAPOD-Rack-Scale/AI-DLC-Rack_AMD-Instinct-MI355X) supports Ethernet and InfiniBand. The model selects Ethernet following the [OCI Pollara example](https://docs.oracle.com/en-us/iaas/Content/Compute/gpu-quick-start/amd/MI355X/README-MI355X-Pollara.htm). |
| CloudMatrix 384 | The [system paper](https://arxiv.org/html/2506.12708v1) describes RoCE on the RDMA plane between supernodes. |
