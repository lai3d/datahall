# Rack components and compute networks, 2026-12-18

This review covers the 14 fields that would cross the 90-day threshold on December 22. Five describe rack contents. The remaining nine describe the GB300 and Vera Rubin compute networks. Power, cooling, accelerator counts, prices and power-on checks are unchanged.

## What one placement contains

| Placement | Compute hardware | Switch trays and management | Power shelves |
| --- | --- | --- | --- |
| GB200 and GB300 NVL72 | 18 × 1U trays, each with four GPUs and two Grace CPUs | Nine 1U NVLink trays and two top-of-rack management switches | Eight at 33 kW each, six 5.5 kW supplies per shelf |
| Vera Rubin NVL72 | 18 × 1U trays, each with four GPUs and two Vera CPUs | Nine 1U NVLink trays and two top-of-rack management switches | Four 3U shelves at 110 kW each, six 18.3 kW supplies per shelf |
| DGX B200 | Four 10U systems, each with eight GPUs | — | — |
| CloudMatrix 384 compute rack | Four nodes, each with eight NPUs and four CPUs | — | — |

The [DGX GB hardware guide](https://docs.nvidia.com/dgx/dgxgb200-user-guide/hardware.html) covers both generations. The [Vera Rubin hardware guide](https://docs.nvidia.com/dgx/dgxvr-user-guide/hardware.html) also specifies shelf height. The 3D front uses documented counts and heights where available. Positions and blank panels remain schematic. Shelf ratings describe installed capacity. The simulator uses the rack power budget for demand. Management switches connect controllers and do not supply InfiniBand ports.

The DGX B200 placement uses [NVIDIA’s high-density 52U layout](https://docs.nvidia.com/dgx-pdf/nvidia-dgx-superpod-data-center-best-practices-with-dgx-b200.pdf#page=5) and [system specifications](https://www.nvidia.com/en-us/data-center/dgx-b200/). The [CloudMatrix paper, sections 3.3.2 and 3.3.3](https://arxiv.org/html/2506.12708v1) describes 48 nodes across 12 compute racks. Dividing evenly gives 32 NPUs and 16 CPUs per placement. The four communication racks are accounted for in the [system allocation](rack-review-2026-12-18.md).

## Scale-out links

- [GB300 SuperPOD](https://docs.nvidia.com/pdf/dgx-spod-gb300-ra.pdf#page=9) uses four 800 Gb/s ConnectX-8 ports per compute tray. Each rack has 72 compute links on four rails.
- [Vera Rubin SuperPOD](https://docs.nvidia.com/dgx-superpod-reference-architecture-with-dgx-vera-rubin-nvl72.pdf#page=8) uses eight ConnectX-9 endpoints per tray, two per GPU. [NVIDIA’s system guide](https://docs.nvidia.com/dccpu/vera-mn-perf-tuning-guide/system.html) distinguishes the eight NIC chips from the boards carrying them. Each rack has 144 links at 800 Gb/s across two independent planes, with 72 links and four rails per plane. BlueField storage and management traffic is excluded.

### Spine counts per plane

One scalable unit has eight compute racks. Table 3 of the [GB300](https://docs.nvidia.com/pdf/dgx-spod-gb300-ra.pdf#page=21) and [Vera Rubin](https://docs.nvidia.com/dgx-superpod-reference-architecture-with-dgx-vera-rubin-nvl72.pdf#page=20) reference designs gives the following counts. Both designs use 144-port Quantum-X800 switches.

| System | Compute racks | Leaf switches per plane | Spine switches per plane |
| --- | --- | --- | --- |
| GB300 | 16 / 32 / 64 / 128 | 16 / 32 / 64 / 128 | 8 / 18 / 36 / 72 |
| Vera Rubin | 16 / 32 / 64 / 144 | 16 / 32 / 64 / 144 | 9 / 18 / 36 / 72 |

For 16 Vera Rubin racks, port capacity alone gives eight spines per plane. The rail-optimized 1:1 design uses nine. Each leaf sends eight links to each spine, so each spine uses 128 of its 144 ports. Both planes together require 2 × (16 + 9) = 50 switches, or [25 IB racks](network-review-2026-12-18.md). A hall with only 24 IB racks lacks slots for two spines and leaves 256 links unplaced.

The planner applies the published count only at an exact rack count and matching switch radix in rail-optimized 1:1 mode. Other configurations use port capacity and even distribution. The planner calculates each rack type separately. It does not place switches automatically or change the simpler power-on check.
