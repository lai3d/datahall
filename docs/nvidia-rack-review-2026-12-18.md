# NVIDIA rack review, 2026-12-18

This review covers 16 fields in [the catalog](../spec/catalog.json). Each row is one placement. The simulator treats rack design power as an IT load for teaching. Actual draw varies with workload. Prices are USD budget estimates and the ranges reflect different configurations or listings.

| Rack | GPUs | IT load | Heat to liquid | Budget | Change |
| --- | ---: | ---: | ---: | ---: | --- |
| GB200 NVL72 | 72 | 125 kW | 85% | $3M | Clarified how the cooling split is rounded |
| GB300 NVL72 | 72 | 140 kW | 90% | $4.3M | Separated peak power and higher inference quotes |
| Vera Rubin NVL72 | 72 | 187 kW | 96% | $6M | Replaced the earlier 190 kW and 100% liquid assumptions |
| DGX B200 ×4 | 32 | 57 kW | 0% | $2.2M | Updated the $2M budget from two system listings |

## GB200 and GB300

[NVIDIA](https://www.nvidia.com/en-us/data-center/gb200-nvl72/) specifies 72 Blackwell GPUs. The [120 kW cooling requirement](https://developer.nvidia.com/blog/nvidia-contributes-nvidia-gb200-nvl72-designs-to-open-compute-project/) and [Vertiv’s 132 kW design ceiling](https://www.vertiv.com/en-emea/about/news-and-events/news-releases/vertiv-codevelops-with-nvidia-complete-power-and-cooling-blueprint-for--nvidia-gb200-nvl72-platform/) bracket the 125 kW planning assumption. [HPE](https://buy.hpe.com/us/en/compute/rack-scale-system/nvidia-nvl-system/nvidia-gb200-nvl72-by-hpe/p/1014890104) sends 115 kW to liquid and 17 kW to air. The resulting 87.1% rounds to 85% in five-point increments, as used in the tutorial.

For GB300, [Supermicro](https://www.supermicro.com/en/products/system/gpu/48u/srs-gb300-nvl72) lists 132 kW and [NVIDIA](https://docs.nvidia.com/reference-architectures/nvl72-ai-factory/components) gives up to 142 kW for 72 Blackwell Ultra GPUs. The model uses 140 kW. [Lenovo](https://lenovopress.lenovo.com/lp2357-lenovo-nvidia-gb300-nvl72-rack-scale-ai) gives a 90% liquid share, 135 kW TDP and peaks up to 155 kW. The steady planning range excludes that peak.

[Wolfe Research via Investing.com](https://ca.investing.com/news/stock-market-news/wolfe-lifts-nvidia-target-by-25-on-rackscale-growth-4429468) supplies both base budgets. [Tom’s Hardware](https://www.tomshardware.com/tech-industry/artificial-intelligence/price-of-nvidias-vera-rubin-nvl72-racks-skyrockets-to-as-much-as-usd8-8-million-apiece-but-server-makers-margins-will-be-tight-nvidia-is-moving-closer-to-shipping-entire-full-scale-systems) reports $2.8–3.4M for GB200 training racks and $6–6.5M for GB300 inference configurations. The GB300 range spans both the analyst estimate and those higher quotes.

## Vera Rubin NVL72

[NVIDIA](https://www.nvidia.com/en-us/data-center/vera-rubin-nvl72/) lists 72 Rubin GPUs. [NVIDIA’s platform overview](https://developer.nvidia.com/blog/nvidia-vera-rubin-pod-seven-chips-five-rack-scale-systems-one-ai-supercomputer/) describes a fully liquid-cooled option. The [DGX hardware guide](https://docs.nvidia.com/dgx/dgxvr-user-guide/hardware.html) also describes air-cooled power supplies. A fully liquid-cooled tray alone cannot establish the whole rack’s heat split.

The [Lenovo guide updated December 10](https://lenovopress.lenovo.com/lp2527-lenovo-nvidia-vera-rubin-nvl72) gives both rack TDP and heat capture for one configuration. Its MaxQ and MaxP limits of 187 and 227 kW replace the [January estimates](https://www.investing.com/news/stock-market-news/nvidias-vr200-nvl72-ai-server-brings-major-power-upgrades--kuo-93CH-4432521). At MaxQ the rack sends 179.52 kW to liquid and 7.48 kW to air. Older designs with little spare air cooling may now need another cooler.

The $6M midpoint uses the March report linked above. Its $5–7M quotes already include about $1M of storage. Placing a storage rack adds a separate purchase. In the [5 MW example](examples.md#a-5-mw-vera-rubin-hall), the planner fits 22 racks (1,584 GPUs), or 21 racks with N+1 redundancy.

## DGX B200

[NVIDIA’s high-density deployment](https://docs.nvidia.com/dgx-pdf/nvidia-dgx-superpod-data-center-best-practices-with-dgx-b200.pdf) places four air-cooled systems in 52U. [Each 10U system](https://docs.nvidia.com/dgx/dgxb200-user-guide/introduction-to-dgxb200.html) has eight GPUs and a maximum draw of 14.3 kW. The model rounds 57.2 kW to 57 kW per rack.

For part 920-24387-2561-000, [Gatewell USA](https://gatewellusa.com/ai-compute/p/nvidia-dgx-b200) listed $549,600 and [GPU World](https://gpuworld.ai/intl/hardware-part/nvidia-dgx-b200) listed $559,950 per system. Four units therefore list for $2,198,400–2,239,800. The model budgets $550,000 per unit. Confirm support and installation separately.
