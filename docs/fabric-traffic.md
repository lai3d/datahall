# When one cable changes the bandwidth limit

Open the [GB300 example](https://datahall.qfc.network/?lang=en#layout=1,2,gb300:3.3,ib:4.5-5.5-6.5,cdu:3.5,rpp:7.5,crah:8.5) and choose **Drill → InfiniBand failure drill → Check for congestion**.

1. Leave the send rate at 100% and choose **NICs on other leaves**. Each of four leaves serves 18 NICs. Each NIC offers 800 Gb/s. The 18 links to the spine can carry the full 14,400 Gb/s per direction.
2. At Leaf 1 choose **One link to Spine 1** and simulate the failure. All 72 NICs still reach one another. Now 17 live links offer 13,600 Gb/s and demand is 105.88% of capacity. The N+1 table checks connectivity and still passes for inter-switch links.
3. Choose **Try 94% per NIC**. Each NIC offers 752 Gb/s, so the bundle needs 13,536 Gb/s. At 95% it needs 13,680 Gb/s, too much for the remaining links.
4. Return to 100% and choose **All other NICs**. Only 54 of the 71 peers are remote. The heaviest trunk now carries 14,400 × 54 / 71 Gb/s of demand, below the 13,600 Gb/s limit.
5. Take the entire spine offline. The drill reports four disconnected groups and withholds the damaged plane’s bandwidth estimate. Restore it to rerun the comparison.

Try the [400G Spectrum-X example](https://datahall.qfc.network/?lang=en#layout=4,2,gb300:3.3,sx:4.5-5.5-6.5,cdu:3.5,rpp:7.5,crah:8.5,@f:1_rail_sx) with two independent planes. Each plane has the same percentages in this example at half the rate. The [catalog](../spec/catalog.json) supplies the NIC speeds. See the [InfiniBand](network-review-2026-12-18.md) and [Spectrum-X](spectrum-x-review-2026-12-19.md) planning notes.

## Find the switches in 3D

With the GB300 example still at step 2, turn on **Follow the busiest direction in 3D**. The scene isolates one bundle. Arrows point from Leaf 1 at R06_C05, slot 1, to Spine 1 at R06_C07, slot 1. The colored frames on the rack fronts mark those switches. When several directions tie, the table and scene pick the same one.

- **Red** means this direction exceeds capacity. At 100% offered load the 17 live links reach 105.88%.
- **Amber** means a parallel link is missing and the remaining links can carry the demand. At 94% offered load they reach 99.53%.
- **Purple** means the highlighted bundle has its full link count and carries the demand. A receiving NIC can still be overloaded. Read the NIC row separately.

Close the congestion exercise or clear the checkbox to return to the switch selected in the fault controls. The trace pauses at zero demand or when the plane disconnects. A hypothetical plan with unavailable slots has no 3D trace. The overlay changes neither the layout nor its wiring.

## What the calculation means

- Use the selected phase and one plane of one GPU type. The [connectivity drill](../web/src/fabric-drill.ts) accounts for missing slots, failed switch racks and the selected fault. The complete-plan option explicitly assumes all planned switches are installed and online. The model counts every planned compute NIC in the phase.
- Each sender distributes a constant unicast rate equally among the eligible NICs. The all-peer case excludes the sender. Same-leaf traffic consumes receive capacity without using a trunk. When only remote NICs are eligible, smaller leaves can receive more traffic per NIC.
- The [routing model](../web/src/fabric-traffic.ts) groups destinations by leaf. At each hop it splits traffic evenly over the surviving logical links that reduce the remaining hop count by one. Each direction of a bundle has independent capacity equal to its live link count times port speed. Only one direction is shown when several share the peak.
- The largest whole-percent setting that fits respects both the busiest link and the busiest receiving NIC. The slider changes offered demand. It has no effect on the wiring, saved designs, exports or power-on checks.
- This teaching model assumes ideal splitting over the connectivity graph. It omits routing policies, hashing, queues, bursts, protocol overhead and switch internals. It cannot predict application throughput, latency or packet loss.

## 中文示例

打开 [GB300 示例](https://datahall.qfc.network/?lang=zh#layout=1,2,gb300:3.3,ib:4.5-5.5-6.5,cdu:3.5,rpp:7.5,crah:8.5)，进入「演练 → InfiniBand 故障演练 → 检查网络拥塞」。保留默认的跨叶流量和 100% 发送速率。

1. 选择叶交换机 1，模拟断开一条到脊交换机的上联。72 块网卡仍互通，但这个方向的带宽从 14,400 降到 13,600 Gb/s，需求达到容量的 105.88%。
2. 把每块网卡的发送速率降到 94%，需求降至 13,536 Gb/s。调到 95% 会再次超出容量。
3. 恢复到 100%，把目的地改为所有其他网卡。每块网卡的 71 个对端里只有 54 个需要走上联，剩余带宽足够。
4. 改为模拟整台脊交换机故障。此时网络分成四组，需先恢复连通才能重新评估带宽。

在第 1 步断开上联后，勾选「在 3D 机房中跟踪最繁忙方向」。箭头从 R06_C05 的槽位 1 指向 R06_C07 的槽位 1，机柜正面的彩框标出对应交换机。此时链路为红色，表示所示方向的需求超过容量。降到 94% 后，链路负载降至 99.53%，颜色变橙，表示少了一条链路但带宽够用。恢复断开的链路后变为紫色。网卡接收负载仍需单独查看。

取消跟踪或收起拥塞演练即可回到原先选中的交换机。零流量、断网和假设补齐设备的方案都不显示跟踪箭头。

也可以试用 [400G Spectrum-X 示例](https://datahall.qfc.network/?lang=zh#layout=4,2,gb300:3.3,sx:4.5-5.5-6.5,cdu:3.5,rpp:7.5,crah:8.5,@f:1_rail_sx)。演练按每个平面独立计算，逐跳将流量均分到最短路径上的可用链路。两个方向的容量独立。结果用于解释网络拥塞，未模拟突发、排队和协议开销，不能用来预测实际吞吐量。
