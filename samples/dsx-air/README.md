# DSX Air lab examples

Both Spectrum-X exports passed offline checks. Live import is on hold until DSX Air access is available. [中文速查](#中文速查)

## Practice without an account

[Open the two-rack GB300 lab](https://datahall.qfc.network/?lang=en&lab) and stay on `leaf01`. The browser starts with a configured teaching model. No JSON upload is needed.

### Choose an exercise

The **Exercise** menu groups activities by learning goal. **Compare other goals** lets you read the other group descriptions while keeping the current case, command drafts and staged changes. Selecting a different exercise clears them.

| Learning goal | Where to begin |
| --- | --- |
| Configuration basics | Inspect neighbors and routes on **Configured fabric**. Try **Start from scratch** when you want to configure the switches yourself. |
| Guided troubleshooting | Choose [Repair a missing neighbor](https://datahall.qfc.network/?lang=en&lab=repair) or [Restore both ECMP paths](https://datahall.qfc.network/?lang=en&lab=ecmp) on the GB300 starter. Use the hints to check your work. |
| Blind and mixed challenges | Diagnose a symptom in a [single round](https://datahall.qfc.network/?lang=en&lab=route-challenge) or try [four mixed rounds](https://datahall.qfc.network/?lang=en&lab=mixed). |
| EVPN and RoCE | Check [host connectivity over VXLAN](https://datahall.qfc.network/?lang=en&lab=evpn), [routing between subnets with EVPN](https://datahall.qfc.network/?lang=en&lab=evpn-l3) or [lossless mode and adaptive routing](https://datahall.qfc.network/?lang=en&lab=roce). |

On a custom plane, the menu and guide show only available groups. Guided troubleshooting and challenges need a leaf–spine uplink. EVPN needs at least two hosts. The menu still offers RoCE with one host.

### Share a starter guide

Open [First network checks](https://datahall.qfc.network/?lang=en&lab=first-checks), the [Dual uplink outage drill](https://datahall.qfc.network/?lang=en&lab=dual-uplink) or [Restore both ECMP paths](https://datahall.qfc.network/?lang=en&lab=ecmp) directly. In each activity, **Copy guide link** shares only the language and guide name. If clipboard access is blocked, select the link below the button and copy it manually.

The recipient starts at the first step, even if you copied the link during the quiz. Your hall layout, cable changes, terminal drafts, configuration edits and quiz answers stay on your page. To continue your own work, close the window and reopen **Network practice lab** on the same page. Reloading a guide link starts over.

### When a guide cannot start

Both guides need two working paths from `leaf01` to `leaf02` to begin. If one is missing, use the checks beside the affected ports. The buttons run read-only commands on the named device and preserve your drafts and staged settings.

- Reconnect a disconnected cable in the topology. If a port shows `admin-status down`, check its configuration. If the link is up but BGP is down, compare the neighbors at both ends.
- If ping works but a next hop is missing, check **Route to leaf02**. A disconnected uplink on `leaf02` can leave both neighbors on `leaf01` established while removing one path.
- If both next hops are present but ping fails, check the return route on `leaf02` to the ping source. If `leaf01` has no source address, check its loopback first.

If all four sessions are established but a route is missing, compare the loopback and BGP entries on the leaf that should originate it. For the forward route, check `10.255.1.2/32` on `leaf02`. For the return route, check the ping source on `leaf01` (normally `10.255.1.1/32`).

| What you see | What to check next |
| --- | --- |
| The expected address is missing from the loopback | Restore the address first. The default `127.0.0.1/8` cannot replace it. |
| The loopback has the address but BGP has no local route for it | Check connected route redistribution on this leaf. |
| The prefix is locally originated in BGP | Read `advertised-to` to see which spines this leaf advertises the route to. |

The list updates after each cable change or `nv config apply`. The guide starts automatically once both paths work.

### Trace a rejected AS path

Try this in the [first checks simulator](https://datahall.qfc.network/?lang=en&lab=first-checks). Select `leaf02`, run `nv set router bgp autonomous-system 65101` and then `nv config apply`. All four uplink sessions stay established, but `leaf01` loses the route to `10.255.1.2/32`.

1. Check the prefix on each spine. Each spine learned it from AS 65101 and would prepend its own AS 65200. The guide shows the resulting candidate path `65200 65101`.
2. Compare both leaves with **Check AS**. The receiving leaf `leaf01` also uses 65101. To prevent loops the simulator rejects paths containing the receiver’s AS, so `leaf01` is absent from each spine’s `advertised-to` list for this prefix.
3. Select `leaf02` again. Restore the planned AS with `nv set router bgp autonomous-system 65102` and `nv config apply`. The guide resumes when both paths return.

### Two BGP paths and one next hop

Open [Restore both ECMP paths](https://datahall.qfc.network/?lang=en&lab=ecmp) or select it under **Guided troubleshooting** on the GB300 starter. The exercise starts with one spine using the wrong AS number. Ping still works. Compare **Start** with **Current** as you troubleshoot.

1. Check BGP on `leaf01` for `10.255.1.2/32`. The output shows `path-count 2` and `multipath-count 1`. The guide shows the two AS paths, `65200 65102` and `65210 65102`.
2. Select **Route to leaf02**. Only `swp3` via `spine01` is installed. This simulator prefers the shortest AS path, then the lower router ID. Both paths have the same length, and `10.255.2.1` wins over `10.255.2.2`. Equal-cost multipath (ECMP) in this model requires identical AS paths.
3. Check the applied AS on each spine. On `spine02`, run `nv set router bgp autonomous-system 65200`. Select **Preview ECMP repair**. The BGP path count stays at two and ping still succeeds. The projected next hops now include both spines and the AS count moves from 3/4 to 4/4.
4. Run `nv config apply` on `spine02`. Select **Route to leaf02** again to verify that both `swp3` and `swp4` are installed.

The preview uses only the selected switch’s staged edits and keeps disconnected links down. Drafts and staged edits stay intact. The exercise checks the applied AS numbers on both spines and both leaves, both installed next hops and ping. Giving both spines the same incorrect AS can restore two paths while leaving the exercise incomplete. **Show AS repair hints** lists each remaining mismatch. **Copy guide link** opens the original fault even after you finish.

After verification, select **Copy ECMP repair summary** to compare the original and current route readings and each switch’s planned, initial and applied AS numbers. The text ends with a fresh exercise link. It excludes terminal input, staged edits and hall layouts. If clipboard access fails, select the text below the button. Losing a required path, ping or AS match removes the summary until you fix it.

### First network checks

[Start the six checks](https://datahall.qfc.network/?lang=en&lab=first-checks) or select **First network checks · Start guide** on the configured starter fabric. You can also explore freely. The guide appears only on the starter.

1. On `leaf01`, run `nv show vrf default router bgp neighbor`, then `ping leaf02`. Use the buttons to keep unfinished terminal commands intact. Both uplinks should show `established`.
2. Disconnect `leaf01 swp3` from `spine01` using the guide or the topology. Run both checks again. The first session is now `idle`. Ping still succeeds via `spine02`, the only remaining path.
3. Reconnect that link. The guide checks that both paths and round-trip connectivity have recovered. A successful ping on its own cannot tell you whether a backup path exists.

**Optional path comparison.** After each successful ping, before you change the cable, click `traceroute leaf02` or run it on `leaf01`. The first trace goes through `spine01`, even though the routing table also lists `spine02`. With the link down, the trace goes through `spine02` and the table lists only that next hop. Each trace shows one probe. Compare the next hops saved alongside it to check for alternatives. You can skip either trace and still finish all six steps.

**Copy first checks summary** becomes available after you reconnect the uplink and both paths recover. It includes the two rounds of BGP and ping checks, the automatic recovery check and a link to start over. Each recorded trace includes the hops and the routing table next hops at probe time. A skipped trace is marked **Skipped**. The summary omits the hall layout and terminal contents. If clipboard access is blocked, select the text below the button to copy it manually.

Choose **Start dual uplink outage drill** to use the recovered network as the first row of the drill. Each device keeps its command history, draft and staged settings. Copy the first checks summary before switching if you need it. **Copy guide link** now points to the start of the drill. Choose **Continue exploring** to leave the guide and work freely.

Closing and reopening the lab resumes the guide until you reload the page. Exiting the guide leaves cables and settings as you arranged them. Restarting or selecting a different exercise from the menu clears the guide and your edits.

### Dual uplink outage drill

[Start the drill](https://datahall.qfc.network/?lang=en&lab=dual-uplink) or choose **Dual uplink outage drill** on the configured starter fabric. Start with both paths working. Use the suggested link button or toggle either uplink on the topology. The table records the BGP states, next hops and ping result after each change. Use **BGP neighbors**, **Route to leaf02** or **ping leaf02** to verify the current row in the terminal on `leaf01`.

1. Disconnect `swp3`, then `swp4`. Ping still works after the first cut. After the second, both neighbors are idle and the route to `10.255.1.2/32` disappears. Ping reports `Network is unreachable`.
2. Reconnect one uplink. A single next hop is enough for ping to work again. Reconnect the second to restore redundancy.

Reconnecting both links together starts a new baseline. Closing the window preserves the table until you reload. Exiting the drill leaves cables and configuration as they are.

### Share the drill results

After restoring the second uplink, select **Copy drill summary**. The text follows your actual cable order. Each of the five rows shows both BGP states, the installed next hops and the ping result. The summary explains when connectivity and redundancy returned and includes a link to start a fresh drill.

You can also copy the summary while taking the quiz. It excludes quiz answers, terminal contents and hall layouts. If the browser blocks clipboard access, select the text below the button and copy it manually. Disconnecting an uplink again clears the summary until you complete the drill again.

### Network quiz

After restoring both links one at a time, choose **Optional network quiz**. The question uses a separate simulation. The topology and terminal still show your practice network.

Read the BGP states on `swp3` and `swp4`, the next hops for `10.255.1.2/32` and the ping result. Decide whether both paths are available, only one remains or `leaf02` is unreachable. You can change your choice until you select **Submit answer**. The explanation then connects all three checks.

Choose **Another example** for a different network state or **View drill history** to revisit the five stages. Returning to the quiz or reopening the lab on the same page preserves your current question and selection. Starting a new drill or reloading clears them.

### Using the terminal

Each terminal keeps its own unfinished command when you switch devices or click a diagnostic check. Press ↑ to browse history and ↓ past the newest entry to return to your draft. If you run a recalled command, the draft returns afterward. Restarting, choosing another exercise from the menu or changing cases clears all drafts. Closing the lab keeps them until the page reloads.

Under **Resume work** above the terminal, **Draft** means a command is still in the input field. **Staged** means a switch has configuration changes waiting for you to apply or discard. A device can show both. Select its name to focus its terminal and return to the draft, even if you were browsing history. Selecting a device never runs a command.

Once you stage an edit, select **Review staged changes**. Each switch shows the same additions (`+`) and removals (`-`) as its own `nv config diff`. The comparison uses the current applied settings and excludes unfinished commands. Open a switch’s terminal from the overview to apply or discard its edits. The other switches keep their changes.

In guided exercises and the numbered challenges, stage a switch edit and select **Preview BGP and connectivity**. Compare the current and projected results for the target path. Can the spine learn the route back to the leaf loopback? Does the leaf receive a ping reply from the spine? For example, restoring connected redistribution can fix both while BGP stays up. Only applied changes count toward the exercise.

If either endpoint has a missing or incorrect local AS number now or after the proposed change, the preview adds a row for that switch. Compare **Current** and **Projected** with the planned number in the row label. **Not set** means the switch has no local AS. Ping can succeed even with the wrong AS, so the exercise checks both switches against the plan.

If you changed or removed a local AS, both `Waiting for peer` exercises show AS checks for each switch. In the missing local AS exercise, open **Show hint** for the planned number. In either blind round, check the plan above the diagnosis selector. Use the terminal for AS checks in the route challenge. In other BGP exercises, open **Show hint** and **How to read the output** to see the plan. Select the AS check button when available or run `nv show router bgp` in the switch terminal. Read the **applied** column of `autonomous-system`. A blank value means the local AS is unset. Each check preserves drafts and staged settings.

In configured and empty labs, choose **Preview BGP sessions**. Both previews list the ports at each end of sessions that would come up or go down. They use only the selected switch’s staged edits, keep the other switches’ applied settings and update as you edit settings or toggle links.

Run `nv show vrf default router bgp neighbor` and `ping leaf02` after each step.

| Action | BGP on swp3 / swp4 | Ping result |
| --- | --- | --- |
| Start with both uplinks connected | established / established | 3 replies |
| Click the link from leaf01 to spine01 | idle / established | 3 replies via spine02 |
| Also disconnect leaf01 from spine02 | idle / idle | Network is unreachable |
| Select **Reconnect all links** | established / established | 3 replies |

The first cut removes one path. A successful ping alone can hide that loss of redundancy. The browser exercise does not verify how DSX Air imports files or runs commands at boot.

### Four mixed troubleshooting rounds

[Start a mixed set](https://datahall.qfc.network/?lang=en&lab=mixed) or choose **Mixed practice · 4 faults** in the lab on your own plane. The lab shuffles four faults into a set. Each occurs once. Check the symptoms and use the route or peer probes described below.

1. Optionally select a first diagnosis. The first choice is final. **Retry round** clears commands and edits but keeps the fault and your first choice. A verified repair without a choice counts as skipped, even on retry.
2. Apply the fix and check the review. **Next fault** becomes available only while the repair passes verification. A wrong diagnosis still lets you advance after a successful repair. **Copy round debrief** covers just that round and links to a random starter round of the same type.
3. After four repairs, compare each first diagnosis with the original fault. The score divides correct answers by answered rounds. Skipped rounds are counted separately. If you skipped all four, the lab shows the repairs without a percentage.
4. Choose **Retry incorrect and skipped diagnoses** below the table for one shuffled follow-up. Each missed fault appears once, with a fresh choice and a fresh repair. If all four answers were correct, choose **New set** to practice again.

During the follow-up, the original score stays visible but the answer table stays hidden. Finish all repairs to see the separate follow-up score. Expand **Original set** to compare the two tables. For example, two correct diagnoses, one wrong answer and one skip give 67% (2/3) and two follow-up rounds. Getting both right gives 100% (2/2) on the follow-up and leaves the original 67% intact.

After all repairs pass, choose **Copy set summary** below the results. The text lists each first diagnosis, original fault, verdict and repair result, plus accuracy and skipped rounds. After a follow-up it includes both sets separately, even when the original table is collapsed. The link starts a fresh random set on the starter fabric. It carries no answers or scores.

The summary omits commands, drafts, device names, interfaces, addresses and hall details. If the browser blocks copying, click the text box to select the summary and copy it manually. Starting a follow-up or breaking a repair hides the summary until verification passes again.

**New set** clears both scores and reshuffles all four faults. Reopening the same lab resumes the set, including the order, first diagnoses and results. Switching exercises or reloading the page clears progress.

### Forward or return route challenge

[Start a blind route round](https://datahall.qfc.network/?lang=en&lab=route-challenge). BGP is established but ping fails. Each visit randomly withdraws connected redistribution on one switch. Both faults use the same link and controls.

1. Check BGP and ping from the leaf. Look up the spine loopback on the leaf for the forward path and the leaf loopback on the spine for the return path. Each route button names the switch and prefix it checks.
2. Optionally choose the missing direction under **Your diagnosis**. Restore the advertisement on the switch that owns the missing prefix. Check `nv config diff` and run `nv config apply` on that switch. Keep both local AS numbers unchanged.
3. Once both routes and ping recover, compare your diagnosis with the original routing and ping evidence. **Restart** repeats the same fault. **Next fault** changes direction. Both clear your edits and prediction.

The blind rounds hide hints, reference files, session colors and the connectivity preview. The route challenge has its own link even when the fault matches [case 02](https://datahall.qfc.network/?lang=en&lab=case-v1-02).

### Waiting for peer challenge

[Open a blind round](https://datahall.qfc.network/?lang=en&lab=peer-challenge). The leaf reports `Waiting for peer`. The lab picks one of two causes on the first uplink. Each visit draws a new round. **Restart** repeats the same fault and **Next fault** switches causes. Both clear edits and the diagnosis.

1. Inspect the neighbor on both ends. Compare the output on the spine with its local AS and the planned values. Check the full list of spine sessions to see how many links are affected.
2. Optionally record your prediction under **Your diagnosis**. The lab withholds hints, reference configuration, session colors and the connectivity preview. Review `nv config diff` and run `nv config apply` on the edited switch.
3. Restore the planned local AS numbers, all sessions on the target spine, both routes and a successful ping. The review explains the original evidence and compares it with your prediction. A wrong prediction does not block a successful repair.

### Copy a blind debrief

After you repair either blind challenge, choose **Copy debrief**. The summary includes your prediction and whether it was correct if you made one, the original fault, the evidence and the checks that passed. Both challenges verify BGP, both routes, both local AS numbers and a round-trip ping. Waiting for peer also checks every planned session on the target spine.

The link draws a random round on the starter fabric each time you open it. To replay a specific fault, use a numbered case below. The summary omits terminal history and drafts. On a custom plane, it describes the evidence by switch role and leaves out device names, ports, addresses and AS numbers. If the browser blocks copying, click the text box to select the summary and copy it manually. Restarting, advancing or breaking a check hides the copy controls.

### Random fault challenge

[Start a challenge](https://datahall.qfc.network/?lang=en&lab=challenge) to investigate a failed ping. On a custom Spectrum-X plane with leaf–spine links, select **Random fault challenge** in the lab. Each new challenge picks a link and one fault. The topology hides session colors and the lab withholds the reference file.

1. Select **Inspect BGP neighbor**, **Look up return route** and **ping**. Each button runs the command on the relevant device. Check the terminal prompt before editing.
2. Stage your repair on the leaf and review `nv config diff`. Run `nv config apply`. Keep the planned local AS numbers on both switches.
3. After the session, return route and ping recover, review the original fault and repeat the checks. **Restart** retries the same case. **Next fault** changes the cause and clears your edits. Reopening the random challenge draws a new case.

If you get stuck, select **Show hint** to find the switch, port and fields to inspect. Select **How to read the output** for help interpreting the current network state. After changing a link or applying an edit, run the check again to see fresh output. Neither step runs a command. Restarting or changing cases closes both steps.

For `Bad peer AS`, open **How to read the output** and select each neighbor check. In [case 15](https://datahall.qfc.network/?lang=en&lab=case-v1-15), the two ports are `leaf02 swp4` and `spine02 swp2`. In the `remote-as` row, **operational** shows the peer’s actual AS. A number under **applied** must match it. The value `external` accepts a peer whose AS differs from the local AS. The checks preserve your drafts and read the applied settings even if a correction is staged.

To try `Interface down`, open [case 15](https://datahall.qfc.network/?lang=en&lab=case-v1-15) and click the cable between `leaf02` and `spine02` to disconnect it. Open **Show hint** and **How to read the output**, then select each interface check. Each runs `nv show interface <port> link` on the named switch. Both ports show `admin-status up` and `oper-status down`. If one port instead shows `admin-status down`, that port is disabled. Click the cable again to reconnect it and return to the original fault.

To reproduce `Waiting for peer` in [case 15](https://datahall.qfc.network/?lang=en&lab=case-v1-15), select `spine02`, run `nv unset vrf default router bgp neighbor swp2` and then `nv config apply`. Inspect the leaf neighbor, then open **Show hint** → **How to read the output** → **Check neighbor on spine02 swp2**. The spine reports no configured neighbor. To compare, restart the case and remove the local AS on `spine02` with `nv unset router bgp autonomous-system` and `nv config apply`. The same check now shows `session-state idle` and `last-reset-reason No local AS`. Restart to return to the original fault.

In [case 02](https://datahall.qfc.network/?lang=en&lab=case-v1-02), BGP is established but the spine has no return route. Open **Show hint** → **How to read the output** and run both checks on `leaf01`. Look for `10.255.1.1/32` on the loopback, then look up that exact prefix in the local BGP table. If the loopback shows only `127.0.0.1/8`, the planned address is missing. If the planned address is present but BGP has no route for it, check connected route redistribution. A nonzero `sent-prefixes` count alone cannot tell you whether the leaf advertised this prefix.

To isolate a forward path failure in [case 19](https://datahall.qfc.network/?lang=en&lab=case-v1-19), first select `spine02`, run `nv unset interface lo ip address` and apply with `nv config apply`. Then select `leaf04`, run `nv set vrf default router bgp address-family ipv4-unicast redistribute connected` and apply. The return route now works, but ping still fails. Open **Show hint** → **How to read the output**. Look up `10.255.2.2/32` on `leaf04` and check the loopback on `spine02`. Only `127.0.0.1/8` remains. Restore the address on `spine02` with `nv set interface lo ip address 10.255.2.2/32`, apply and repeat the ping. If the planned address is already present but the leaf has no route, check connected route redistribution on the spine.

To work on the same problem, open [case 18](https://datahall.qfc.network/?lang=en&lab=case-v1-18) or choose **Copy case link** in any of the 24 starter challenges. If the browser blocks copying, select the link shown below the button. The link contains only the language and case number. Even after a repair, it opens the original fault without your commands, edits, disconnected links or hall layout. Custom planes keep their challenges local.

After you solve a numbered starter challenge, choose **Copy debrief** to share the original cause, the BGP session and return route checks, the ping result, the local AS check and the case link. The lab generates the text in the current UI language when you click. It omits commands, terminal history and personal hall details. If copying is blocked, click the text box to select the full debrief. Use **Copy case link** alone to let someone solve the case without seeing the answer.

### Repair a missing neighbor

Select **Repair a missing neighbor** in the same lab. On `leaf01`, compare `nv config show -o commands` with `cat /home/cumulus/datahall/fabric.txt`. Run these commands one at a time.

```text
nv set vrf default router bgp neighbor swp3 remote-as external
nv config diff
nv config apply
nv show vrf default router bgp neighbor
ping spine01
```

Before apply, only the candidate has the new neighbor. After apply, check for an established session on `swp3` and three replies. To repeat the fault, run `nv unset vrf default router bgp neighbor swp3` followed by `nv config apply`.

Select **Start from scratch** to clear switch fabric settings. On each switch, type its planned commands or stage them with `nv config patch /home/cumulus/datahall/fabric.txt`. Apply on that switch before moving on. The starter plan has eight leaf–spine sessions. Changing exercises or restarting clears your work. Closing the lab keeps it until the page reloads.

### Compare six causes of a failed ping

Select **BGP** to inspect the leaf neighbor, **Return route** to look up the leaf loopback on the spine and **Ping** to test the round trip from the leaf.

| Starter exercise | Evidence | Repair |
| --- | --- | --- |
| [Missing neighbor on the spine](https://datahall.qfc.network/?lang=en&lab=missing-peer) | The link is up. On leaf01 swp3, `last-reset-reason` is `Waiting for peer`. On spine01 swp1, no neighbor is configured. The AS checks show 65101 on leaf01 and 65200 on spine01. | On `spine01` run `nv set vrf default router bgp neighbor swp1 remote-as external` |
| [Missing local AS on the spine](https://datahall.qfc.network/?lang=en&lab=missing-local-as) | The same leaf reports `Waiting for peer`. This time spine01 swp1 has an idle neighbor with `No local AS`. All four spine01 sessions are down. | On `spine01` run `nv set router bgp autonomous-system 65200` |
| [Disabled uplink port](https://datahall.qfc.network/?lang=en&lab=disabled-uplink) | BGP reports `Interface down`. Select each port to run `nv show interface <port> link`. Both show `oper-status down`. Only spine01 swp1 shows `admin-status down`. | On `spine01` run `nv set interface swp1` |
| [Link up, BGP down](https://datahall.qfc.network/?lang=en&lab=as-mismatch) | The interface is up. The neighbor is idle with `Bad peer AS`. The spine uses 65200 while the leaf expects 65201. | On `leaf01` run `nv set vrf default router bgp neighbor swp3 remote-as external` |
| [BGP up, ping fails](https://datahall.qfc.network/?lang=en&lab=missing-route) | The neighbor is established but `sent-prefixes` is zero. Traffic reaches spine01, which has no route back to `10.255.1.1/32`. | On `leaf01` run `nv set vrf default router bgp address-family ipv4-unicast redistribute connected` |
| [Missing forward route](https://datahall.qfc.network/?lang=en&lab=forward-route) | BGP is established and spine01 has a route back to `10.255.1.1/32`. Select **Forward route** on leaf01. It has no route to `10.255.2.1/32`, so ping reports `Network is unreachable`. | On `spine01` run `nv set vrf default router bgp address-family ipv4-unicast redistribute connected` |

In the missing local AS exercise, select **spine01 BGP sessions** to inspect all four neighbors. Stage the AS change and preview the count going from 0/4 to 4/4. Disconnect leaf04 from spine01 before applying and the projection drops to 3/4. Apply the change. Ping from leaf01 works, but one session is still down. Select the remaining port to inspect it, reconnect the cable and verify 4/4.

After repairing the uplink, click the cable between leaf01 and spine01. Both ports now show `admin-status up` and `oper-status down`. Click the cable again to reconnect it. Verify that BGP returns to `established` and ping reports `3 received`.

In the forward route exercise, open **Show hint** and check the loopback on spine01. The address is present, so restore its advertisement. The same redistribution command fixes either routing fault when you run it on the switch that owns the missing prefix.

Use **Show hint** to insert the command in the indicated terminal. Press Enter to stage it, review `nv config diff` and run `nv config apply`. Verify that every check passes and keep each switch’s original local AS number. A custom plane may use another port. The lab derives it from the first leaf–spine link.

### EVPN over VXLAN

Open the [EVPN exercise](https://datahall.qfc.network/?lang=en&lab=evpn). The two hosts share 172.16.10.0/24 on VLAN 10 through their first and second NIC, behind `leaf01` and `leaf02`. On `r04c01n1`, `ping 172.16.10.12` fails. Compare the two leaves.

```text
nv show evpn vni
nv show bridge domain br_default vlan-vni-map
cat /home/cumulus/datahall/evpn-practice.txt
```

On the leaf whose VNI differs from the plan, run `nv set bridge domain br_default vlan 10 vni 10` and `nv config apply`. Then check `nv show evpn vni 10` for the remote VTEP, `nv show bridge domain br_default mac-table` for the other host's MAC on `vxlan48`, and ping again. "Next case" breaks something else: the EVPN address family toward the spines, the access VLAN, the tunnel source address or the EVPN state. For those, check whether the other leaf's routes arrive with `nv show vrf default router bgp address-family l2vpn-evpn route`, then compare `nv config show` with the plan. This overlay exists for practice only. The GPU back-end is routed, and `evpn-practice.txt` is not part of the export.

### EVPN symmetric routing

Open the [routed EVPN exercise](https://datahall.qfc.network/?lang=en&lab=evpn-l3). `r04c01n1` sits in 172.16.10.0/24 on VLAN 10 behind `leaf01`, `r04c02n1` in 172.16.20.0/24 on VLAN 20 behind `leaf02`. Each host routes 172.16.0.0/16 through the SVI on its leaf, and the leaves route between the subnets in the tenant VRF `RED` over the layer-3 VNI 4001. On `r04c01n1`, `ping 172.16.20.12` fails. Follow the packet on both leaves.

```text
nv show vrf
nv show vrf RED evpn
nv show vrf RED router rib ipv4 route
nv show vrf default router bgp address-family l2vpn-evpn route
cat /home/cumulus/datahall/evpn-practice.txt
```

In the first case the two leaves name different layer-3 VNIs, so neither imports the other's routes. Run `nv set vrf RED evpn vni 4001` and `nv config apply` on the leaf that differs, then `traceroute 172.16.20.12` from the host: the hops are the two gateways and the host. "Next case" breaks the SVI's VRF, a gateway address, the layer-3 VNI itself or the spines' EVPN address family.

### RoCE and adaptive routing

Open the [RoCE exercise](https://datahall.qfc.network/?lang=en&lab=roce). Every switch has its `roce-practice.txt` applied except for two settings. Run `nv show qos roce` on each switch and compare the mode, then compare `nv config show -o commands` with `cat /home/cumulus/datahall/roce-practice.txt` on the leaves.

```text
nv set qos roce mode lossless
nv set interface swp3 router adaptive-routing state enabled
nv config diff
nv config apply
```

Each command belongs on the switch where you found the difference. The exercise completes when all six switches run lossless RoCE and all sixteen planned uplinks use adaptive routing. **Next case** hides two other settings: RoCE may be off altogether, or adaptive routing off switch-wide, which `nv show router adaptive-routing` shows. In **Configured fabric**, RoCE starts off, and `nv config patch /home/cumulus/datahall/roce-practice.txt` stages the whole file. The lab checks settings only and sends no RoCE traffic.

## Export files

| Open in DataHall | Download JSON | Switches | Hosts | Access + trunk links | vCPUs | GiB | Apply switch config at boot |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [GB300, 2 racks](https://datahall.qfc.network/#layout=4,5,gb300:5.3-6.3,sx:5.5-6.5-7.5,cdu:3.5,rpp:8.5,crah:9.5,@f:1_rail_sx) | [gb300.json](gb300.json) | 4 leaf + 2 spine | 2 | 8 + 8 = 16 | 14 | 26 | Off |
| [Vera Rubin, 3 racks](https://datahall.qfc.network/#layout=4,5,vr200:5.3-6.3-7.3,sx6:5.5-6.5,cdu:3.5,rpp:8.5,crah:9.5,@f:1_rail_sx) | [vr200.json](vr200.json) | 4 leaf + 2 spine | 3 | 12 + 8 = 20 | 15 | 27 | On |

Each file contains plane 1 only. Each host represents one GPU rack and connects to all four leaves. Each leaf has one link to each spine. Parallel cables collapse into one link. Counts exclude management resources added by Air.

## Reproduce and check offline

Open a hall above and select **Design → Hands-on lab**. Keep plane 1, one host per rack and the default image. Enable **Apply the fabric configuration at boot** only for Vera Rubin. Download the topology.

From the repository root with Node 24 or later and the web dependencies installed, run the following commands.

```sh
cd web
npm run air-samples
npm run air-samples -- ~/Downloads/datahall-air.json
npm test -- tests/lab-export.test.ts
```

The first command after `cd` checks both committed files. The second compares a downloaded example with a fresh export, ignoring whitespace and object key order. It reads JSON locally and never executes the embedded commands. Custom layouts or settings will differ. The tests independently check counts, wiring, port use and boot instructions. After intentional export changes, regenerate both files with `npm run air-samples -- --write` and review the diff.

## First import checklist

1. Review the JSON, particularly the boot commands. Follow NVIDIA’s [custom topology import guide](https://docs.nvidia.com/dsx-air/custom-topology/). Import one lab at a time and keep out-of-band management and DHCP enabled for [node instructions](https://docs.nvidia.com/dsx-air/node-instructions/).
2. Record the date, available images and any validation error from simulation history. Check for `cumulus-vx-5.16.1` and `generic/ubuntu2404`. Compare the data network with the table above before starting the lab.
3. After boot, check each node’s instruction status. Verify that hosts have `/etc/netplan/60-datahall.yaml` and addresses on `eth1` through `eth4`. Verify that switches have `fabric.txt` and `roce-practice.txt` in `/home/cumulus/datahall/`.
4. On GB300 the switch files are for practice. On Vera Rubin check that the patch and apply commands completed. Look for two established BGP neighbors per leaf and four per spine. Try pinging `10.1.0.9` on `r04c07n1` from `r04c06n1`. Record the observed results separately from the offline checks.

[Export assumptions and limits](../../docs/spectrum-x-review-2026-12-19.md#lab-export)

## 中文速查

**[按学习目标选择练习](https://datahall.qfc.network/?lang=zh&lab)**　点击「对比其他练习目标」可查看其他分组的说明，当前题目、草稿和暂存配置都会保留。切换练习会清空这些内容。

| 学习目标 | 建议起点 |
| --- | --- |
| 基础配置 | 先在「已配置网络」查看邻居和路由，熟悉后选择「从空白开始」自行配置交换机。 |
| 引导排障 | 从[修复缺失的邻居](https://datahall.qfc.network/?lang=zh&lab=repair)入手，或在 GB300 示例网络上练习[恢复 ECMP 双路径](https://datahall.qfc.network/?lang=zh&lab=ecmp)。 |
| 盲测与混合练习 | 根据症状独立判断，可先做[单题盲测](https://datahall.qfc.network/?lang=zh&lab=route-challenge)，再试[四题混合排障](https://datahall.qfc.network/?lang=zh&lab=mixed)。 |
| EVPN 与 RoCE | 检查 [VXLAN 上的主机连通性](https://datahall.qfc.network/?lang=zh&lab=evpn)、[EVPN 跨子网路由](https://datahall.qfc.network/?lang=zh&lab=evpn-l3)，或核对[无损模式与自适应路由](https://datahall.qfc.network/?lang=zh&lab=roce)。 |

自定义网络的菜单和指南只显示可用的练习。引导排障和挑战需要叶交换机与脊交换机之间的上联。EVPN 至少需要两台主机，只有一台主机时仍可练习 RoCE。

**分享入门练习**　首次网络检查、双上联中断练习和恢复 ECMP 双路径都可用链接直接打开。练习中点击「复制引导链接」，只会分享语言和引导名称。浏览器禁止访问剪贴板时，可选中按钮下方的链接手动复制。

即使在小测中复制链接，收件人也会从第一步开始。链接不含机房设计、接线变化、终端草稿、配置改动或小测答案。要继续自己的进度，请在同一页面关闭练习窗口，再点击「网络练习环境」。刷新直达链接会从头开始。

**引导无法开始时**　两项引导开始前，`leaf01` 到 `leaf02` 都需要两条可用路径。点击提示旁的检查按钮，会在对应设备执行只读命令，保留草稿和暂存配置。

- 连线断开时，点击拓扑中的连线接回。如果端口显示 `admin-status down`，请检查端口配置。如果链路正常但 BGP 会话未建立，请核对两端的邻居。
- 如果 ping 能通但缺少下一跳，点击「到 leaf02 的路由」。即使 `leaf01` 上两个邻居都已建立会话，`leaf02` 一侧断开上联也可能让其中一条路径消失。
- 如果两个下一跳都在但 ping 不通，请在 `leaf02` 查看返回 ping 源地址的路由。如果 `leaf01` 没有可用的源地址，先检查它的环回地址。

如果四条 BGP 会话都已建立，但去程或回程缺少路由，请对比通告端的环回地址和本机 BGP 表。去程查 `leaf02` 的 `10.255.1.2/32`，回程查 `leaf01` 的 ping 源地址（通常是 `10.255.1.1/32`）。

| 检查结果 | 下一步 |
| --- | --- |
| 环回接口缺少预期地址 | 先恢复该地址。默认的 `127.0.0.1/8` 无法替代它。 |
| 环回地址存在，但本机 BGP 表没有生成这条路由 | 检查这台叶交换机的直连路由重分发。 |
| 本机 BGP 表已有这条本地路由 | 查看 `advertised-to`，核对这台叶交换机向哪些脊交换机通告了该前缀。 |

每次改变接线或执行 `nv config apply` 后，提示会自动更新。两条路径都恢复后即可继续。

**追查被拒收的 AS 路径**　在[首次网络检查模拟器](https://datahall.qfc.network/?lang=zh&lab=first-checks)中选择 `leaf02`，依次执行 `nv set router bgp autonomous-system 65101` 和 `nv config apply`。四条上联的 BGP 会话都保持连接，但 `leaf01` 学不到去往 `10.255.1.2/32` 的路由。

1. 分别查看两台脊交换机上的 BGP 路由。它们都从 AS 65101 学到该前缀，向外通告时会在路径前加上自己的 AS 号 65200。引导显示的候选路径为 `65200 65101`。
2. 点击按钮核对两台叶交换机的 AS 号。接收端 `leaf01` 也使用 65101。模拟器为防环会拒收包含接收端自身 AS 号的路径，因此两台脊交换机针对该前缀的 `advertised-to` 列表中都没有 `leaf01`。
3. 重新选择 `leaf02`，依次执行 `nv set router bgp autonomous-system 65102` 和 `nv config apply` 恢复规划值。两条路径恢复后即可继续引导。

**两条 BGP 路径，只有一个下一跳**　打开[恢复 ECMP 双路径](https://datahall.qfc.network/?lang=zh&lab=ecmp)，或在 GB300 示例网络的「引导排障」菜单中选择该练习。开始时一台脊交换机的 AS 号偏离规划，ping 仍能通。排障时可对比表格中的「初始」和「当前」两行。

1. 查看 `leaf01` 上前缀 `10.255.1.2/32` 的 BGP 路由。终端显示 `path-count 2` 和 `multipath-count 1`。引导列出的两条 AS 路径分别是 `65200 65102` 和 `65210 65102`。
2. 点击「到 leaf02 的路由」。路由表只安装了经 `swp3` 到 `spine01` 的下一跳。模拟器优先选最短的 AS 路径，等长时选 Router ID 较小的路径。这里 `10.255.2.1` 小于 `10.255.2.2`。在本模型里，只有 AS 路径完全相同才能组成等价多路径（ECMP）。
3. 查看两台脊交换机已应用的 AS 号。在 `spine02` 上执行 `nv set router bgp autonomous-system 65200`，点击「预览 ECMP 修复」。预计 BGP 路径数仍为 2，ping 仍能通，下一跳将包含两台脊交换机，AS 号符合规划的设备将从 3/4 增至 4/4。
4. 在 `spine02` 上执行 `nv config apply`，再点击「到 leaf02 的路由」，确认路由表中同时出现 `swp3` 和 `swp4`。

预览只模拟所选设备应用暂存配置的效果，保留所有设备的草稿和暂存配置，已断开的链路仍保持断开。练习会核对两台脊交换机和两台叶交换机已应用的 AS 号、两个已安装的下一跳和 ping 结果。将两台脊交换机都改成相同的错误 AS 号，即使恢复了两个下一跳也无法通过。点击「查看 AS 号修复提示」可核对仍需修改的设备。完成后再点击「复制引导链接」，收件人仍从原始故障开始。

验证通过后，点击「复制 ECMP 修复复盘」，可对比初始和当前的路由、ping 结果以及四台交换机的规划、初始和当前 AS 号。末尾附上从原始故障开始的练习链接。复盘不含终端输入、暂存配置或机房布局。若浏览器禁止访问剪贴板，可选中按钮下方的文字手动复制。若丢失路径、ping 失败或已应用的 AS 号偏离规划，复盘入口和手动复制框会一起收起。

**[首次网络检查](https://datahall.qfc.network/?lang=zh&lab=first-checks)**　点击链接开始六步引导，也可以在示例网络的「已配置网络」里点击「首次网络检查 · 开始引导」或自由探索。自定义机房不显示此入口。

1. 在 `leaf01` 运行 `nv show vrf default router bgp neighbor` 和 `ping leaf02`。点击引导中的命令可保留终端草稿。此时两条上联都应显示 `established`。
2. 用引导按钮或拓扑图断开 `leaf01 swp3` 到 `spine01` 的链路，再做两项检查。第一条会话变成 `idle`。ping 仍能成功，但只剩经过 `spine02` 的一条路径。
3. 恢复这条上联。引导会核对两条路径和 ping 往返是否恢复。仅凭 ping 成功，无法判断是否还有备用路径。

**可选的路径对比**　每次 ping 成功后，先点击 `traceroute leaf02` 或在 `leaf01` 输入这条命令，再断开或恢复上联。断链前，探测经过 `spine01`，路由表里还列有 `spine02`。断链后，探测经过 `spine02`，路由表里也只剩这一个下一跳。每次探测只能看到本次经过的路径，可对照旁边记录的路由表下一跳判断是否还有其他选择。跳过任一次探测都能完成六步引导。

**复制首次检查复盘**　接回上联并确认两条路径都恢复后，点击「复制首次检查复盘」。摘要列出断链前后的 BGP 和 ping 结果、恢复后的自动检查结果及从头开始的练习链接。已执行的 traceroute 会列出跳点和探测时的路由表下一跳，跳过的探测标为「已跳过」。摘要不含机房设计和终端内容。浏览器限制剪贴板访问时，可选中按钮下方的文本手动复制。

点击「开始双上联中断练习」，练习表格的第一行会记录刚恢复的网络状态。各设备的命令历史、草稿和暂存配置都会保留。需要首次检查复盘的话，请先复制。切换后，「复制引导链接」指向双上联练习的起点。也可以点击「继续自由探索」退出引导。

关闭窗口后可继续上次的引导，直到刷新页面。退出引导会保留当前接线状态与配置。重新开始或从菜单切换练习会清空引导进度和改动。

**[双上联中断练习](https://datahall.qfc.network/?lang=zh&lab=dual-uplink)**　点击链接开始练习，也可以在示例网络的「已配置网络」中点击「双上联中断练习」。先确认两条路径都正常。按提示操作，或在拓扑图上任选一条上联开始。表格逐步记录 BGP 状态、下一跳和 ping 结果。点击「BGP 邻居」「到 leaf02 的路由」或「ping leaf02」，可在 `leaf01` 的终端核对当前结果。

1. 依次断开 `swp3` 和 `swp4`。断开第一条后仍能 ping 通。断开第二条后，两个邻居都变为 idle，到 `10.255.1.2/32` 的路由消失，ping 返回 `Network is unreachable`。
2. 先恢复一条上联。此时只有一个下一跳，已经能 ping 通。再恢复另一条上联，网络才重新具备冗余。

一次恢复两条链路会从初始状态重新记录。关闭窗口后可继续练习，直到刷新页面。退出练习会保留当前接线和配置。

**分享练习结果**　逐条恢复两条上联后，点击「复制双上联复盘」。摘要按实际接线顺序列出五个阶段的 BGP 会话状态、下一跳和 ping 结果，说明何时恢复连通、何时恢复冗余，并附上从头开始的练习链接。

小测中也可以复制复盘。摘要不含小测答案、终端内容或机房设计。若浏览器限制剪贴板访问，可选中按钮下方的文本手动复制。再次断开上联后，需要重新完成练习才可复制新复盘。

**网络状态小测**　逐条恢复两条上联后，点击「选做网络状态小测」。小测使用独立的模拟网络，拓扑图和终端仍显示刚才的练习网络。

查看 `swp3` 和 `swp4` 的 BGP 状态、到 `10.255.1.2/32` 的下一跳以及 ping 结果，判断两条路径是否都可用、只剩一条，或已无法到达 `leaf02`。点击「提交答案」前可以改选，提交后会解释判断依据。

点击「再来一题」切换到另一种网络状态，或点「查看练习记录」回顾五个阶段。返回小测或在同一页面重新打开练习窗口时，题目和选择会保留。开始新练习或刷新页面会清空小测。

**[四题混合排障](https://datahall.qfc.network/?lang=zh&lab=mixed)**　也可在自定义网络的练习窗口选择「四题混合排障」。系统随机排列四种故障，每种出现一次。先看症状，再按下方说明检查路由或 BGP 邻居。

1. 首次判断可选，选定后锁定。「重试本题」清空命令和改动，保留故障和首次判断。直接修复记为未作答，重试也不能补答。
2. 应用修复后查看复盘。只有验证通过时才能进入下一题，判断错误不影响修复结果。「复制本题复盘」只分享当前题，链接会在示例网络中随机抽取同类盲测。
3. 四题都修好后，逐题核对首次判断和原始故障。准确率按答对题数除以已作答题数计算，未作答单列。全部跳过时只显示修复结果，不计算准确率。
4. 点击成绩表下的「复练错题和未作答题」，把判断错误和跳过的题打乱后各练一次。每题都可重新判断并修复。首轮四题全对时，点击「再练一组」即可继续练习。

复练时保留首轮总分，隐藏首轮答案。完成全部修复后，单独显示复练成绩，展开「首轮」可对照两张成绩表。例如，首轮答对 2 题、答错 1 题、跳过 1 题，准确率为 67%（2/3）。复练这两题都答对，复练准确率为 100%（2/2），首轮仍为 67%。

全部修复通过验证后，点击成绩表下的「复制整组复盘」。摘要会逐题列出首次判断、原始故障、判断对错和修复结果，并汇总准确率与未作答题数。完成专项复练后，即使首轮明细处于折叠状态，摘要也会分开列出两轮结果。附带链接会在示例网络中随机开始新一组练习，不含答案或成绩。

摘要不含命令、草稿、设备名、端口、地址或机房信息。若浏览器阻止复制，点击文本框即可全选并手动复制。进入复练或修复再次失效时，整组复盘会隐藏，直到当前组全部通过验证。

「再练一组」会清空两轮成绩，重新打乱四种故障。关闭窗口后重新打开同一机房练习，可继续原有题序、判断和成绩。切换练习或刷新页面会清空进度。

**[去程或回程路由盲测](https://datahall.qfc.network/?lang=zh&lab=route-challenge)**　BGP 会话已建立，但 ping 失败。每次打开链接，系统随机停用叶交换机或脊交换机的直连路由重分发。先在叶交换机检查 BGP 和 ping，再对照两端的路由。去程要在叶交换机查脊交换机的环回前缀，回程要在脊交换机查叶交换机的环回前缀。按钮上标明了设备和前缀。

可在「你的判断」里选择缺失方向。在拥有缺失前缀的交换机上恢复路由发布，保持两端本地 AS 号不变。用 `nv config diff` 核对，再执行 `nv config apply`。双向路由和 ping 恢复后，复盘会结合两个前缀和最初的 ping 结果解释原因。「重新开始」保留当前故障，「下一题」切换方向，两者都会清空改动和判断。盲测与[第 02 题](https://datahall.qfc.network/?lang=zh&lab=case-v1-02)使用独立链接。

**[Waiting for peer 盲测](https://datahall.qfc.network/?lang=zh&lab=peer-challenge)**　叶交换机报告 `Waiting for peer`。分别检查两端邻居，对照脊交换机的本地 AS 号和规划值，再查看该机的全部会话，判断影响范围。可在「你的判断」中选择原因。盲测隐藏提示、参考配置、会话颜色和连通性预览。在修改的交换机上运行 `nv config diff` 核对，再执行 `nv config apply`。

两端本地 AS 号符合规划、目标脊交换机的全部会话建立、双向路由和 ping 恢复后，复盘会解释原始故障并核对你的判断。判断错误不影响修复通过。「重新开始」保留原题，「下一题」切换原因，两者都会清空改动和判断。重新打开链接会随机抽题。

**复制盲测复盘**　修好上述任一盲测后，点击「复制复盘摘要」即可分享原始故障、诊断依据和验证结果。如果选过「你的判断」，摘要还会列出所选答案和对错。两种盲测都验证 BGP、双向路由、两端本地 AS 号和 ping 往返。Waiting for peer 还会检查目标脊交换机的全部计划会话。

摘要里的链接每次都会在示例网络中随机抽题。要让对方复现同一故障，可使用下方的固定题号。摘要不含终端历史和草稿。自定义网络只按设备角色描述证据，省略设备名、端口、地址和 AS 号。若浏览器阻止复制，点击文本框即可全选，手动复制。重新开始、进入下一题或验证再次失败时，复制按钮和文本框都会隐藏。

**[随机故障挑战](https://datahall.qfc.network/?lang=zh&lab=challenge)**　从一次 ping 失败开始。点击「查看 BGP 邻居」「查回程路由」和 ping，在对应设备上收集证据。留意终端提示符，在叶交换机上暂存修复，用 `nv config diff` 核对，再执行 `nv config apply`。两端本地 AS 号应保持不变。挑战中隐藏会话颜色和参考文件。修复后会显示原因与验证结果。「重新开始」重试本题，「下一题」换一种故障。重新打开随机挑战会重新抽题。

卡住时点击「查看提示」，先看要在哪台交换机上查哪个端口、哪些字段。再点「如何解读输出」，根据当前网络状态理解检查结果。断开或恢复链路、应用配置后，记得重新运行检查，查看最新输出。打开提示不会执行命令。重新开始或切题时，两步提示都会收起。

遇到 `Bad peer AS` 时，展开「如何解读输出」，分别点击两个邻居检查按钮。例如[第 15 题](https://datahall.qfc.network/?lang=zh&lab=case-v1-15)的两端是 `leaf02 swp4` 和 `spine02 swp2`。查看 `remote-as` 行，`operational` 列是对端实际的 AS 号。`applied` 列若为数字，应与实际值一致。若为 `external`，对端的 AS 号应与本地不同。检查保留终端草稿，已暂存的修复在应用前不会改变检查结果。

要体验 `Interface down`，打开[第 15 题](https://datahall.qfc.network/?lang=zh&lab=case-v1-15)，点击 `leaf02` 与 `spine02` 之间的连线将其断开。依次展开「查看提示」「如何解读输出」，分别点击两个接口检查按钮，在对应设备运行 `nv show interface <端口> link`。断线时两端都显示 `admin-status up` 和 `oper-status down`。如果某一端显示 `admin-status down`，说明该端口未启用。再次点击连线即可恢复连接，继续排查原来的故障。

要复现 `Waiting for peer`，在[第 15 题](https://datahall.qfc.network/?lang=zh&lab=case-v1-15)中选择 `spine02`，依次执行 `nv unset vrf default router bgp neighbor swp2` 和 `nv config apply`。先查看叶交换机的 BGP 邻居，再点「查看提示」→「如何解读输出」→「查看 spine02 swp2 的邻居」。脊交换机会提示没有配置 BGP 邻居。重新开始本题后，在 `spine02` 上改用 `nv unset router bgp autonomous-system` 和 `nv config apply` 删除本地 AS 号。再次检查对端，可看到 `session-state idle` 和 `last-reset-reason No local AS`。重新开始即可恢复原题。

[第 02 题](https://datahall.qfc.network/?lang=zh&lab=case-v1-02)中，BGP 会话已建立，但脊交换机没有回程路由。依次展开「查看提示」「如何解读输出」，在 `leaf01` 上运行两项检查。先在环回接口上找 `10.255.1.1/32`，再查本机 BGP 表中是否有该前缀。如果环回接口上只有 `127.0.0.1/8`，说明缺少规划的地址。如果规划地址存在但 BGP 表里没有该前缀，请检查直连路由重分发。即使 `sent-prefixes` 大于零，也要核对具体前缀。

要体验去程故障，打开[第 19 题](https://datahall.qfc.network/?lang=zh&lab=case-v1-19)。先选 `spine02`，运行 `nv unset interface lo ip address` 和 `nv config apply`。再选 `leaf04`，运行 `nv set vrf default router bgp address-family ipv4-unicast redistribute connected` 和 `nv config apply`。此时回程路由已恢复，ping 仍不通。依次展开「查看提示」「如何解读输出」，先确认 `leaf04` 的路由表中没有 `10.255.2.2/32`，再查看 `spine02` 的环回地址。此时只剩 `127.0.0.1/8`。在 `spine02` 上运行 `nv set interface lo ip address 10.255.2.2/32` 和 `nv config apply`，再验证 ping。如果规划地址已存在但叶交换机没有路由，请检查脊交换机的直连路由重分发。

想和别人练同一道题，可以直接打开[第 18 题](https://datahall.qfc.network/?lang=zh&lab=case-v1-18)，也可以在双柜 GB300 示例的 24 道挑战中点击「复制本题链接」。如果浏览器阻止复制，点击按钮下方的链接框即可全选，手动复制。链接只带语言和题号。即使已经修好，打开时仍从原始故障开始，不带命令、配置改动、断链状态或机房布局。自定义网络的挑战仅供本地练习。

修好带题号的示例挑战后，点击「复制复盘摘要」，即可分享原始故障原因、BGP 会话、回程路由、ping 往返和本地 AS 号的验证结果，以及同题链接。点击时按当前界面语言生成，不含命令、终端记录或个人机房信息。若浏览器阻止复制，点击文本框即可全选，手动复制。想让对方独立排查时，只需点击「复制本题链接」。

**终端草稿**　切换设备或点击检查项时，每台设备都会保留尚未执行的命令。按 ↑ 翻阅历史，按 ↓ 越过最新一条记录即可回到草稿。直接执行调出的历史命令后，草稿也会恢复。重新开始、从菜单切换练习或换题时，所有草稿都会清空。关闭窗口会保留草稿，直到刷新页面。

**继续操作**　终端上方的设备列表中，「草稿」表示有尚未执行的命令，「待应用」表示交换机有暂存的配置改动。同一台设备可以同时显示两种状态。点击设备名即可把光标移回对应终端，即使之前在翻阅历史命令，也能直接回到草稿。点击不会执行命令。

**核对待应用配置**　暂存改动后，点击「核对待应用配置」。总览按交换机列出相对当前生效配置的新增项（`+`）和删除项（`-`），与逐台运行 `nv config diff` 的结果一致，不含未执行的草稿。从总览返回对应终端后，可单独应用或放弃这台交换机的改动。其他交换机的暂存配置会保留。

**预览 BGP 和连通性**　在引导练习和编号挑战题中，暂存配置后点击「预览 BGP 和连通性」，对比当前和预计的结果。目标脊交换机能否学到返回叶交换机环回地址的路由？叶交换机能否收到 ping 回包？例如，恢复直连路由重分发后，两项都可能恢复正常，而 BGP 会话始终保持连接。只有已应用的配置参与判题。

如果目标链路任一端当前或预计的本地 AS 号与规划不符，预览会为该交换机增加一行。行标题标明规划值，可与「当前」「预计」两列对照。「未配置」表示该交换机没有本地 AS 号。即使 ping 已通，两端的本地 AS 号也要符合规划才能过关。

如果已应用的本地 AS 号有误或被删除，两种 `Waiting for peer` 练习都会显示两端的 AS 号检查按钮。在「脊交换机缺少本地 AS 号」中，展开「查看提示」可核对规划值。两种盲测都在「你的判断」上方列出规划值。路由盲测可在终端直接查询本地 AS 号。在其他 BGP 练习中，依次展开「查看提示」「如何解读输出」即可查看规划值。可点击 AS 号检查按钮或直接在对应设备终端运行 `nv show router bgp`。查看 `autonomous-system` 行的 `applied` 列，空白表示未配置。检查会保留草稿和暂存改动。

在已配置或空白实验中，点击「预览 BGP 会话」。两种预览都会列出预计建立或中断的会话及两端端口。预览只代入当前交换机的暂存改动，其他交换机沿用生效配置。修改暂存配置或切换链路时，预览会更新。

**免账号练习**　[打开两柜 GB300 练习环境](https://datahall.qfc.network/?lang=zh&lab)，在 `leaf01` 上分别运行 `nv show vrf default router bgp neighbor` 和 `ping leaf02`。每一步都重新运行这两条命令。

1. 初始两条上联均为 `established`，能收到 3 个回复。
2. 点击 `leaf01` 到 `spine01` 的连线。此时 `swp3` 变为 `idle`，仍能通过 `spine02` 通信。只看 ping 会漏掉这次故障。
3. 再断开 `leaf01` 到 `spine02` 的链路。两个邻居都变为 `idle`，ping 提示 `Network is unreachable`。
4. 点击「恢复全部链路」，确认两条会话恢复，ping 再次收到 3 个回复。

**修复邻居**　在同一窗口选择「修复缺失的邻居」，在 `leaf01` 上对照 `nv config show -o commands` 与 `cat /home/cumulus/datahall/fabric.txt`。输入 `nv set vrf default router bgp neighbor swp3 remote-as external`，用 `nv config diff` 检查，再执行 `nv config apply`。确认 `swp3` 会话已建立，并用 `ping spine01` 验证。

**对比 ping 失败的六种原因**　点击 BGP 查看叶交换机的邻居详情，点击「回程路由」在脊交换机上查找返回叶交换机的路由，再点击 Ping 检查往返连通性。

- [脊交换机缺少邻居](https://datahall.qfc.network/?lang=zh&lab=missing-peer)。上联正常，`leaf01 swp3` 显示 `Waiting for peer`，`spine01 swp1` 未配置邻居。分别点击 AS 号按钮，确认 `leaf01` 为 65101，`spine01` 为 65200。在 `spine01` 执行 `nv set vrf default router bgp neighbor swp1 remote-as external` 和 `nv config apply`。
- [脊交换机缺少本地 AS 号](https://datahall.qfc.network/?lang=zh&lab=missing-local-as)。`leaf01` 同样显示 `Waiting for peer`，但 `spine01 swp1` 的邻居仍在，状态为 `idle`，原因是 `No local AS`。在 `spine01` 上执行 `nv set router bgp autonomous-system 65200`，预览后再应用。
- [上联端口未启用](https://datahall.qfc.network/?lang=zh&lab=disabled-uplink)。BGP 报 `Interface down`。分别点击两端的接口按钮，运行 `nv show interface <端口> link`。两端的 `oper-status` 都是 `down`，只有 `spine01` 的 `swp1` 显示 `admin-status down`。在 `spine01` 上执行 `nv set interface swp1` 和 `nv config apply`。
- [上联正常，BGP 未建立](https://datahall.qfc.network/?lang=zh&lab=as-mismatch)。接口正常，邻居停在 `idle`。查看 `Bad peer AS` 和 `remote-as`，会发现对端使用 65200，叶交换机却配置了 65201。
- [BGP 正常，ping 不通](https://datahall.qfc.network/?lang=zh&lab=missing-route)。会话已建立，但 `sent-prefixes` 为 0。请求能到达脊交换机，回复却找不到返回 `10.255.1.1/32` 的路由。需在叶交换机恢复直连路由发布。
- [去程路由缺失](https://datahall.qfc.network/?lang=zh&lab=forward-route)。BGP 会话已建立，`spine01` 有返回 `10.255.1.1/32` 的路由。点击「去程路由」，可以看到 `leaf01` 缺少到 `10.255.2.1/32` 的路由，ping 报 `Network is unreachable`。展开「查看提示」，检查 `spine01` 的环回地址。地址仍在，需要在 `spine01` 上恢复直连路由发布。

在缺少本地 AS 号的练习中，点击「spine01 的 BGP 会话」查看全部四个邻居。暂存 AS 号后，预览应显示会话从 0/4 恢复到 4/4。先断开 `leaf04` 与 `spine01` 的线缆，预计值会降到 3/4。此时执行 `nv config apply`，从 `leaf01` 发起的 ping 已通，但仍有一条会话未建立。点击列出的端口查看原因，重新接上线缆，确认会话恢复到 4/4。

修复上联后，点击 `leaf01` 和 `spine01` 之间的线缆将其断开。此时两端都显示 `admin-status up` 和 `oper-status down`。再次点击线缆恢复连接，确认 BGP 回到 `established`，ping 显示 `3 received`。

去程和回程故障都能用 `nv set vrf default router bgp address-family ipv4-unicast redistribute connected` 修复。应在拥有缺失前缀的交换机上执行。展开「查看提示」可把命令填入对应的终端。按回车暂存，用 `nv config diff` 检查并执行 `nv config apply`。确认所有检查均通过，同时保留两端原定的本地 AS 号。

**EVPN 与 VXLAN**　打开 [EVPN 练习](https://datahall.qfc.network/?lang=zh&lab=evpn)。两台主机分别通过 `leaf01` 和 `leaf02` 接入 VLAN 10，共用 172.16.10.0/24。在 `r04c01n1` 上 `ping 172.16.10.12` 不通。在两台叶交换机上对比 `nv show evpn vni` 和 `nv show bridge domain br_default vlan-vni-map`，规划见 `cat /home/cumulus/datahall/evpn-practice.txt`。在 VNI 与规划不符的那台上执行 `nv set bridge domain br_default vlan 10 vni 10` 和 `nv config apply`，再用 `nv show evpn vni 10` 确认远端 VTEP 并重新 ping。「下一题」会换一处故障：到脊交换机的 EVPN 地址族、接入 VLAN、隧道源地址或 EVPN 开关。这时先用 `nv show vrf default router bgp address-family l2vpn-evpn route` 看对方的路由有没有收到，再把 `nv config show` 和规划对比。这层叠加网络只用于练习，GPU 后端网络本身是纯三层，`evpn-practice.txt` 不在导出文件里。

**EVPN 对称路由**　打开 [EVPN 跨子网路由练习](https://datahall.qfc.network/?lang=zh&lab=evpn-l3)。`r04c01n1` 经 `leaf01` 接入 VLAN 10 的 172.16.10.0/24，`r04c02n1` 经 `leaf02` 接入 VLAN 20 的 172.16.20.0/24。每台主机把 172.16.0.0/16 路由到所在叶交换机的 SVI，两台叶交换机在租户 VRF `RED` 里经三层 VNI 4001 在子网间路由。在 `r04c01n1` 上 `ping 172.16.20.12` 不通。在两台叶交换机上顺着报文依次查看 `nv show vrf`、`nv show vrf RED evpn`、`nv show vrf RED router rib ipv4 route` 和 `nv show vrf default router bgp address-family l2vpn-evpn route`，规划见 `cat /home/cumulus/datahall/evpn-practice.txt`。第一题两台叶交换机的三层 VNI 编号不同，互相不导入对方的路由。在不一致的那台上执行 `nv set vrf RED evpn vni 4001` 和 `nv config apply`，再从主机 `traceroute 172.16.20.12`，可以看到两个网关和对端主机三跳。「下一题」会换一处故障：SVI 所属 VRF、网关地址、三层 VNI 本身或脊交换机的 EVPN 地址族。

**RoCE 与自适应路由**　打开 [RoCE 练习](https://datahall.qfc.network/?lang=zh&lab=roce)。除两处设置外，每台交换机都已应用 `roce-practice.txt`。逐台运行 `nv show qos roce` 比较 mode，再在叶交换机上对照 `nv config show -o commands` 和 `cat /home/cumulus/datahall/roce-practice.txt`。在发现差异的交换机上用 `nv set` 修正并执行 `nv config apply`。六台交换机全部为无损模式、十六个规划上联端口全部启用自适应路由时完成。「下一题」会换两处设置：可能整台没开 RoCE，或整机关闭了自适应路由，用 `nv show router adaptive-routing` 可以看到。练习只检查配置，不发送 RoCE 流量。

**从空白开始**　逐台选择交换机，输入该机的参考命令，或用 `nv config patch /home/cumulus/datahall/fabric.txt` 暂存整份参考配置。每台都要执行 `nv config apply`。两柜示例应建立 8 条 BGP 会话。切换练习或重新开始会清空本次改动；关闭窗口会保留，直到刷新页面。

**导出文件**　两份示例均通过离线检查，真实导入暂缓。点击上方导出表中的机房链接，进入「设计 → 动手实验」，选择第一个平面，每柜一台主机，保留默认镜像。GB300 保持默认设置，Vera Rubin 勾选启动时应用网络配置。下载后可用上面的命令在本地比对。

导入时保留带外管理和 DHCP，核对表中数量时排除管理节点和管理链路。启动后检查主机的 Netplan 文件和交换机的两个命令文件。GB300 只保存交换机命令。Vera Rubin 还需核对配置是否应用成功、BGP 邻居是否建立、主机之间能否互通。
