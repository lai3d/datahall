# Cooling, power distribution and storage review, 2026-12-18

The first [field check](../web/scripts/catalog-freshness.ts) flagged 42 overdue fields. This review covers 11 of them in [the catalog](../spec/catalog.json). The simulation inputs stay the same. All four prices are teaching budgets in USD. The prices do not represent vendor quotes.

## CDU

[Vertiv CoolChip SL-80005, page 2](https://www.vertiv.com/globalassets/shared/vertiv-coolchip-cdu-family-data-sheet-sl-80005.pdf) lists 600, 1,350 and 2,300 kW at a 4°C approach temperature. The corresponding nominal inputs are 9, 20.5 and 47.8 kW. The model picks **800 kW** within that family range. Scaling the smallest unit gives **12 kW** of overhead (800 × 9 / 600). The ratio varies by model and describes the whole unit.

The **$350,000** allowance is per simulated CDU. [DC Market Insights](https://www.dcmarketinsights.com/news/liquid-cooling-adds-about-us800k-per-mw-of-ai-load-schneider-doubles-its-italian-cdu-output-in-january) estimates about $356,000 of CDU hardware per MW of IT load. The number of CDUs needed depends on the heat split, utilization and redundancy, so the study supplies context only.

## In-row cooling

One placement represents **two units**. [Vertiv CR050, page 8](https://www.vertiv.com/globalassets/products/thermal-management/in-row-cooling/liebert-crv-11-50-kw-brochure-english.pdf) delivers 57.9 kW of net sensible cooling under the specified test conditions. [Schneider ACRC600](https://www.se.com/us/en/product/ACRC600/inrow-rc-600mm-chilled-water-200240v-50-60hz/) advertises up to 70 kW. These ratings use different conditions. The model assumes 60 kW each, or **120 kW** total. Its **9 kW** overhead allowance exceeds two 3.3 kW Schneider inputs by 2.4 kW.

[CDW item 6340443](https://www.cdw.com/product/apc-by-schneider-electric-inrow-rc-600mm-chilled-water-200-240v-50-60hz/6340443) showed $28,179.99 discounted and $43,775 list for one ACRC600. Doubling both gives about $56,360–87,550 per pair. The **$80,000** budget falls inside that interval. Both endpoints come from one listing.

## RPP

[Hyper](https://hyper.com/our-products/remote-power-panels-rpp/) lists a 1,200 A high-density panel. For a balanced three-phase load, assume 415 V line to line and a power factor of 0.95. The [three-phase conversion](https://www.se.com/us/en/faqs/FA101600/) gives √3 × 415 × 1,200 × 0.95 / 1,000 ≈ 819 kW. The simulator rounds this to **800 kW**. Actual panel sizing requires separate engineering review.

The **$250,000** allowance covers the model's simplified distribution system, including upstream equipment. A standalone panel price would cover a different scope.

## Storage

[Everpure FlashBlade//E, page 3](https://www.everpuredata.com/content/dam/pdf/en/datasheets/ds-pure-storage-flashblade-e.pdf) specifies 2.5 kW nominal per fully populated 5U chassis and 310 W per 1U XFM. Seven chassis plus two modules occupy 37U and total 18.12 kW. The model rounds to **18 kW** and assigns all heat to air as an assumption.

The **$600,000** budget is for a generic rack. The FlashBlade configuration is a power reference only. [Pure Storage's launch pricing](https://www.everpuredata.com/company/newsroom/press-releases/march-1-2023.html) was per GB with three years of service. DataHall does not specify storage capacity or a service term, so that offer cannot establish a rack price.
