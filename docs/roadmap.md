# Roadmap (December 2026 through Q1 2027)

[中文版](roadmap.zh.md) · Keep both versions in sync · Updated 2026-12-21

DataHall helps people understand how AI data halls work and explore early designs. The first priority is to make saving and sharing reliable. Then users can compare racks under the same budget, power and space constraints. The simulator provides educational estimates. Engineering designs need independent validation.

## Goal and measures

- **Teaching** — Within five minutes, a first-time visitor can explain why a hall cannot power on, fix it and see how a failure affects capacity.
- **Planning** — Users can recover their original design, compare two layouts and explain whether budget, power or space limits the GPU count.
- **Measures** — Track visits, tutorial completions (`/tutorial-done`) and scenario completions (`/scenario-<id>-done`) in Vercel Web Analytics. Virtual page views count successful in-app link copies (`/share-copy`), new nonempty previews (`/shared`) and page reloads (`/reload`) separately. These counts cannot identify unique recipients. Earlier `/shared` counts included reloads, so avoid comparing the two periods directly. Keep layouts, budgets and imported file contents out of analytics.

## Now (launch preparation)

Record a demo, verify the launch copy against the current model, select launch channels and review available traffic evidence for a third interface language.

**Catalog maintenance** — All 42 fields flagged on December 18 and the next 26 due for review have been checked. Projections for December 21 and 28 show zero overdue fields. The [weekly check](../.github/workflows/catalog-freshness.yml) flags fields after 90 days. Review the underlying sources before updating their dates.

## Later (directions)

- Mobile diagnostics (on hold). Let users tap the status bar to see what blocks power-on, how much capacity is missing and which fixes they can apply in one tap. Let them power on after the repair.
- Defer other vendors’ Ethernet, front-end and storage networks, congestion and user-editable device parameters. Revisit more detailed 3D models and immersive experiences as teaching or demonstration needs arise.
- A third UI language (Japanese or Korean), decided by where visitors come from.
- USD: maintain compatibility only; no usdc or real SimReady assets unless someone on the Omniverse side wants to integrate.
- Unity app stays paused (see `docs/unity-options.md`) unless an on-site showcase or VR need appears. When work resumes, import the missing Helios, MI355X and CloudMatrix 384 prefab variants and run the equipment library tests.
- Accounts, cloud saves and collaboration stay off the list until share links, local snapshots and exports show a real limitation.

## Shipped

Dates are when the work merged to main. P0–P4 in historical entries refer to groups in the [longer-term product proposal](product-roadmap-proposal.md).

**Teaching**
- ✅ [Copy an ECMP repair summary](https://datahall.qfc.network/?lang=en&lab=ecmp). Compare original and applied routes, ping and all four AS numbers with a clean restart link. The summary excludes terminal input and layouts and disappears if the applied checks fail (2026-12-21).
- ✅ [Preview an ECMP repair](https://datahall.qfc.network/?lang=en&lab=ecmp). Compare BGP path counts, installed next hops, ping and all four AS numbers before applying one switch’s staged edits. The preview preserves cable faults and drafts. Only applied changes count (2026-12-21).
- ✅ [Restore both ECMP paths](https://datahall.qfc.network/?lang=en&lab=ecmp). Start with one incorrect spine AS and compare the original and current routes. Verify all four AS numbers, both installed next hops and ping. The shared link opens the original fault (2026-12-20).
- ✅ [Two BGP paths and one next hop](../samples/dsx-air/#two-bgp-paths-and-one-next-hop). Both starter guides compare learned AS paths, interfaces and router IDs, explain best path selection and show why this model requires identical AS paths for ECMP. Read-only checks preserve drafts and staged edits (2026-12-20).
- ✅ [Trace a rejected AS path](../samples/dsx-air/#trace-a-rejected-as-path). Both starter guides show candidate paths through each spine, compare the applied leaf AS numbers with the plan and explain loop rejection. The terminal’s `advertised-to` list follows the simulator’s loop check (2026-12-20).
- ✅ [Trace a missing route advertisement](../samples/dsx-air/#when-a-guide-cannot-start). Both starter guides compare the originating leaf’s loopback and BGP table for missing forward and return routes. Distinguish a missing address, missing connected redistribution and a locally originated path. Checks preserve drafts and staged edits (2026-12-20).
- ✅ [Diagnose blocked network guides](../samples/dsx-air/#when-a-guide-cannot-start). Both guides identify disconnected cables, disabled ports, down BGP sessions and missing next hops. Check the return route if both next hops are present but ping fails. Diagnostics update after repairs and preserve drafts and staged changes (2026-12-20).
- ✅ [Continue to the dual uplink drill](../samples/dsx-air/#first-network-checks). After six steps, explore freely or start the drill on the recovered network. Each device keeps its terminal draft, history and staged settings. The share link follows the active guide (2026-12-20).
- ✅ [Copy first checks summary](../samples/dsx-air/#first-network-checks). Share BGP and ping before and after the cut, observed traces and next hops, the automatic recovery check and a fresh guide link. Skipped traces are labeled. Hall layouts and terminal contents stay private (2026-12-20).
- ✅ [Copy the dual uplink drill summary](../samples/dsx-air/#share-the-drill-results). Share all five recorded stages, a recovery explanation and a fresh drill link. The summary excludes hall layouts, terminal contents and quiz answers (2026-12-20).
- ✅ [Starter guide links](../samples/dsx-air/#share-a-starter-guide). Share [First network checks](https://datahall.qfc.network/?lang=en&lab=first-checks) or the [Dual uplink outage drill](https://datahall.qfc.network/?lang=en&lab=dual-uplink) from the first step. Only the language and guide name travel with the link. The header still resumes local work (2026-12-20).
- ✅ [Network quiz](../samples/dsx-air/#network-quiz). After the dual uplink drill, interpret BGP neighbors, the route and ping from a separate example. Submit for an explanation, try another state or return to the drill history with terminal drafts intact (2026-12-20).
- ✅ [Dual uplink outage drill](../samples/dsx-air/#dual-uplink-outage-drill). Disconnect and restore both leaf01 uplinks one at a time. Compare BGP neighbors, next hops and ping across five stages and verify the current state from the terminal (2026-12-19).
- ✅ [Compare paths before and after a cut](../samples/dsx-air/#first-network-checks). Optional traceroutes in the first network checks show each hop and its address alongside the installed next hops at probe time. The six steps also work without tracing (2026-12-19).
- ✅ [First network checks](../samples/dsx-air/#first-network-checks). Inspect BGP and ping on the starter fabric, disconnect one uplink, repeat the checks and restore it. The guide verifies the remaining path, accepts terminal or button probes and resumes after closing (2026-12-19).
- ✅ [Choose an exercise by learning goal](../samples/dsx-air/#choose-an-exercise). Compare the available groups without changing the current case or drafts. The menu keeps its keyboard controls and adapts to the available uplinks and hosts (2026-12-19).
- ✅ [Copy a mixed practice summary](../samples/dsx-air/#four-mixed-troubleshooting-rounds). After all repairs pass, copy diagnoses, faults, checks and scores for the original and follow-up sets separately from a single round. The link starts a new random set. The summary omits hall and terminal details (2026-12-19).
- ✅ [Retry missed diagnoses](https://datahall.qfc.network/?lang=en&lab=mixed). After four verified repairs, retry only incorrect and skipped diagnoses. Keep the original score visible, score the follow-up separately and compare both tables on completion (2026-12-19).
- ✅ [Four mixed troubleshooting rounds](https://datahall.qfc.network/?lang=en&lab=mixed). Practice both route faults, a missing spine neighbor and a missing spine local AS once each. Verify repairs before advancing, then review first diagnoses, accuracy, skips and repair results (2026-12-19).
- ✅ [Copy a blind debrief](../samples/dsx-air/#copy-a-blind-debrief). After a verified route or Waiting for peer repair, share the optional prediction, original fault, evidence and checks. The link explains the random draw. Custom planes omit device and address details (2026-12-19).
- ✅ [Forward or return route challenge](https://datahall.qfc.network/?lang=en&lab=route-challenge). With BGP established and ping failing, compare both routing tables, identify the missing direction and restore the advertisement. Review both prefixes and the ping evidence after repair (2026-12-19).
- ✅ [Waiting for peer challenge](https://datahall.qfc.network/?lang=en&lab=peer-challenge). Inspect both neighbors and AS numbers, diagnose the spine fault and repair it. Review the evidence after all spine sessions and ping recover. Restart repeats the fault and Next switches causes (2026-12-19).
- ✅ [Missing local AS on the spine](https://datahall.qfc.network/?lang=en&lab=missing-local-as). Compare `Waiting for peer` with `No local AS`, restore the planned AS number, preview every affected session and verify all spine sessions and ping (2026-12-19).
- ✅ [Missing neighbor on the spine](https://datahall.qfc.network/?lang=en&lab=missing-peer). Start with `Waiting for peer` on the leaf, inspect both neighbors and local AS numbers, restore the spine neighbor and verify BGP and ping (2026-12-19).
- ✅ [Disabled uplink port](https://datahall.qfc.network/?lang=en&lab=disabled-uplink). Compare administrative and operational states at both ends to distinguish a disabled port from a disconnected cable. Preview and apply the spine port change, then verify BGP and ping (2026-12-19).
- ✅ [Missing forward route](https://datahall.qfc.network/?lang=en&lab=forward-route). With BGP and the return route working, inspect the leaf’s forward route and the spine’s loopback, preview and restore connected redistribution on the spine, then verify ping (2026-12-19).
- ✅ [Check the forward path](../samples/dsx-air/#practice-without-an-account). When the session and return route are up but ping fails, use **How to read the output** to look up the planned spine /32 on the leaf and inspect the actual loopback on the spine (2026-12-19).
- ✅ [EVPN over VXLAN exercise](https://datahall.qfc.network/?lang=en&lab=evpn). Two hosts share a subnet through one layer-2 VNI on top of the BGP fabric. Configure access VLANs, the VNI mapping, the tunnel source and the EVPN address family, and inspect VNIs, the MAC table and EVPN routes. Five cases each break a different piece. The back-end itself stays routed. The overlay exists for practice only (2026-12-19).
- ✅ [EVPN symmetric routing exercise](https://datahall.qfc.network/?lang=en&lab=evpn-l3). The two hosts get subnets of their own behind SVI gateways, and the leaves route between them in the tenant VRF `RED` over the layer-3 VNI 4001. Inspect `nv show vrf`, the VRF's EVPN state, its routing table and type-5 routes. Five cases break the layer-3 VNI, the SVI's VRF, the gateway address or the spines' EVPN address family. Checked against Cumulus VX 5.12.1 (2026-12-20).
- ✅ [Trace a missing return route](../samples/dsx-air/#practice-without-an-account). When the session is established but the spine lacks a return route, compare the leaf loopback address with the planned /32 in the local BGP table to distinguish a missing address from an unadvertised route (2026-12-19).
- ✅ [Inspect a BGP session waiting for its peer](../samples/dsx-air/#practice-without-an-account). For `Waiting for peer`, check the matching spine port to distinguish a missing neighbor from a configured but idle session. Local AS checks remain available if the spine has no AS number (2026-12-19).
- ✅ [Inspect both BGP neighbors](../samples/dsx-air/#practice-without-an-account). For `Bad peer AS`, open **How to read the output** to check each endpoint’s port and compare observed and expected remote AS numbers. The first hint stays generic (2026-12-19).
- ✅ [Inspect both ends of a down link](../samples/dsx-air/#practice-without-an-account). For `Interface down`, open **How to read the output** and check each port. Compare `admin-status` and `oper-status` to distinguish a disabled port from a disconnected cable (2026-12-19).
- ✅ [Inspect applied local AS numbers from a hint](../samples/dsx-air/#practice-without-an-account). When an applied local AS differs from the plan, run `nv show router bgp` on either endpoint. The second hint shows the planned values. Both terminals retain their drafts and staged edits (2026-12-19).
- ✅ [RoCE and adaptive routing exercise](https://datahall.qfc.network/?lang=en&lab=roce). Apply and inspect the `roce-practice.txt` settings in the browser lab. Five cases each hide two settings off the plan in an otherwise working fabric: a lossy switch, RoCE off, adaptive routing off switch-wide or on one uplink. It checks settings only and models no RoCE traffic (2026-12-19).
- ✅ [Preview local AS mismatches](../samples/dsx-air/#practice-without-an-account). See the planned, current and projected local AS for either endpoint with a missing or incorrect value. The preview explains why a successful ping can still leave an exercise incomplete (2026-12-19).
- ✅ [Preview return routes and ping](../samples/dsx-air/#practice-without-an-account). Compare current and projected results for the exercise path, even when BGP sessions stay up. Only applied settings count toward the exercise (2026-12-19).
- ✅ [Preview BGP sessions](../samples/dsx-air/#practice-without-an-account). See which sessions would come up or go down if only the selected switch applied its edits. The preview lists both ports, respects disconnected cables and leaves history and grading unchanged (2026-12-19).
- ✅ [Review staged changes across switches](../samples/dsx-air/#practice-without-an-account). Compare additions and removals with the applied settings on each switch. The read-only overview excludes drafts and links back to each terminal for individual decisions (2026-12-19).
- ✅ [Return to unfinished work](../samples/dsx-air/#practice-without-an-account). **Resume work** lists drafts and staged changes by device above the terminal. Select a name to return to its terminal. The list keeps commands private (2026-12-19).
- ✅ [Terminal drafts per device](../samples/dsx-air/#practice-without-an-account). Switching devices, running checks and browsing history preserve unfinished input. Drafts stay out of links and debriefs and clear on restart, case change or close (2026-12-19).
- ✅ [Optional troubleshooting hints](https://datahall.qfc.network/?lang=en&lab=challenge). First identify the switch and fields to inspect, then interpret the current output. Hints start closed, omit repair commands and reset on restart or case change (2026-12-19).
- ✅ [Troubleshooting debrief](../samples/dsx-air/#random-fault-challenge). After a two-rack GB300 challenge passes, copy the original cause, four verification results and the case link in the current UI language. The text excludes commands, terminal history and personal hall details (2026-12-19).
- ✅ [Repeatable challenge links](https://datahall.qfc.network/?lang=en&lab=case-v1-18). The two-rack GB300 starter has 24 numbered cases. **Copy case link** shares only the language and case number. Everyone starts with the original fault and keeps their own hall (2026-12-19).
- ✅ [Random fault challenge](https://datahall.qfc.network/?lang=en&lab=challenge). Start with a failed ping on a randomly selected uplink. After the repair, review the cause and verify the neighbor, return route and round trip. Retry the case or draw a different fault (2026-12-19).
- ✅ [Link up, BGP down](https://datahall.qfc.network/?lang=en&lab=as-mismatch) and [BGP up, ping fails](https://datahall.qfc.network/?lang=en&lab=missing-route). Inspect the neighbor, return route and ping on the relevant switches. The repair check also verifies the planned local AS numbers (2026-12-19).
- ✅ [Switch configuration practice](../samples/dsx-air/#repair-a-missing-neighbor). Start with blank switches or repair a missing BGP neighbor. Stage, inspect and apply edits per switch. The repair check verifies the session and a ping round trip. Closing the lab discards changes (2026-12-19).
- ✅ 3D leaf–spine links. Design shows a Quantum-X800 plane with one line per bundle of parallel links. Drill follows the selected switch, marks degraded bundles and hides lost connections. Only installed switches in online racks appear (2026-12-18).
- ✅ InfiniBand failure drill. Take one switch or logical link offline in a Quantum-X800 plane. Compare attached NICs, largest connected group and surviving links. Check N+1 connectivity by component and distinguish installed equipment from a hypothetical complete plan. Power-on still counts available ports (2026-12-18).
- ✅ Step through equipment failures, trace CDU and RPP transfers and lost feeds, and compare capacity margins. Optionally take newly overloaded units offline together, step back or restore equipment. Drill history stays in memory (2026-12-18).
- ✅ Liquid cooling loops. Change supply temperatures, return limits and available flow on each side of the CDU. The diagram highlights flow limits, temperature conflicts and overloaded CDUs for the active deployment phase and failure drill (2026-12-18).
- ✅ A/B power chain in Drill. Follow demand and spare capacity from the shared utility to individual rack feeds. Change stage limits, take either path offline and check downstream 2N capacity independently of the existing N+1 test (2026-12-18).
- ✅ Capacity alerts while powered on. Desktop and mobile show shortfalls during drills and phase changes, keep power-off available and clear the alert on recovery (2026-12-18).
- ✅ Scenario conclusions and sharing follow the current hall after undo, redo and power changes. Only the first completion per attempt counts (2026-12-18).
- ✅ Guided tutorial: place 8 racks, see why they cannot power on, add the support, power on (2026-09-17).
- ✅ Scenario library: four short lessons with a goal, a starting hall, a completion condition and a conclusion (2026-09-18).
- ✅ Methodology dialog: the five checks, the per-device check, the PUE formula and its coefficients, prices and energy, the limits of the planning estimates, and every catalog note (2026-09-18).
- ✅ Rack comparison cards and a scale reference in the HUD (DGX Sparks, US homes) (2026-09-17).

**Planning**
- ✅ [DSX Air examples and offline checks](../samples/dsx-air/). Both labs have six switches. GB300 uses two hosts and 16 links, Vera Rubin three hosts and 20 links. Browser tests compare both downloads with the published JSON (2026-12-19).
- ✅ Vera Rubin Spectrum-X planning with eight air-cooled SN6600 switches per 800G rack. [Nine reference sizes](spectrum-x-review-2026-12-19.md#vera-rubin-on-spectrum-x) match NVIDIA’s switch and cable counts. GB300 and Vera Rubin keep separate slots and cable classes in mixed halls, growth phases and exports (2026-12-19).
- ✅ New AMD Helios racks occupy two adjacent cells. Placement, dragging, goal layouts, repairs and floor estimates respect both cells. Drafts, share links, USD and `layout.json` preserve the footprint. Older racks keep their single cell until replaced (2026-12-19).
- ✅ Spectrum-X Ethernet back-end. Choose Spectrum-X in Design to plan GB300 halls with 400G switches in their own four-switch racks. At 2, 4 and 8 racks the leaf and spine counts match NVIDIA’s Enterprise Reference Architecture. The cable bill, growth phases, 3D links, failure drill, report, share links, `layout.json` and USD follow the chosen network. [Sources and assumptions](spectrum-x-review-2026-12-19.md) (2026-12-19).
- ✅ In-browser practice lab. The same plane opens in the page as a flat topology with a terminal per device. It answers read-only NVUE and Linux commands from a model of interfaces, BGP sessions and routes, and links can be disconnected to see what changes. It needs no account, and a link at the top of the panel or `?lab` in the address opens it without a hall. DSX Air’s free trial turned out not to be open to every account, for reasons NVIDIA does not publish (2026-12-19).
- ✅ Hands-on lab export. One plane of a Spectrum-X plan becomes an NVIDIA DSX Air topology with Cumulus Linux switches, representative hosts and NVUE command files for BGP unnumbered, RoCE and adaptive routing. The file follows the documented import format and still needs a first real import (2026-12-19).
- ✅ Quantum-X800 in growth plans. The Design panel and HTML report show cumulative IB rack requirements, racks in place and unplaced switches by model, plane and role. Each phase uses the design’s rail and oversubscription settings. The power-on check still counts ports (2026-12-19).
- ✅ Sharing network settings. Links preserve oversubscription and rail optimization. Versions 1–3 keep the default plan. Preview edits, undo, saved designs and pinned comparisons retain the settings (2026-12-19).
- ✅ Quantum-X800 export. Both `layout.json` and USD record planes, switch slots, wiring and cable totals for all phases, including unplaced switches. Web USD import restores the options and recalculates the plan. USD conversion checks the snapshot before copying it to JSON (2026-12-19).
- ✅ Rack power and price sensitivity. Compare sourced endpoints with catalog values for six racks. See how GPU count, hardware cost, three-year cost and the next constraint change under the same budget, utility and cell limits. Kyber and DGX B200 vary only in price (2026-12-18).
- ✅ Budget planner. Compare GB300 and Vera Rubin layouts under the same hardware budget, utility feed and cell limit. See GPU counts, hardware spend, three-year costs and every shortfall for the next rack. Apply a checked layout with undo (2026-12-18).
- ✅ Local design library. Name, save, rename and duplicate designs. Restore earlier versions with undo or compare two saved designs directly. Saving a shared preview to the library preserves the local draft (2026-12-18).
- ✅ Undo and redo a design swap. Both layouts, the pin source and timestamp survive a reload. A later explicit pin or unpin takes precedence (2026-12-18).
- ✅ Shared design preview. Edit and reload without overwriting the local draft, return to the latest draft or explicitly replace it with undo support (2026-12-18).
- ✅ Compare two designs (P3): pin a hall, change it, and see GPUs, power, PUE, hardware, energy, cost, the power-on check and redundancy side by side with the change marked; swap to edit the pinned one, or pin a hall from a share link. Local only, no accounts (2026-09-22).
- ✅ Repair suggestions: what to add, a bigger feed or which racks to remove, each option re-checked and applied in one click (2026-09-18).
- ✅ Layout from a goal: rack type, GPU count, feed and optional N+1 give a hall that passes, with the reason when the goal does not fit (2026-09-18).
- ✅ Annual energy and electricity cost, with an average-load input (2026-09-18).
- ✅ Simplified three- or five-year ownership estimate: hardware, electricity and an optional maintenance assumption, with a sensitivity band on price, average load and the cooling and loss coefficients (2026-09-20).
- ✅ Back-end fabric on Quantum-X800 InfiniBand: leaf and spine switches for GB300 and Vera Rubin (two planes), rail-optimized or plain, with an oversubscription choice, IB racks needed against placed, and a cable bill by class from rack positions. Leaf and spine counts match NVIDIA's DGX SuperPOD reference designs; racks NVIDIA pairs with Quantum-2 or Ethernet say so and are left out (2026-09-21).
- ✅ Load visualization: load meters on CDUs and RPPs, and flow along the links while powered on (2026-09-17).

**Credibility**
- ✅ [Reviewed five rack configurations and nine compute network fields](rack-parts-review-2026-12-18.md). Added management switches and tray heights. A rail-optimized 1:1 network for 16 Vera Rubin racks now uses nine spines per plane (2026-12-18).
- ✅ [Reviewed 12 network fields ahead of the December 21 check](network-review-2026-12-18.md). Two air-cooled Q3400-RA switches draw up to 14 kW with active cables. The estimated rack budget includes 144 twin-port optics (2026-12-18).
- ✅ [Reviewed 15 fields for Kyber, Helios, MI355X and CloudMatrix 384](rack-review-2026-12-18.md). Helios now assigns 11% of its heat to air, and the 3D view and details use documented tray and shelf counts (2026-12-18).
- ✅ [Reviewed 16 fields for GB200, GB300, Vera Rubin and DGX B200](nvidia-rack-review-2026-12-18.md). Vera Rubin uses 187 kW at MaxQ with 96% liquid cooling. Four DGX B200 systems cost an estimated $2.2M (2026-12-18).
- ✅ [Reviewed 11 fields for CDUs, in-row coolers, power panels and storage](catalog-review-2026-12-18.md). Documented calculations and budget assumptions. Capacity and cost results are unchanged (2026-12-18).
- ✅ [Weekly catalog check](../.github/workflows/catalog-freshness.yml) lists each field last checked over 90 days ago. Updating rack contents leaves the power check date unchanged (2026-12-18).
- ✅ Sources for every catalog figure (official / reported / estimate, with ranges and checked dates), shown in the app; all values re-checked (2026-09-18).
- ✅ Huawei CloudMatrix 384 as a compute rack, the contrast to NVL72 (2026-09-18).
- ✅ Versioned exports: `.usda` and `layout.json` name the catalog data version and the model version; imports flag a different catalog (2026-09-18).

**Reach and craft**
- ✅ Embed a read-only hall in an article with **Copy embed code** in Share. [The `?embed` view](../README.md#embed-a-hall-in-an-article) shows the 3D layout and a short English or Chinese caption. It uses the shared design or a GB200 example and leaves the reader’s draft untouched (2026-12-19).
- ✅ Tab switches preserve drafts. Drill and design comparisons reuse results on demand, with separate modules for the two panels and pin storage. In the [first Learn render test](../web/tests/panel-render.test.ts) with the GB200 preset and Rubin pinned, failure sweeps fell from 3 to 0 and design summaries from 2 to 0 (2026-12-18).
- ✅ Sharing metrics distinguish copies, opens and reloads. Older links still open, and restoring a draft or traversing browser history adds no new share opens (2026-12-18).
- ✅ The editor waits for the first 3D frame before enabling edits or saving the layout. Language, theme and help remain available while loading. If loading or rendering fails at startup, retry reloads the current URL and preserves the local draft (2026-12-18).
- ✅ First screen (review of 2026-11-16): a first visit lands on a row of racks that cannot power on, the 3D view carries the verdict, the reasons and the power button, powering on turns the hall lights down, devices are named on hover, a loaded hall is framed by the camera, and there is a dark theme switch. The web font is self-hosted, so the page loads nothing from another origin before it paints (2026-11-16).
- ✅ Panel groups: the builder (feed, devices, checks, details) stays on top, and the rest sits in three tabs, Learn (scenarios, examples, rack comparison), Design (goal, growth plan, energy and cost, back-end fabric) and Drill (failure drill, N+1); a scenario opens the tab with the tools it needs (2026-09-22).
- ✅ Cold load: three.js loads after the panel (first paint 820–976 ms → about 350 ms on a throttled profile) and fingerprinted assets carry an immutable cache header (2026-09-20).
- ✅ Keyboard and screen reader access: a keyboard cursor places, selects and moves devices in the 3D view, the panel is the main landmark, the capacity verdict is announced, and the two light-theme colors below 4.5:1 are fixed (2026-09-20).
- ✅ Example gallery: six halls kept in the repo as share links, generated into `docs/examples.md`, each checked against what it claims (2026-09-20).
- ✅ TypeScript (strict) migration, React panel, Playwright smoke tests in CI, English docs and comments (2026-09-17).
- ✅ Detailed device models: a drawn front per device type (trays, power shelves, ports, drive bays, doors) with glowing status lights, and a local-only overlay that swaps NVIDIA's DSX SimReady assets into an exported hall for usdview or Omniverse (2026-09-21).
- ✅ "Inside the rack" in the device details: compute trays, NVLink switch trays, power shelves, servers or switches as the maker documents them, with sources; the 3D front draws the same counts, and racks without a published layout say theirs is illustrative (2026-09-22).
- ✅ Social preview image, favicon, one-click screenshot of the 3D view (2026-09-17).
- ✅ Mobile polish: foldable panel, stage bar, placement feedback (2026-09-17).
- ✅ Architecture report export: one self-contained HTML file with the screenshot, bill of materials, checks, redundancy findings, energy estimate, assumptions, versions and the share link (2026-09-20).
- ✅ Vercel Web Analytics with no layout content sent (2026-09-17).
- ✅ AMD Helios and MI355X racks in the catalog (2026-09-17).
- ✅ Review fixes: the three bugs from the 2026-09-17 review, and eight defects plus the smaller items from the 2026-09-18 review (order-dependent capacity checks, prototype device types, tutorial and scenario completion, repair suggestions around manual assignments and phases) (2026-09-17 and 2026-09-18).

## Risks and dependencies

- **First-screen complexity** — Put new planning options in Design so first-time visitors can still see capacity shortfalls and reach repairs immediately.
- **Data credibility is the weak spot for spreading**: being called out for a wrong number hurts more than a missing feature. Every new figure needs a source, and `checked` dates go stale (see the data reliability section in `CLAUDE.md`).
- **Cost modelling invites false precision**: the ownership estimate has to keep saying what it leaves out, the way the energy estimate does.
- **Parallel sessions**: check branches before editing `web/src`, and keep feature items from overlapping files.

## Manual work (duration outside Claude's control)

- Record a GIF or short video. The material is ready: scenarios, one-click repair, layout from a goal, and the flow along the links.
- Pick distribution channels (HN, X, Zhihu, WeChat) and write the launch copy.
- Review analytics after a meaningful period before deciding whether to add a third language.
- **DSX Air import (on hold)** — When access is available, use the [first import checklist](../samples/dsx-air/#first-import-checklist) to verify images, node instructions and boot configuration for both examples. Browser practice and offline export checks can proceed independently.
