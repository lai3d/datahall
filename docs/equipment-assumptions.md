# Custom equipment assumptions

Open [the eight-rack GB200 example](https://datahall.qfc.network/?lang=en#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:4.5-5.5,ib:6.5-7.5,rpp:8.5-9.5,crah:10.5-11.5). Under **Design**, expand **Expert mode · Try custom equipment values**. The left column of figures uses the [catalog](../spec/catalog.json). The right column includes your inputs for every device of each edited type.

## Why one cooler can fail with spare capacity

1. Select GB200 and change **IT power** from 125 to 150 kW. Leave the liquid share at 85%.
2. Read the two columns. Both CDUs together can remove 1,600 kW, but the CDU at column 6, row 6 supplies seven racks. Its load rises from 743.75 to 892.5 kW. That exceeds its 800 kW rating and blocks power-on.
3. Select the CDU and enter 892.5 kW for liquid capacity. The check now passes. This is a hypothetical rating. Another way to clear the overload with the original equipment would be to move one coolant assignment to the less busy CDU.
4. Try changing only the rack price from 3 to 3.5 million dollars. The hardware estimate rises by $4 million. Maintenance follows the hardware price and the electricity estimate stays the same. Restore any single field in **Your changes**, or select **Restore all**.

| Reading | Catalog | 150 kW per rack | Also raise each CDU to 892.5 kW |
| --- | ---: | ---: | ---: |
| IT power | 1,028 kW | 1,228 kW | 1,228 kW |
| Liquid heat | 850 kW | 1,020 kW | 1,020 kW |
| Air heat | 178 kW | 208 kW | 208 kW |
| Highest CDU load | 743.75 kW | 892.5 kW | 892.5 kW |
| Power-on check | Pass | CDU overloaded | Pass |

## Scope and limits

- Both columns use the same utility feed, devices through the selected phase and manual feed assignments. The comparison assumes all those devices are online, even during a failure drill. Edits to absent types remain visible but inactive. They apply again when that type returns.
- The editor offers only the capacity and cost fields present for each device. Enter liquid cooling as a percentage and equipment price in millions of USD. GPU and port counts are whole numbers. A missing or invalid value for an active type hides the comparison until it is corrected or restored.
- The power-on check uses rated demand and one port per GPU. Port and GPU edits leave the separate fabric plan unchanged. The trial cannot confirm that any physical combination is available or compatible.
- Annual energy uses the load and price above the trial. The ownership total adds hardware, electricity and the selected maintenance rate over three or five years. It excludes construction, external plant, staffing, additional networking and financing. When a check fails, operating costs still assume the hall could run.
- Edits survive tab and phase changes on this page. Reloading removes them. Saved layouts, standard reports, shared links and exports always use catalog values.

## 中文示例

打开[八台 GB200 的示例](https://datahall.qfc.network/?lang=zh#layout=1,2,gb200:4.3-5.3-6.3-7.3-8.3-9.3-10.3-11.3,cdu:4.5-5.5,ib:6.5-7.5,rpp:8.5-9.5,crah:10.5-11.5)，在「设计」中展开「专家试算 · 自定义设备参数」。

把 GB200 单柜功耗从 125 改为 150 kW，液冷占比保持 85%。全厅液冷需求为 1,020 kW，低于两台 CDU 的总容量 1,600 kW。但第 6 列第 6 行的 CDU 要带七台机柜，负载升到 892.5 kW，超过单台 800 kW 的额定值。选中 CDU，把每台的液冷容量试调到 892.5 kW，检查就能通过。保持原容量，改由另一台 CDU 为其中一台机柜供液，也能消除过载。

再把 GB200 单价从 3 调为 3.5，单位为百万美元。八台机柜的硬件成本增加 400 万美元，维护费随之变化，电费保持原值。可逐项还原或全部还原。上述改动都是教学假设，无法通电时仍按假设负载估算运行成本。

两列都按当前建设阶段、所有设备在线和现有手动分配计算。切换阶段后，暂时用不到的型号会标明未参与计算。试算沿用简化的通电检查，不修改网络拓扑、布局、目录或导出内容，刷新页面后清除。
