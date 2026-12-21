# Walk the aisles

Open the [eight-rack hall](https://datahall.qfc.network/?lang=en#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:4.5-5.5,ib:6.5-7.5,rpp:8.5-9.5,crah:10.5-11.5) on desktop. In **Drill**, choose **Walk the aisles** below the failure checks. The visit is read-only. You can inspect the design with power on or off.

## Follow the cooling load

1. Use **Go to equipment** to face R04_C05. The center mark picks the first device along your line of sight. This GB200 draws 125 kW in the model. Its liquid share of 85% places 106.25 kW on a coolant distribution unit (CDU).
2. Click **R06_C05** next to **Coolant from**. This CDU serves one rack. Visit R06_C06 to see the other seven racks using 743.75 kW of its 800 kW capacity.
3. Press **Esc** to return to the editor. In Drill, mark R06_C05 as failed. Walk the aisles again. If you had an equipment selection, it takes priority at entry. Choose R06_C06 in the menu to see what changed.
4. The remaining CDU now serves all eight racks. It needs 850 kW and can remove 800 kW. The red meter and the 50 kW shortfall indicate an overload. Visit the first GPU rack again to check its new coolant source. Return to the editor and restore the failed CDU.

## Controls and limits

- Move with **W A S D** or the on-screen buttons. Drag or use the arrow keys to turn and look up or down. **Reset view** returns to your starting position.
- The arrow on the floor plan represents your position and heading. White outlines the device in the center of the view. Pink marks failed equipment and supply alerts. The IDs match the layout export.
- Moving stops at the floor boundary and occupied cells, including both halves of wide racks. Faded devices still occupy their footprints. The menu jumps to an open position beside a device and disables stops with no adjacent space. A jump does not establish a walking route.
- The shell, lighting, eye height and clearance are illustrative. This view uses the current phase and equipment failures in the editor. Load is modeled demand, including while the hall is off. The separate A/B power, loop, network and temporary equipment exercises do not reroute these supplies.
- Closing restores the editor camera. Changing to a different shared hall ends the visit. Navigation never edits or saves the design.

## 中文示例

在桌面浏览器打开[八柜机房](https://datahall.qfc.network/?lang=zh#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:4.5-5.5,ib:6.5-7.5,rpp:8.5-9.5,crah:10.5-11.5)，进入「演练」，在故障演练下方选择「走进机房」。通电前后都可以巡检。

1. 用「前往设备」找到 R04_C05。该 GB200 的功耗为 125 kW，液冷占 85%，需要 CDU 带走 106.25 kW 的热量。
2. 点击「冷却液来自」旁的 R06_C05。这台 CDU 只接了一柜。再看 R06_C06，它接了另外七柜，负载为 743.75 kW，额定容量为 800 kW。
3. 按 Esc 返回编辑器，在故障演练里选中 R06_C05 并「标记故障」。再次走进机房，查看 R06_C06。它要承担全部八柜的 850 kW 热负载，超出容量 50 kW。回到 R04_C05 核对供液来源。巡检结束后可在编辑器恢复故障设备。

WASD 或屏幕按钮控制移动，拖动画面或用方向键转动视角。「重置视角」回到巡检起点。小地图上，箭头表示位置和朝向，白框表示准星对准的设备，粉色表示故障或供给告警。进入时优先查看选中的设备，其次是告警设备。

双宽机柜占两格。故障设备和后续阶段的设备仍保留占地。菜单可以直接跳到设备旁的空位，四周没有空位时无法跳转。跳转不代表存在可步行的路线。机房外壳、照明、人眼高度和通行间距仅作示意，不能用来校核工程通道。

巡检按当前阶段和设备故障显示估算负载。A/B 供电、液冷回路、网络演练和设备参数试算各自独立。按 Esc 退出后恢复原视角，布局和演练状态保持不变。
