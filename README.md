# GPU Data Hall Builder

A simulator for laying out an AI data hall around the latest AI GPU racks: NVIDIA GB200/GB300 NVL72, Vera Rubin NVL72 and Vera Rubin Ultra NVL144 (Kyber), AMD Helios and MI355X, and Huawei CloudMatrix 384. Place racks, power panels, coolant units and network switches on a grid. See whether power distribution, cooling, network ports and utility capacity can carry the load. Then export the hall as OpenUSD.

**Live demo:** https://datahall.qfc.network ([中文界面](https://datahall.qfc.network/?lang=zh))

[Watch the 15-second repair (GIF)](docs/images/datahall.gif) · [Download the MP4](docs/images/datahall.mp4) · [Try the same hall](https://datahall.qfc.network/?lang=en#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3)

The live demo uses [Vercel Web Analytics](https://vercel.com/docs/analytics) for aggregate page views. It counts successful in-app link copies, new nonempty share previews and page reloads separately. Analytics sets no cookies and strips the query and layout hash from reported URLs.

![A Vera Rubin NVL72 row powered on, with coolant and power links drawn to the CDUs and RPPs](docs/images/web.png)

> Power and price figures are rough estimates from public reports and supply chain sources, not NVIDIA or AMD specifications. Use them for learning, not engineering design.
>
> This is an independent project. It is not affiliated with, endorsed by or sponsored by NVIDIA or AMD. NVIDIA, GB200, GB300, Vera Rubin, Kyber, Omniverse and SimReady are trademarks of NVIDIA Corporation; AMD, Instinct, Helios and EPYC are trademarks of Advanced Micro Devices, Inc. They are used here only to describe the equipment being simulated.

## Features

The builder (utility feed, devices, capacity check, device details) is always on screen; everything else is grouped under three tabs: **Learn**, **Design** and **Drill**.


- **Capacity model.** Five constraints must all hold before the hall can power on: power distribution (RPP), liquid cooling (CDU), air cooling (in-row coolers), back-end network ports and utility power. A simplified PUE estimate is shown alongside.
- **Per-device checks.** Each rack is fed by its nearest CDU and RPP. An overloaded supply blocks power-on even when hall totals are fine. Overloaded supplies and unconnected devices are marked red in 3D.
- **OpenUSD export and import.** The export is Z-up, in meters, and uses instanceable equipment that references catalog prototypes. Parameters are defined by a codeless applied API schema (`dchall:` namespace). The page can re-import its own `.usda` files, including files re-saved by usdview or Omniverse.
- **Manual supply assignment.** Racks connect to the nearest CDU and RPP by default. You can pick a different one per rack, or select a CDU or RPP and click the racks it should feed. The choice is kept in USD, layout.json and share links.
- **Growth plan.** Put devices into deployment phases. View the hall as of each phase, check cumulative capacity and estimate how many more racks fit before power, cooling or ports run out. For Quantum-X800, Design and the HTML report compare IB racks needed with racks in place and list switches missing slots by model, plane and role. A hall can pass the port check and still need more switch slots.
- **A/B power chain.** Under Drill, compare both paths with running A or B alone. Follow demand and spare kW through the shared utility, transformers, switchgear, UPS, PDUs and RPPs. Expand the RPP list to trace each rack. Blank stage capacities follow the utility rating as a teaching assumption. Try reducing one UPS to see which transfer direction fails. This exercise uses the current phase and equipment failures and leaves the basic power-on check, layout and exports unchanged.
- **Liquid cooling loops.** Under Drill, change supply temperatures, return limits and available flow on the facility and equipment sides. Follow the diagram from rack cold plates through the active CDUs to the facility plant. It highlights flow limits, temperature conflicts and individual CDU overloads. The exercise follows device failures and phase selection without changing the basic power-on check.
- **Failure drill.** In the GB200 preset, open Drill and fail CDU R06_C06. Follow 743.75 kW of heat to R06_C05, which now needs to remove 850 kW against an 800 kW limit. Try taking that unit offline too, step back, or restore equipment. The optional cascade assumes newly overloaded CDUs or RPPs go offline together at each step. It does not predict trip times. The separate N+1 check always starts with the planned equipment in this phase.
- **Guided tutorial.** First-time visitors can build a small GB200 hall step by step and learn why it cannot power on until power distribution, cooling and networking are added.
- **Editing.** Drag a device to move it, place a whole row with two clicks, and undo or redo any change (⌘Z / Ctrl+Z, ⇧⌘Z / Ctrl+Y). Delete removes the selected device.
- **Detailed racks without vendor files.** Each device type has its own drawn front: compute and NVLink switch trays and power shelves on NVL72, blades on Kyber, switch ports on the IB rack, drive bays, doors with a display or breakers. Status lights and light bars glow in the rack's family color once the hall is on. To see NVIDIA's own SimReady models of a GB300 rack and a Vertiv CDU, `tools/dsx_overlay.py` swaps them into an exported hall on your own machine ([docs/dsx-assets.md](docs/dsx-assets.md)); their license does not allow putting them on the website.
- **[Walk the aisles](docs/aisle-inspection.md).** Open Drill on desktop to visit the hall at eye level. Follow a GPU rack to its CDU or power panel, then inspect what changed after a failure. Press Esc to return to the same view.
- **[Inspect a rack in 3D](docs/rack-inspector.md).** Select equipment with documented parts and open the close-up in its details. Pull out a tray, rotate it and compare its GPUs, power supplies or logical ports with the rack total. The model illustrates the catalog counts. It leaves the hall and exports unchanged.
- **Load you can see.** CDUs and power panels carry a load meter that turns amber near capacity and red when overloaded, and power and coolant flow along the links once the hall is on.
- **Explained assumptions.** "How the model works" explains every check, the PUE formula and its coefficients, what the estimates leave out, and where each device figure comes from.
- **Annual energy.** Enter an electricity price and an average load to see yearly IT and facility energy, the annual PUE and the electricity bill.
- **Ownership estimate.** A deliberately simplified three- or five-year total: hardware, electricity and an optional maintenance assumption, with a band showing how it moves when the price, the average load and the cooling and loss coefficients change. It leaves out the building, the power and cooling plant, networking beyond the racks, staff and the cost of money.
- **[Concurrent job placement](docs/workload-planning.md).** Check how many jobs fit in the viewed phase, see the GPU or NPU positions assigned to a job and preview a new hall with enough racks and support equipment. [Compare hourly snapshots and peaks](docs/workload-trace.md) from public job data or a local counts file.
- **[Custom equipment assumptions](docs/equipment-assumptions.md).** In Design, open the expert comparison to try per-device power, cooling, GPU and port counts, distribution ratings or prices. Check the current phase against the catalog, including overloaded individual CDUs and power panels, without changing saved layouts or exports.
- **Scenarios.** Four short lessons on the same model: why a row of racks cannot power on, the same feed with a newer rack, why one more CDU is not N+1, and a growth plan that fails in phase two. Each ends with what the numbers mean.
- **Plan from a budget.** Under Design, enter the hardware budget in millions of USD, select 2, 5 or 10 MW and set the number of occupied cells allowed on the shared 16 × 10 grid. Compare GB300 and Vera Rubin before replacing your draft. The budget covers GPU racks, IB racks sized by port count, CDUs, power panels and in-row cooling. The three-year estimate adds electricity and maintenance using the inputs below the planner. Each column shows what one more GPU rack would require. Choose **Use layout** to load the hall with its supply assignments. You can undo the change.
- **Test power and price assumptions.** After comparing layouts, expand **How rack power and price affect the plan**. Pick a rack and vary its power, price or both. Each column sizes a fresh hall at the same budget, feed and cell limit. The middle column uses catalog values, which can coincide with an endpoint. The endpoints can represent different configurations. Compare the GPU counts alongside total costs because a smaller hall can cost less even at higher unit prices. Kyber and DGX B200 have price ranges only. The analysis links to the catalog sources and leaves the editor unchanged.
- **Start from a goal.** Pick a rack type, a GPU count, a utility feed and optionally N+1, and get a hall that passes every check, with a note on what stopped it short of the goal.
- **Repair suggestions.** When the hall cannot power on, it proposes the fewest support units to add, a bigger utility feed or racks to remove, and applies the fix in one click.
- **Back-end fabric.** For GB300 and Vera Rubin racks, the leaf and spine switches of a Quantum-X800 InfiniBand fat tree (rail-optimized or plain, with a choice of oversubscription), how many IB racks they fill against how many are placed, and a cable bill by class, active copper or single-mode optics, from the rack positions. The power-on check counts one port per GPU; a non-blocking fabric uses about three. Racks NVIDIA connects with Quantum-2 or Ethernet are named and left out.
- **Spectrum-X Ethernet.** Choose Spectrum-X in Design for GB300 at 400G or Vera Rubin at 800G. Both have two planes of four rails. The planner assigns SN5610 and SN6600 racks separately and flags shortages by speed. At 1:1 with rail optimization the switch and link counts match NVIDIA’s reference tables for three GB300 sizes and nine Vera Rubin sizes. Sources and assumptions are in [docs/spectrum-x-review-2026-12-19.md](docs/spectrum-x-review-2026-12-19.md).
- **[Compare Arista and Cisco Ethernet switches](docs/ethernet-comparison.md).** Compare switch counts, logical links, free ports and chassis space for a rack type in the current phase or a single-rack example. GB300 and MI355X use 400G endpoints, Vera Rubin and Helios use 800G. The table identifies the vendor sources and the assumptions on the compute side. It leaves the installed network and power-on checks unchanged.
- **Hands-on lab export.** One plane of a Spectrum-X plan exports as an NVIDIA DSX Air topology (`datahall-air.json`): every switch as a Cumulus Linux virtual switch, a few hosts per rack and the NVUE commands for each switch, applied at boot or left as an answer key. The lab is scaled down for practice. The [GB300 and Vera Rubin examples](samples/dsx-air/) include downloadable JSON, an offline check and a first-import checklist. Live import is pending.
- **[Practice lab in the browser](https://datahall.qfc.network/?lang=en&lab).** Open [First network checks](https://datahall.qfc.network/?lang=en&lab=first-checks) to see why a ping can succeed even after the two-rack GB300 network loses a path. Run `traceroute leaf02` before and after the cut to compare the observed hops with the routing table. After recovery, **Copy first checks summary** includes both checks and marks any skipped traces. Choose **Start dual uplink outage drill** to keep working on the same network with your terminal history intact. In the [drill](https://datahall.qfc.network/?lang=en&lab=dual-uplink), restore the links one by one to see when ping returns and when the network regains a backup path. After recovery, **Copy drill summary** shares the five stages and a link to repeat the drill. If either guide cannot start, [check the affected paths](samples/dsx-air/#when-a-guide-cannot-start). For a missing route, check the originating leaf’s loopback and BGP table, then follow the candidate AS paths through both spines. In [Restore both ECMP paths](https://datahall.qfc.network/?lang=en&lab=ecmp), two BGP paths arrive but only one next hop is installed. Select **Preview ECMP repair** to [compare routes](samples/dsx-air/#two-bgp-paths-and-one-next-hop) before applying the selected switch’s changes. After verification, **Copy ECMP repair summary** includes both readings, each switch’s AS check and the original exercise link. **Copy guide link** shares just the starting link. Try the [optional network quiz](samples/dsx-air/#network-quiz) to interpret BGP, route and ping results from a separate example. Choose **Compare other goals** to browse the available exercises without resetting your work. Try the [random fault challenge](https://datahall.qfc.network/?lang=en&lab=challenge) to diagnose a failed ping before seeing the cause. Use **Copy case link** to give everyone the same starting fault, or try [case 18](https://datahall.qfc.network/?lang=en&lab=case-v1-18). After a successful repair, **Copy debrief** includes the cause and verification results. Numbered links replay the same case. Blind challenge summaries include your prediction if given and a link that draws a random round. Try [four mixed rounds](https://datahall.qfc.network/?lang=en&lab=mixed) to practice each route and spine fault once. Retry just the incorrect and skipped diagnoses, then use **Copy set summary** to share both scores and the verified repairs. In the [route challenge](https://datahall.qfc.network/?lang=en&lab=route-challenge), BGP is up but ping fails. Check both routing tables to find which direction is missing. Try the [Waiting for peer challenge](https://datahall.qfc.network/?lang=en&lab=peer-challenge) to diagnose a spine fault before the lab explains it. Compare the guided exercises for [a missing spine neighbor](https://datahall.qfc.network/?lang=en&lab=missing-peer) and [a missing local AS](https://datahall.qfc.network/?lang=en&lab=missing-local-as). Other exercises cover [a disabled uplink](https://datahall.qfc.network/?lang=en&lab=disabled-uplink), [a failed BGP session](https://datahall.qfc.network/?lang=en&lab=as-mismatch), [a missing return route](https://datahall.qfc.network/?lang=en&lab=missing-route) and [a missing forward route](https://datahall.qfc.network/?lang=en&lab=forward-route). In the [EVPN exercise](https://datahall.qfc.network/?lang=en&lab=evpn), two hosts share a subnet across a VXLAN tunnel and the ping between them fails until both leaves agree on the VNI. The [routed EVPN exercise](https://datahall.qfc.network/?lang=en&lab=evpn-l3) puts them in separate subnets and routes between them in a tenant VRF with EVPN symmetric routing. In the [RoCE exercise](https://datahall.qfc.network/?lang=en&lab=roce), find the one switch that is not in lossless mode and the uplink left out of adaptive routing. Stage edits with `nv set` and `nv unset`, review `nv config diff` and run `nv config apply` on each switch. Check routes, disconnect links and try `ping` or `traceroute`. [Try the exercises](samples/dsx-air/#practice-without-an-account) without an account. For your own Spectrum-X plane, open the lab under Design. This teaching model supports a [subset of NVUE](docs/spectrum-x-review-2026-12-19.md#practice-lab-in-the-browser). Reopen the same lab to resume your session until you reload the page.
- **Network export.** For GB300 and Vera Rubin halls, `layout.json` and OpenUSD include all planned planes, switch slots, parallel link counts and cable totals by class across all phases. The files identify unplaced switches by an empty rack name and slot zero. Importing USD restores the network options and recalculates wiring from the accepted equipment. Temporary faults stay in the drill.
- **3D leaf–spine links.** In Design, choose a network plane to see the wiring between installed, online switch racks. A purple line groups the parallel links between two switch slots. Dense planes show one leaf at a time. In Drill, follow the selected switch and try losing a cable. Amber marks a bundle with fewer links. When its last link goes down the line disappears. Under **Check for congestion**, [follow the busiest direction](docs/fabric-traffic.md#find-the-switches-in-3d) to see one bundle, its direction arrows and the two switch slots. A red bundle means demand in that direction exceeds the capacity of its live links.
- **Back-end network failure drill.** In Drill, try one GB300 rack and three IB racks with the default rail settings. Losing one of 18 parallel uplinks leaves all 72 NICs connected. Losing the sole spine splits them into four groups of 18. N+1 checks whether every NIC stays reachable after any single loss in each component class. Planes are independent and throughput can still drop. If switches lack slots or a switch rack has failed, use the complete-plan option to explore a hypothetical installation.
- **[Check for congestion](docs/fabric-traffic.md).** Compare demand with live link capacity before and after a fault on Quantum-X800 or Spectrum-X. Choose which peers receive traffic and vary the send rate per NIC. A 1:1 rail with 17 of its 18 uplinks left can keep every endpoint connected while carrying only 94% of the original cross-leaf demand at whole-percent settings.
- **[Front-end and storage networks](docs/service-networks.md).** In Drill, compare per-rack demand with access links, shared gateway capacity and the storage racks in this phase. See the shortfall from one link loss and try the extra links needed at each end. These are editable assumptions independent of back-end ports and power checks.
- **Local design library.** Under Design, name a hall and choose **Save new**. **Save current as next version** adds the editor layout to the selected design. Open an earlier version to edit it or duplicate it as a separate design. Compare two saved designs without replacing the draft or pin. Versions include the utility feed, phases, manual assignments and network settings. They stay in this browser and are lost if you clear site data. Keep a share link or USD export for layouts you need elsewhere.
- **Compare designs.** Pin a hall, change it, and see what moved: GPUs, power, PUE, hardware, energy and cost, whether it powers on and how redundant it is. Swap to edit the pinned one, or paste someone's share link to compare with their hall. The table shows the network settings when they differ.
- **Rack comparison.** For the current utility feed, how many racks of each type fit with just enough support equipment, their GPUs, floor space, PUE and price. The HUD puts the IT load in everyday terms (DGX Sparks, US homes).
- **Works on phones.** The panel folds away to give the 3D view the screen, and a bar on the 3D view shows what a tap will do.
- **Share links.** Shared layouts open in an editable preview with the same oversubscription and rail optimization. Older links use 1:1 with rail optimization. Changes update the URL hash and leave the local draft untouched. Choose “Back to my design” to resume your draft or “Save as my design” to keep the preview. If this replaces a draft, the app asks first and you can undo the replacement before reloading. “Save image” downloads the 3D view as a PNG.
- **Architecture report.** One click writes a self-contained HTML report of the current hall: the 3D view, a bill of materials, GPU count, loads, PUE, floor space, hardware and annual energy estimates, bottlenecks, redundancy findings, the assumptions behind the model, the catalog and model versions, and the share link. No server, and it prints to PDF.
- **English and Simplified Chinese UI.**
- **Unity app (macOS, paused).** It reads the same layout through `layout.json` plus glTF models converted from USD.

## Embed a hall in an article

In **Share**, choose **Copy embed code** and paste the iframe into your article’s HTML. It includes the current layout and interface language. The caption summarizes the equipment, GPU count and estimated IT load across all phases. Readers can drag to orbit or use the arrow keys, then zoom with + and −. The mouse wheel scrolls the article.

[Preview the GB200 example](https://datahall.qfc.network/?embed) or add `?embed` before the `#layout=` fragment of a share link. Use `?embed&lang=zh` for a Chinese caption. The view is read-only, skips editor analytics and never reads or saves the reader’s draft. With no layout it shows the GB200 example.

```html
<iframe src="https://datahall.qfc.network/?embed" title="3D GPU data hall"
  loading="lazy" style="display:block;width:100%;height:auto;aspect-ratio:16/9;border:0"></iframe>
```

## Examples

Ready-made halls you can open in the live demo, layout and all. The full set, with the numbers behind each one, is in [docs/examples.md](docs/examples.md).

- **[Small teaching hall](https://datahall.qfc.network/#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:4.5-5.5,ib:6.5-7.5,rpp:8.5-9.5,crah:10.5-11.5).** Eight GB200 racks with just enough power, cooling and network on a 2 MW feed.
- **[A 5 MW Vera Rubin hall](https://datahall.qfc.network/#layout=1,5,vr200:0.2-1.2-2.2-3.2-4.2-5.2-6.2-7.2-8.2-9.2-10.2-11.2-12.2-13.2-14.2-15.2-5.6-6.6-7.6-8.6-9.6-10.6,rpp:1.1-11.6-13.1-7.1-4.1-10.1-8.5,cdu:2.1-10.5-14.1-9.1-5.1-6.5,ib:1.3-13.3-7.5-6.1-9.3-9.7,crah:3.1-8.7-11.3).** A 5 MW feed runs 22 MaxQ racks with both liquid and air cooling.
- **[A hall that cannot power on](https://datahall.qfc.network/#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3).** Racks and nothing else, so the panel can say what is short and offer to fix it.

### A/B exercise assumptions

The [Uptime Institute explanation of 2N](https://journal.uptimeinstitute.com/survey-findings-link-higher-redundancy-to-lower-outage-risk/) describes two independent systems that can each handle the full demand. DataHall tests capacity **downstream of one shared utility**. It assumes independent downstream equipment and dual inputs at each rack. A pass covers that scenario only. It cannot establish site independence, transfer timing, UPS runtime or cooling redundancy.

The exercise alternates placed RPPs between A and B in phase, row and column order. Failed RPPs retain their slots. A rack uses its assigned RPP on that path if available, otherwise the nearest working RPP on that path. Two connected paths split the load equally. A single connected path takes all demand. Utility, transformers and switchgear include facility overhead. UPS, PDUs and RPPs carry IT demand. Each path must meet every stage rating and every individual panel limit.

In the 2 MW GB200 example each path carries 514 kW of IT demand. Take A offline and B needs 1,028 kW from an 800 kW RPP, leaving a 228 kW shortfall. The N+1 example has three RPPs. It can tolerate any one unit failing, but the path with a single panel cannot carry the entire hall alone.

### Liquid cooling exercise assumptions

The [ASHRAE description of liquid cooling](https://handbook.ashrae.org/Handbooks/A23/IP/A23_Ch20/a23_ch20_ip.aspx) separates the equipment circuit from the facility water circuit at the CDU. The exercise models both as water with a density of 1 kg/L and a [specific heat of 4.18 kJ/(kg·K)](https://engineering.purdue.edu/ME200/files/homework/HW32/ME200-Spring2020-HW32-web.html). Each loop can carry about **4.18 × flow (L/s) × temperature rise (°C)** in kW. Flow is an adjustable whole-hall maximum. Required flow assumes the largest permitted temperature rise.

The example starts with 20–30°C and 30 L/s on the facility side and 26–36°C and 25 L/s on the equipment side. These are illustrative settings. For this exercise we assume a minimum 4°C separation at both ends of a counterflow exchanger. The [CDU catalog review](docs/catalog-review-2026-12-18.md) gives the context for the 4°C reference. If the equipment supply is too cold relative to the facility supply, the requested operating point is infeasible. The facility return can rise only to the lower of its own limit and the equipment return limit minus 4°C.

The same heat crosses both loops. The removable load is the smallest of the two loop capacities and the heat each active CDU can accept from its assigned racks, summed across CDUs. The 2 MW GB200 example needs 850 kW of liquid cooling. Reducing equipment flow to 10 L/s with a 10°C rise limits removal to 418 kW. This steady-state estimate omits pump heat, pressure loss, plant capacity, condensation and transient behavior. It cannot establish safe equipment operating limits.

## Tech stack

| Area | Stack |
| --- | --- |
| Web app | TypeScript 7 (strict), Vite 8, React 19 for the panel, three.js 0.186 for the 3D view (plain three.js, no React bindings) |
| Web tests | vitest for the pure logic, ajv (layout.json schema), Khronos glTF-Validator, Playwright browser smoke tests |
| Hosting | Vercel (production from `main`, preview per pull request), Vercel Web Analytics |
| Provenance | Exported `.usda`, `layout.json` and the architecture report name the catalog data version and the capacity model version behind their figures |
| Data formats | OpenUSD `.usda` with a codeless applied API schema (`dchall:`), `layout.json` (JSON Schema 2020-12), share links in the URL hash |
| USD tooling | Python with `usd-core` 26.8 (OpenUSD), `usdGenSchema`, NVIDIA SimReady Foundation / OAV rules for the audit |
| Unity app | Unity 6000.6 (URP), glTFast, a small Objective-C plugin for the macOS file dialog and drag and drop |
| CI | GitHub Actions: type check, vitest, build, schema freshness, USD validation, Python tests |
| Repo | Git LFS for binary assets |

## Repository layout

| Path | Contents |
| --- | --- |
| `web/` | Web app (TypeScript, Vite, three.js). Deployed to Vercel from `main`. |
| `spec/` | `catalog.json` (the single source of device data), `layout.schema.json`, shared capacity test cases |
| `schema/` | Codeless USD schema plugin (`schema.usda` plus generated files) |
| `samples/datahall.usda` | Reference export, also the golden file for export tests |
| `tools/` | USD validation, schema generation, SimReady audit, USD → Unity converter, Unity build scripts |
| `unity/` | Unity 6 (URP) macOS app |
| `docs/` | Example hall gallery, [launch kit](docs/launch-copy.md), SimReady audit report, Unity approach comparison |

Binary assets (glb, png, native plugins) are stored with Git LFS. Install it before cloning:

```bash
brew install git-lfs && git lfs install
```

## Web app

```bash
cd web
npm install
npm run dev        # dev server
npm run typecheck  # tsc, type check only
npm test           # vitest
npm run build      # output in web/dist (relative base, deployable under any path)
```

Pull requests get a Vercel preview deployment. Merging to `main` publishes production.

## USD tooling

```bash
python3 -m venv .venv && .venv/bin/pip install usd-core jinja2
.venv/bin/python tools/validate_usd.py samples/datahall.usda   # schema-based validation
.venv/bin/python -m unittest discover -s tools                 # Python tests
tools/gen_schema.sh                                            # after editing schema/schema.usda
export PXR_PLUGINPATH_NAME=$PWD/schema                         # let usdview / Omniverse see the schema
```

`tools/simready_setup.sh` and `tools/simready_audit.py` check exports against NVIDIA SimReady Foundation rules. They need `uv`. Results are in [docs/simready-audit.md](docs/simready-audit.md).

## Unity app (macOS)

Needs Unity 6000.6.1f1. Development is paused while the web app is the focus.

```bash
tools/unity_sync.sh     # import device models and the default layout
tools/unity_test.sh     # EditMode tests
tools/unity_build.sh    # build build/DataHall.app and run a smoke test
build/DataHall.app/Contents/MacOS/* -layout path/to/layout.json
```

Use "Export for Unity" in the web app to produce `layout.json`, or convert a `.usda` file with `tools/usd_to_unity.py`.

## CI

GitHub Actions runs on pushes to `main` and on pull requests:

- **web job:** type check, vitest and the production build
- **usd-tools job:** schema freshness, sample validation and the Python tests

The separate [Catalog freshness workflow](.github/workflows/catalog-freshness.yml) runs every Monday at 02:17 UTC or manually from Actions. Its summary lists each device field and cable reach overdue for review. To reproduce it, run `npm run catalog-check` in `web/`. The check exits 1 if any field was last checked over 90 days ago. For each field it uses the newest `checked` date among sources that list the field in `supports`. Older publications and source host counts are informational.

Unity isn't built in CI.

## License

[MIT](LICENSE). The [hourly example](web/src/helios-uranus.csv) is derived from [SenseTime HeliosData](https://github.com/S-Lab-System-Group/HeliosData) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the [attribution and aggregation method](docs/workload-trace.md#source-and-reproduction).

## Contributing notes

Design decisions and conventions live in [CLAUDE.md](CLAUDE.md), written in Chinese. It covers the coordinate system, schema versioning, share-link format and data sourcing rules. When changing power or price figures in `spec/catalog.json`, cite the source in the item's note.
