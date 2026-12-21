# How many jobs fit in eight GB200 racks?

[Open the eight-rack example](https://datahall.qfc.network/?lang=en#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:4.5-5.5,ib:6.5-7.5,rpp:8.5-9.5,crah:10.5-11.5). In **Design**, expand **How many jobs fit?** Keep the sample demand of nine concurrent jobs, each using 64 GPUs. These are hypothetical jobs.

The eight racks each contain 72 GPUs. Both supply and demand total 576 GPUs. Whether the last job fits depends on where its GPUs can sit.

| Reading | Within one rack per job | Across matching racks |
| --- | ---: | ---: |
| Whole jobs that fit | 8 | 9 |
| Unused GPUs | 64 | 0 |
| Compute racks needed | 9 | 8 |
| Additional compute racks needed | 1 | 0 |

1. Enter **2** in the job field. Within a rack, job 2 uses positions 1–64 in `R04_C06`. Each rack has eight GPUs left over. Job 9 cannot fit in any of them.
2. Check **Allow a job to span racks**. Job 2 now uses the last eight positions in `R04_C05` and the first 56 in `R04_C06`. Job 9 uses positions 9–72 in the last rack.
3. Clear the checkbox and preview a new hall at 2 MW. Nine GB200 racks occupy 18 cells including support equipment and draw about 1.41 MW in the model. Check N+1 and preview again to see the effect of extra support. Only complete layouts that pass the power-on checks can replace the hall. You can undo the layout change.
4. Try Vera Rubin with the same nine single-rack jobs and N+1 off. The existing GB200 racks do not count. At 2 MW the generator fits eight Vera Rubin racks. Raise the utility feed to 5 MW for a new preview with all nine.

For a changing workload, [compare hourly counts with the peaks between them](workload-trace.md).

## How to read the comparison

For one rack with *R* accelerators and a job size *S*, the local rule fits ⌊R / S⌋ whole jobs per rack. If *S* exceeds *R*, adding more racks cannot help. With splitting enabled, *N* matching racks fit ⌊N × R / S⌋ jobs. The table stops at the requested job count. Idle capacity includes both unused racks and unused positions in partially occupied racks.

Only active racks of the selected model through the viewed phase count. A double-width cabinet is one rack. CloudMatrix uses NPUs. The inspector assigns logical positions in row and column order, starting at 1 in each rack. Server boundaries, physical device IDs, memory requirements and network throughput are outside this estimate. A power-on failure still prevents operation.

The preview uses the selected model for a new hall at the current utility feed. It includes power, cooling and switch equipment. Applying it replaces all phases and resets the fabric and failure drill. The job inputs stay in the panel for this session. Share links and saved designs carry the layout only.

## 中文示例

[打开八柜示例](https://datahall.qfc.network/?lang=zh#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:4.5-5.5,ib:6.5-7.5,rpp:8.5-9.5,crah:10.5-11.5)，在「设计」里展开「机房能同时容纳多少个任务？」。假设 9 个任务同时运行，每个要 64 张 GPU。8 个 GB200 机柜每柜有 72 张，共 576 张，正好等于需求。

1. 输入任务编号 2。要求单柜时，任务 2 占用 `R04_C06` 的 1–64 号位置。每柜剩 8 张，总共空闲 64 张，但没有一个机柜放得下任务 9。
2. 勾选「允许单个任务跨柜」。任务 2 会使用 `R04_C05` 的最后 8 张和 `R04_C06` 的前 56 张。任务 9 可用最后一柜的第 9–72 张。
3. 取消跨柜，在 2 MW 市电下预览新机房。9 个 GB200 机柜加上配套设备共占 18 格，模型估算总功率约 1.41 MW。再勾选 N+1，重新预览并比较。只有能容纳全部任务且通过通电检查的方案可以应用。替换后可撤销布局变更。
4. 改选 Vera Rubin，保持单柜、关闭 N+1。现有 GB200 机柜不计入容量。2 MW 下只能生成 8 柜，把市电调到 5 MW 再预览，就能放下 9 柜。

只统计所查看阶段内可用的同型号机柜，双宽柜按一柜计算，CloudMatrix 按 NPU 计数。每柜的逻辑编号从 1 开始，先按排、再按列分配。计算假设设备空闲，未考虑服务器边界、物理卡号、显存和网络吞吐量。机房通电检查仍然独立生效。

预览会按所选型号和当前市电另建一座机房，包含供电、散热和交换设备。应用时会替换所有阶段，重置网络拓扑和故障演练。任务参数只留在当前页面，保存和分享的内容仍为布局。

还可以[用一天的任务记录对比整点值与小时内峰值](workload-trace.md#中文示例)。
