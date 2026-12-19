# Kyber, Helios, MI355X and CloudMatrix 384 review, 2026-12-18

This pass covers the last 15 fields flagged on December 18. It follows the [support equipment](catalog-review-2026-12-18.md) and [NVIDIA rack](nvidia-rack-review-2026-12-18.md) reviews. Only the Helios heat split changes the capacity calculation. The [catalog](../spec/catalog.json) keeps the publication date and review date separate. A recent review can still leave an estimate uncertain.

| One placement | Accelerators | IT load | Heat to liquid | Model budget (USD) |
| --- | ---: | ---: | ---: | ---: |
| Kyber NVL144 | 144 | 600 kW assumption | 100% assumption | $8.8M |
| Supermicro Helios | 72 | 235 kW AC | about 89% | $5.25M |
| GIGABYTE MI355X | 64 | up to 120 kW | 80% assumption | $2.4M |
| CloudMatrix 384 compute rack | 32 NPUs | 47 kW allocated | 70% assumption | $0.67M |

## Kyber

[NVIDIA’s 2026 architecture overview](https://developer.nvidia.com/blog/nvidia-vera-rubin-pod-seven-chips-five-rack-scale-systems-one-ai-supercomputer/) describes 144 GPUs in a standalone Kyber rack. NVL576 joins eight separate racks with 72 GPUs each. A placement represents one NVL144 rack.

The model retains the [600 kW ceiling from the 2025 demonstration](https://www.tomshardware.com/pc-components/gpus/nvidia-shows-off-rubin-ultra-with-600-000-watt-kyber-racks-and-infrastructure-coming-in-2027) as a planning assumption. [NVIDIA associates Kyber with 800 V DC](https://developer.nvidia.com/blog/nvidia-800-v-hvdc-architecture-will-power-the-next-generation-of-ai-factories/). [July reporting](https://www.tomshardware.com/pc-components/gpus/nvidias-kyber-rack-for-rubin-ultra-slips-to-2028) describes liquid cooling, but gives no whole-rack heat split. The 100% assumption can understate air demand. The budget uses the upper end of the [reported $7–8.8M NVL144 range](https://www.tomshardware.com/tech-industry/artificial-intelligence/price-of-nvidias-vera-rubin-nvl72-racks-skyrockets-to-as-much-as-usd8-8-million-apiece-but-server-makers-margins-will-be-tight-nvidia-is-moving-closer-to-shipping-entire-full-scale-systems). Delivery timing and final specifications remain uncertain.

## Helios

The simulator uses the MI455X version of [AMD Helios](https://www.amd.com/en/products/rackscale-solutions/helios.html). [Supermicro](https://www.supermicro.com/en/products/rack/srs-helios-orw1-m0) specifies a 235 kW AC budget and estimates 89% liquid capture under typical conditions. That gives 209.15 kW to liquid and **25.85 kW to air** per rack. With the [revised 14 kW switch rack](network-review-2026-12-18.md), three Helios racks and two switch racks need 105.55 kW of air cooling. A fourth switch rack brings the total to 133.55 kW, exceeding one 120 kW cooler.

The AC comparison spans 235–256 kW. [HPE](https://www.hpe.com/us/en/collaterals/collateral.a50014674enw.html) lists 256 kW at the AC input and 245 kW at the DC busbar. The previous [225–245 kW workload estimate](https://www.storagereview.com/news/amd-mi455x-and-helios-432gb-hbm4-72-gpu-racks-and-a-real-answer-to-vera-rubin) describes a different measurement. The budget is the midpoint of the [reported $5–5.5M estimate](https://www.trendforce.com/news/2026/07/21/news-amds-first-rack-scale-ai-system-helios-challenges-nvidia-with-hbm4-memory-edge-but-reportedly-comes-at-a-higher-price/).

The details and front view use 18 compute trays with four GPUs and one CPU each, six scale-up switch trays and eight 74 kW power shelves. Shelf ratings describe installed capacity. The simulator uses the rack input budget for demand. The drawing remains schematic. From December 19, new placements of the 1.2 m wide rack occupy two grid cells. Older layouts keep their original single-cell footprint.

## MI355X

[GIGABYTE’s GIGAPOD](https://www.gigabyte.com/Enterprise/GIGAPOD-Rack-Scale/AI-DLC-Rack_AMD-Instinct-MI355X) contains eight [G4L3 servers](https://www.gigabyte.com/us/Enterprise/GPU-Server/G4L3-ZX1-LAT4) with eight GPUs each. Both CPUs and GPUs use cold plates. At 120 kW, an assumed 80% split sends 96 kW to liquid. The 100 kW in-rack CDU rating at a 5°C approach temperature is a capacity check only. The teaching model still requires hall-side cooling.

[Epoch AI](https://epoch.ai/data/ai-chip-sales-documentation/methodology) cites $25,000–30,000 per accelerator. At the midpoint, 64 GPUs account for $1.76M. The $2.4M budget leaves $640,000 for other hardware, or $80,000 per server. This residual is an assumption. The chip price alone cannot establish a rack price.

## CloudMatrix 384

[Huawei’s Atlas 900 A3 specifications](https://e.huawei.com/cn/products/computing/ascend/atlas-900-a3-superpod) identify 12 liquid-cooled compute racks and four air-cooled bus racks. The [system paper](https://arxiv.org/abs/2506.12708) identifies 384 Ascend 910C NPUs. One placement represents 32 NPUs and includes a share of the four bus racks. The simulator counts NPUs in its GPU total.

The model divides the [reported 559 kW system load](https://www.tomshardware.com/tech-industry/artificial-intelligence/huaweis-new-ai-cloudmatrix-cluster-beats-nvidias-gb200-by-brute-force-uses-4x-the-power) and [reported $8M system price](https://www.trendforce.com/news/2025/07/21/news-huawei-to-unveil-cloudmatrix-384-rumored-to-deliver-2x-nvidia-gb200-nvl72-throughput/) by 12. Rounding to 47 kW and $0.67M gives 564 kW and $8.04M over 12 placements. The power estimate already includes networking and storage. The simulator separately charges for any additional equipment placed on the grid. Huawei specifies cooling methods, but the fraction of cabinets using liquid cooling does not determine the fraction of heat removed. The model retains 70% as an assumption.
