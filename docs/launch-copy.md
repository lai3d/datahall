# DataHall launch kit

Prepared 2026-12-21 with catalog `2026-12-19`. These are drafts. Start with **Show HN** for feedback on the open model and **知乎** for a worked example in Chinese. Use the short clip on **X** and the guided exercise on **微信** as follow-ups. Keep feedback from each channel separate when reviewing the launch.

- [15-second GIF](images/datahall.gif) · [MP4](images/datahall.mp4) · [Replay the exact starting layout](https://datahall.qfc.network/?lang=en#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3) · [中文起始布局](https://datahall.qfc.network/?lang=zh#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3)
- **Alt text** — Eight GB200 racks fail four checks. Applying the suggested repair adds power panels, coolant distribution units, coolers and network switches. The racks light up and moving dots trace the connections.
- **图片说明**　八台 GB200 机柜有四项检查未通过。应用建议后，机房补齐配电、液冷、风冷和网络设备。通电后，机柜亮起，连线上出现流动的光点。

## Show HN

**Show HN: DataHall – Find out why eight GPU racks won’t power on**

Submit [the interactive hall](https://datahall.qfc.network/?lang=en#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3). Suggested first comment follows.

> Eight GB200 racks draw 1 MW in this model. The utility feed is 2 MW. Why won’t the hall turn on?
>
> I built DataHall to make the missing equipment visible. Click “How to fix it”, then “Apply” and “Power on”. The repair adds eight support units without changing the feed or GPU count. The interesting part comes next. In Drill, take a coolant distribution unit out of service and see where the load moves.
>
> The simulator checks aggregate capacity and the load assigned to each power panel and coolant unit. You can inspect the numbers, edit the layout and share it in a URL. There’s also an in-browser BGP lab where ping still works after a path disappears.
>
> The power, cooling and price assumptions are educational estimates. I’d especially welcome examples where the nearest-unit assignment gives an unrealistic result. The model and catalog are open under MIT.
>
> https://github.com/lai3d/datahall

## 知乎

**有 2 MW 市电，为什么 8 台合计 1 MW 的 GPU 机柜还不能通电？**

把[这排机柜](https://datahall.qfc.network/?lang=zh#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3)放进 DataHall。按当前教学模型，8 台 GB200 机柜合计 576 块 GPU，IT 负载 1,000 kW。机房有 2 MW 市电，点击「怎么修」却会看到四项缺口。

- **配电**。市电进了楼，还得有配电柜把电送到设备。
- **液冷和风冷**。这排机柜有约 850 kW 热量要靠液冷带走，还有约 150 kW 要靠风冷。这里的数值是散热需求。
- **网络**。后端交换设备需要提供足够的端口。

点击「应用」，模型会补上两台配电柜、两台冷却液分配单元（CDU）、两台行间空调和两台交换机柜。IT 负载升到 1,028 kW，GPU 数量和市电容量都没变。现在点「通电」，就能看到机柜亮起来。

还有个容易忽略的问题。通电后试着让一台 CDU 故障，观察其余设备接手的负载。再打开[有冗余的方案](https://datahall.qfc.network/?lang=zh#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:2.5-6.5-10.5,rpp:3.5-7.5-11.5,ib:4.5-8.5-12.5,crah:5.5-9.5-13.5)，做同样的实验。两种布局平时都能运行，失去一台设备后的结果却不同。

这些数值来自公开资料和教学假设。实际机房还需要独立的工程校核。[源码和模型](https://github.com/lai3d/datahall)可以直接查看。

## X

Attach the [15-second MP4](images/datahall.mp4).

> Eight GB200 racks draw 1 MW in this model. The hall has a 2 MW feed. Why won’t it power on?
>
> Fix four missing pieces, follow the supply links, then take a cooling unit offline. Try the open-source simulator in your browser.
>
> https://datahall.qfc.network/

## 微信

**机柜亮了，再拔掉一条上联试试**

在 DataHall 里，给八台 GPU 机柜补齐配电、液冷、风冷和网络设备，就能看到机柜亮起来。接下来换到一个小网络，试试只靠 ping 能不能判断网络正常。

打开[双上联中断练习](https://datahall.qfc.network/?lang=zh&lab=dual-uplink)。先看路由表里的两个下一跳，断开一条上联，再看 ping。还能通，可用的下一跳却只剩一个。断开第二条上联后，再依次接回两条线。哪一步恢复了连通性？哪一步恢复了冗余？

练习结束后，点击「复制双上联复盘」，把五个阶段放在一起核对。整个练习在浏览器里运行，无需账号。模拟结果只用于教学。

## What to measure after launch

Use aggregate traffic for the production domain over comparable periods. Record the date range and traffic by country, flag any single launch spike, and compare recurring visits from Japan and South Korea with direct requests for a translation. Country alone cannot establish a preferred language. Keep English and Chinese until the evidence supports another language.

Review tutorial and scenario completions alongside visits. Keep link copies, fresh previews and reloads separate. One person can open a link multiple times. See the [measurement definitions](roadmap.md#goal-and-measures) before interpreting counts. Keep raw reports out of the repository.

## Reproduce the claims and media

From `web/` with Node 24 and the locked dependencies installed, run the checks below. The [example test](../web/tests/examples.test.ts) runs the actual repair planner on the [broken example](examples.md#a-hall-that-cannot-power-on). The [catalog](../spec/catalog.json) supplies the input assumptions. The [capacity model](../web/src/sim.ts) keeps IT load separate from total facility demand. The post-repair IT load includes the two switch racks. The GPU count measures inventory. Performance depends on the workload.

```sh
npm test -- tests/examples.test.ts
npm run examples
git diff --exit-code -- ../docs/examples.md
```

For a fresh recording, install Chromium with `npx playwright install chromium`, put FFmpeg with libx264 on PATH and run `npm run demo`. The [recording workflow](../.github/workflows/demo.yml) also runs on demand. It produces `web/build/datahall.mp4` and `web/build/datahall.gif` from the same local browser session with analytics disabled. Check the four captions, the repair button and the powered-on flows before replacing the two files in `docs/images/` with Git LFS. Keep the [example gallery](examples.md) and copy in sync when model inputs change.
