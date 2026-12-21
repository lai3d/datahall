# Front-end and storage links

Open [eight compute racks and one storage rack](https://datahall.qfc.network/?lang=en#layout=3,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,stor:2.5,@2:2.5). Under **Drill**, expand **Front-end and storage networks**. The layout omits support equipment to isolate the networking exercise. Both checks work in a hall that cannot power on.

The front-end example connects each compute rack to a shared gateway. The storage example connects the same compute racks to a separate pool of storage links. All rates and counts are editable **exercise assumptions**. The examples deliberately start exactly at the shared bandwidth limit so the effect of a single loss is visible. They make no claims about any vendor’s equipment.

| One-way exercise | Front end | Storage |
| --- | ---: | ---: |
| Demand per compute rack | 25 Gb/s | 100 Gb/s |
| Links per compute rack | 2 × 25G | 1 × 100G |
| Shared links | 2 × 100G per hall | 2 × 400G per storage rack |
| Eight-rack demand | 200 Gb/s | 800 Gb/s |
| Shortfall with one compute link down | 0 Gb/s | 100 Gb/s |
| Shortfall with one shared link down | 100 Gb/s | 400 Gb/s |

Select **Try the extra links** in each network. The front end gains a third gateway link. Storage gains a second link on each compute rack and a third link on the storage rack. Both networks now have enough bandwidth after either single loss. Choose **Design → Phase 1** and return to Drill. The storage rack belongs to phase 2, so the storage exercise flags the missing endpoint. Return to all phases to recover the previous assumptions.

## Calculation

For each compute rack, take the smaller of its demand and its own live access capacity. Add these usable rates across the current phase. A rack with a spare link cannot donate that link to a neighbor. The gateway pools its links across the hall. Storage pools all live links across the storage racks in view. Carried traffic is the smaller of usable compute demand and shared capacity. Each failure row starts from the original configuration and drops one link on the indicated side.

To survive a single loss, round up demand divided by link speed and add one link at each independently provisioned end. For storage, divide the required shared count, including its one spare, equally across the visible storage racks and round up per rack. The trial adds only missing links and preserves any extra ones already entered.

This is a one-way capacity check under ideal balancing with unlimited internal switching. It omits protocol overhead, path policies, storage media speed, switch failures and simultaneous failures. Inputs are local to the exercise. They never consume back-end ports, buy switches, change the power model or enter saved layouts or exports.

## 中文示例

打开[八台计算机柜和一台存储机柜](https://datahall.qfc.network/?lang=zh#layout=3,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,stor:2.5,@2:2.5)，在「演练」里展开「前端与存储网络」。这份布局省略了配套设备，未通电也能做练习。两张网独立计算，所有速率与链路数都是可调的教学假设。

前端每台计算机柜需要 25 Gb/s，两条 100G 网关链路刚好满足总需求。断开一条网关链路后，缺口为 100 Gb/s。存储侧每台计算机柜需要 100 Gb/s，断开一条 400G 存储链路后，缺口为 400 Gb/s。两种故障分别计算。点击「试加所缺链路」，再核对两端的缺口。

到「设计」切回第 1 阶段，再回到「演练」。存储机柜到第 2 阶段才上线，前端链路仍可单独检查。切回全部阶段，刚才的试算参数仍然保留。试算按单向流量和理想均衡计算，不包括存储介质速度、协议开销或多点故障，也不改变机房布局和通电检查。
