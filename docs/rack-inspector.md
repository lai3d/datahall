# Inside a rack

Open the [rack examples](https://datahall.qfc.network/?lang=en#layout=5,5,gb300:4.3,helios:6.3~2,ib:8.3,kyber:10.3,vr200:12.3). Choose the GB300 rack or its device button. In **Inside the rack**, select **Inspect rack in 3D**. The examples deliberately omit support equipment. Exploring a rack needs no power.

## Three things to try

1. **Where do 72 GPUs fit?** The GB300 starts with one compute tray pulled forward. Select **Inspect this unit alone**. Four green packages represent GPUs and two gold packages represent CPUs. Now select **Show full rack**. There are 18 compute trays, giving 18 × 4 = 72 GPUs. Use the step buttons to move between the two groups of compute trays on either side of the NVLink switch trays.
2. **Which switches connect racks?** Select an NVLink tray, then a management switch. Both serve different roles from the separate InfiniBand rack. Close the viewer and pick that rack. Its two switches expose 2 × 144 = 288 logical ports. The indicators represent logical ports. A single physical connector may carry more than one link.
3. **What changes on a different rack?** Compare the Vera Rubin power shelves with the GB300 shelves. The catalog has four 3U shelves with six power supplies each in the former and eight shelves with six supplies each in the latter. Their ratings give capacity. Use the hall’s separate IT power estimate for demand.

Drag to orbit, or focus the 3D view and use the arrow keys. Click an exposed unit to select it. The component buttons and previous/next buttons offer the same selections without using the canvas. The slider retracts or extends the selected unit. **Reset view** restores the camera. **Escape** closes the dialog and returns to the original selection.

## Scope

The [catalog](../spec/catalog.json) supplies quantities for GB200, GB300, Vera Rubin, DGX B200, Helios, MI355X, CloudMatrix 384, Quantum-X800 and both Spectrum-X switch rack types. See the [component review](rack-parts-review-2026-12-18.md) and [Spectrum-X review](spectrum-x-review-2026-12-19.md). Racks without a documented parts list, including Kyber, have no interactive close-up.

Rack faces share the same top-to-bottom ordering with the close-up. Missing heights, board layouts, positions, handles, indicator grids, spacing and travel are illustrative. A colored package stands for a listed accelerator or CPU. The comparison uses catalog quantities even when the temporary [equipment trial](equipment-assumptions.md) is active. Changing the view never edits the layout, slot assignment, capacity calculations or exported geometry. If a second WebGL context is unavailable, parts and totals remain accessible as text.

## 中文示例

打开[机柜示例](https://datahall.qfc.network/?lang=zh#layout=5,5,gb300:4.3,helios:6.3~2,ib:8.3,kyber:10.3,vr200:12.3)，选中 GB300 或点设备栏里的 GB300，在「机柜里有什么」下打开「近看 3D 机柜」。示例省略了供电和散热设备，未通电也能查看。

- 在「计算托盘」中选择「单独查看所选部件」。绿色代表四颗 GPU，金色代表两颗 CPU。返回整柜，18 个托盘各有 4 颗 GPU，共 72 颗。用左右按钮切换到第 10、11 块计算托盘，观察中间的 NVLink 交换托盘。
- 切换到管理交换机，再关闭近景，选中独立的 InfiniBand 机柜。两台交换机每台 144 个逻辑端口，合计 288 个。机柜内互联和管理端口都不计入跨柜 GPU 网络。
- 对比 Vera Rubin 与 GB300 的电源架。前者有 4 个，后者有 8 个，每个都有 6 台电源。电源架额定值表示供电能力，计算机房需求时看 IT 功耗。

拖动或用方向键旋转，点击部件或通过列表切换，滑块可将部件收回或抽出。按 Esc 关闭。近景只覆盖有部件清单的型号。数量来自目录，位置、尺寸和内部布局仅作示意。查看和切换部件不影响机房布局、通电检查或导出。
