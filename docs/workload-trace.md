# What can a snapshot miss?

[Open the eight-rack example](https://datahall.qfc.network/?lang=en#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:4.5-5.5,ib:6.5-7.5,rpp:8.5-9.5,crah:10.5-11.5). Under **Design → How many jobs fit?**, expand **Check hourly demand · CSV**. The [built-in day](../web/src/helios-uranus.csv) comes from a GPU job log. The eight GB200 racks are a hypothetical target for those jobs.

## Compare the same day two ways

A rack holds four whole 16-GPU jobs with eight GPUs left over. Eight such racks hold 32 jobs if each job stays within a rack, or 36 when a job can span racks.

| Reading | At the start of each hour | Peak within each hour |
| --- | ---: | ---: |
| Largest concurrent job count | 36 | 37 |
| Hours over the single-rack limit | 4 | 9 |
| Hours over the split-job limit | 0 | 1 |

1. The slider opens on the first hour with the highest peak. At 16:00 there were 36 active jobs. At 16:09:33 the count reached 37. The lower section of each bar shows the starting count. The top section adds the increase to the peak.
2. Choose **Use start (36)**. The planner shows 576 GPUs in demand. Splitting jobs takes eight racks.
3. Reopen the hourly view and choose **Use peak (37)**. Demand rises to 592 GPUs. The planner needs ten racks with whole jobs or nine with splitting. Enable splitting and preview the new hall to check the power and space requirements.
4. Reopen the chart and move the slider with the arrow keys. A brief shortfall counts as one affected hour. That count measures neither outage duration nor the number of queued jobs.

This comparison holds the viewed phase and selected rack model fixed for the day. It assumes each matching rack is free. Power-on checks still apply independently. A recorded job interval says nothing about achieved utilization, performance or compatibility with newer GPUs. Other job sizes and time spent waiting in the queue are excluded.

## Use local data

**Example CSV** downloads the aggregate. **Open CSV** reads a file in this tab. DataHall keeps the file and counts out of autosaves, share links, analytics and exports. Closing the outer workload planner clears the imported day. Choosing a reading updates just the two numeric inputs. Zero counts are visible and cannot be used to generate an empty hall.

Use UTF-8 and a plain comma-separated file up to 16 KiB. Start with the header below, then supply all 24 hourly rows in time order. The two records illustrate the format.

```csv
hour,gpus_per_job,jobs_at_start,peak_jobs
00:00,16,32,32
01:00,16,32,32
```

- Use `00:00` through `23:00` once each. Supply one fixed job size from 1 to 100,000 GPUs.
- Counts must be integers from 0 to 100,000. The peak includes the start and must be at least as large. Do not include identifiers, quoted fields or extra columns.
- To convert an interval log, use [the offline converter](../tools/workload_trace.py). It reads `gpu_num`, `start_time` and `end_time` from CSV on standard input. Use timestamps like `2020-05-18 16:09:33` on one wall clock with 24 hours in the selected day. It emits only the four columns above.

## Source and reproduction

The example is derived from [SenseTime HeliosData, revision 159f0ca](https://github.com/S-Lab-System-Group/HeliosData/tree/159f0caeec16600b9b6017862952a36aae01c43f), released under [CC BY 4.0](https://github.com/S-Lab-System-Group/HeliosData/blob/159f0caeec16600b9b6017862952a36aae01c43f/LICENSE.txt). Credit goes to Qinghao Hu, Peng Sun, Shengen Yan, Yonggang Wen and Tianwei Zhang, [SC 2021 paper](https://doi.org/10.1145/3458817.3476223). The derived counts retain [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

We selected the Uranus cluster on 2020-05-18 to illustrate an hour that crosses the eight-rack threshold. We kept only 16-GPU jobs, clipped 136 overlapping intervals to that date and reduced them to 24 pairs of counts. The job state is irrelevant to counting recorded execution intervals. Failed and cancelled jobs contribute only between their recorded start and end. Intervals include their start and exclude their end, so simultaneous replacements never count twice. Times follow the source clock with no timezone conversion.

To reproduce the file from the repository root, download [data.zip at the pinned revision](https://github.com/S-Lab-System-Group/HeliosData/blob/159f0caeec16600b9b6017862952a36aae01c43f/data.zip). Its SHA-256 is `3d22a5f6c0ae669e2fcbfe4200fa9c48664507bc397c677bad8f085222c032ac`. The converter uses the Python standard library. This command compares its output with the checked-in aggregate without extracting the archive to disk.

```sh
unzip -p data.zip data/Uranus/cluster_log.csv | \
  python3 tools/workload_trace.py --date 2020-05-18 --gpus 16 | \
  diff -u web/src/helios-uranus.csv -
```

## 中文示例

[打开八柜示例](https://datahall.qfc.network/?lang=zh#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:4.5-5.5,ib:6.5-7.5,rpp:8.5-9.5,crah:10.5-11.5)，依次展开「设计 → 机房能同时容纳多少个任务？ → 按小时查看任务需求 · CSV」。示例取自 [SenseTime HeliosData](https://github.com/S-Lab-System-Group/HeliosData) 的 Uranus 集群，按小时汇总 2020 年 5 月 18 日每个任务申请 16 张 GPU 的作业。GB200 是用于试算的假设机型。

1. 滑块默认定位到 16 点。16:00 有 36 个任务，16:09:33 增至 37 个。柱形底部表示整点值，上部表示到达小时内峰值时的增量。
2. 点击「填入整点值（36）」。需求为 576 张 GPU，允许跨柜时 8 柜正好够用。
3. 再次展开，点击「填入峰值（37）」。需求升至 592 张，限定单柜需 10 柜，允许跨柜需 9 柜。勾选跨柜并预览，检查新布局能否通电。
4. 只看整点，单柜有 4 个小时超限，跨柜没有超限。考虑小时内峰值，分别有 9 个和 1 个小时出现过超限。即使只超限一秒也计入该小时，不能据此推算中断时长。

可下载示例 CSV，按相同格式导入本地汇总。文件上限 16 KiB，须含表头和连续 24 个整点。每个任务的 GPU 数须相同，计数为 0 到 100,000 的整数，峰值不能小于整点值。文件只在当前标签页读取，关闭外层任务规划器即清除导入数据。上方提供了可以在本机复算的命令。模型只比较卡数，实际利用率、性能和硬件兼容性需另行验证。
