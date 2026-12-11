# REFACTOR_AUDIT — 丧尸数学军团 → Three.js 3D 重构前审计（Phase 0）

> **历史文档（2026-12-11 补注）**：重构已完成，2D 版本与双轨入口已删除。文中提到的
> `index.html`（2D）、`logic.js`、`z3d.js`、`vendor/`、根目录 `models/`、`/legacy/` 现在
> 都不存在；现行入口是 3D 版的 `index.html`，见 `README.md`。

- 审计对象：`github.com/guo2157/zombie-math-legion`（本地 git 工作树 `/home/ubuntu/zombie-math-legion-repo`，HEAD `cefcbe4`，仅 1 个 commit，与 `origin/main` 同步）
- 审计时间：2026-12-10
- 审计方式：读完全部源码（不抽样）+ 真机启动探测（headless Chrome + CDP，脚本见 `docs/evidence/probe*.mjs`）
- 结论一句话：**当前是"Canvas 2D 游戏 + Three.js 离屏烘焙静态人物贴图"的混合体，距离"真正的 3D 游戏"缺的不是渲染器，而是三层东西——可动画的骨骼角色资产、游戏坐标系（现在是屏幕像素、y 向下）、以及把规则从 `index.html` 里拆出来。规则层本身（算术/门/换命/胜负）是可复用的，数值必须原样保留。**

---

## 1. 仓库现状

| 文件 | 行数 | 体量 | 角色 |
| --- | --- | --- | --- |
| `index.html` | 1,599 | 79 KB | **全部**游戏：CSS 10 行、JS module 1,577 行、17 个 `draw*` 函数、287 处 Canvas 2D 调用、状态机、输入、UI、音效 |
| `logic.js` | 109 | 4.3 KB | 6 个纯函数 + 7 条自测（唯一与渲染无关的代码） |
| `z3d.js` | 195 | 6.8 KB | 离屏 WebGL 烘焙：GLB → 22 张 144×180 PNG 贴图 |
| `DESIGN.md` | 291 | 18 KB | 视觉/交互/数值设计说明（**已部分过期，见 §7**） |
| `game.json` | 54 | 1.7 KB | OpenGame 卡片元数据（portrait / pixel / 3 个调参） |
| `models/*.glb` | — | 1.8 MB | 5 个 Draco GLB，**全部无骨骼、无动画** |
| `vendor/` | — | 2.2 MB | three **r169** + GLTFLoader/DRACOLoader/OrbitControls/BufferGeometryUtils + draco js&wasm |
| `tools/*.mjs` | 6 个脚本 / 623 行 | 52 KB | 纯 Node 22（内置 WebSocket）+ 系统 `google-chrome` 的 CDP 脚本：截图/版面审计/平衡模拟 |
| `assets/` | 1 | 33 KB | 唯一字体 `baloo2-800.woff2` |
| `clips/` | 60+ PNG + 1 MP4 | 13 MB | **截图与录屏存档，不是游戏资产** |

工程基建现状：**没有** `package.json`、`tsconfig`、构建工具、ESLint、Vitest、Playwright，也没有任何 npm 依赖；运行方式是 `python3 -m http.server` + importmap 加载 `./vendor/three.module.js`。

## 2. 当前架构与调用关系

```
index.html (module)
├── import { armyPoints, battleReady, battleWon, applyOp, makeQuestion,
│           lineBreached, tradeAtLine, runSelfTests } from './logic.js'   L23
├── import { z3d } from './z3d.js'                                        L24
├── 常量层   W/H/SPEED/GAP/HIT_Y/ROAD_L/ROAD_R/LINE_Y        L35-38
│           ROWS/GATES(7×8) / LEVELS(7)                      L42-70
│           ZOMBIE_CAP/BULLET_SPD/zombieCap()                L74-78
│           P 设计 token                                     L81-89
├── 资产层   sprite() 程序化 14×18 像素小人（6 种）           L94-116
│           drawPail() 铁桶                                  L120-130
├── 音频层   WebAudio 合成：tone/noise/musicTick + 14 个音效   L132-230
├── 状态层   30+ 个模块级 let（phase/army/px/gates/zombies…） L233-239
├── 规则层   openQuestion/submitAnswer/applyOp 调用           L310-366
│           刷怪 spawnZombie/spawnBurst/HORDE                 L368-439
│           齐射 fireVolley/fireInterval                      L442-468
│           换命 eaten/clash                                  L472-488
│           主模拟 update(dt)                                 L491-670
├── 渲染层   drawWorld/drawHorde/drawGates/drawFoes/
│           drawBullets/drawSquad/drawZombies/drawLine/drawHud/
│           drawModal/drawReady/drawClear/drawResult          L731-1333
├── 帧循环   frame(ms) → update → draw → rAF                   L1400-1412
├── 输入     pointerdown/move + keydown                        L1414-1543
└── 测试面   window.__omGame{getState,step,answer,aim,spawn…}  L1545-1587
```

### 2.1 帧循环（不是固定步长）

`frame()` L1400：`dt = document.hidden ? 0 : min(.033, (ms-last)/1000)`，先 `update(dt)` 再 `draw()`，`draw()` 每帧重建全部 2D 绘制指令。**没有 accumulator、没有逻辑/渲染分离、没有暂停语义**（暂停是靠 `phase==='question'` 让 `update()` 首行 return 实现的）。

### 2.2 Canvas 2D 与 Three.js 的真实关系

- 世界、人物、子弹、门、HUD、答题纸、结算卡**全部**由 Canvas 2D 绘制（`c=canvas.getContext('2d')` L29）。
- `z3d.js` 只做**一次性离屏烘焙**：新建一个 144×180 的隐藏 `WebGLRenderer`（`preserveDrawingBuffer:true`），加载 `models/zombie_lo_draco.glb`，按 6 种类型 × 2 个受伤态 × 2 帧姿态渲染，`drawImage` 抄进 2D canvas 存成贴图（`snapshot()` L148-153）。
- 所谓"动画"是**烘焙时的两帧根节点旋转**：`root.rotation.z = ±0.055`、`position.y = 0.03`（`bakeAll()` L185-187），运行时由 `z3d.get(type,hurt,t)` 按 `(t*4)|0 % 2` 选帧（L18-22）。**没有骨骼、没有 AnimationMixer、没有蒙皮。**
- "士兵"不是独立模型：拿僵尸网格重新染色（`TINTS.soldier = 0x3f8fd0` L90）+ 加一个 BoxGeometry 帽子 + `rotation.y = π`（`buildInstance()` L125-133）。
- 烘焙失败时 `z3d.ready` 保持 false，绘制路径自动回退到程序化像素小人（`drawSquad()` L937-939、`drawZombies()` L960-962）。

真机探测（`probe0.mjs`）：`webgl2=true`（swiftshader）、`z3d.ready=true`、**22 张**贴图（5 类僵尸×2 受伤×2 帧 + 士兵 2 帧）、**0 控制台报错**、`logic.js` 自测 **7/7** 通过、canvas 实际缓冲 780×1387（dpr2@390×844）。

### 2.3 世界坐标现状（重构的最大隐式契约）

| 概念 | 现值 | 含义 |
| --- | --- | --- |
| 逻辑画布 | 360 × 640 px | 竖屏，等比缩放，`letterbox` 由 CSS `min()` 完成 |
| 前进方向 | **+y（向下）** | 门/僵尸的 `y` 每帧 `+= SPEED*dt`，世界向玩家流过来 |
| 玩家位置 | `px`（x 单值） | 队伍中心 x；y 恒为阵型 `FORM.apexY = 520` |
| 防线 | `LINE_Y = 500` | 僵尸 `y >= 500` 触发换命 |
| 路面 | `ROAD_L=43 … ROAD_R=317` | 宽 274 px，玩家 x 被夹在 `±20` 内 |
| 速度 | `SPEED = 92 px/s` | 门间距 `GAP=410` → **4.46s 一道门** |
| 命中平面 | `HIT_Y = 470` | 门到达该 y 触发答题 |

3D 世界里这套必须整体替换为：1 单位 = 1 米、x 右 / y 上 / z 前进，玩家沿 +z 前进、僵尸沿 −z 冲来、摄像机跟队。**不能保留"世界向下滚动"的写法**，否则等于把 2D 坐标系搬进 3D。

## 3. 现有代码耦合点（必须切断的 10 处）

| # | 耦合 | 位置 | 为什么挡重构 |
| --- | --- | --- | --- |
| 1 | 规则散落在 `index.html` | 关卡表 L50-70、僵尸表 L373-381、刷怪 L393-439、齐射 L442-468 | `logic.js` 只有 6 个纯函数；**僵尸 HP、等级曲线、阵型几何、伤害全在 HTML 里**，Node 里跑不了、没法单测 |
| 2 | 模拟使用屏幕像素 | L499-513（门 `y += SPEED*dt`）、L568-571（僵尸 `y += vy*dt`）、L653（`lineBreached(z.y, 500)`） | 3D 必须换成米/z 轴；`logic.js` 的 `lineBreached(zombieY=500)` 语义要映射为 `z <= defenseZ` |
| 3 | 阵型几何定义在"世界绘制"段 | `squadSlots()` L889-912、`squadCenter()` L917-922 | 战斗（`fireVolley` L457、`update` L561）每帧调用它，但它在 `draw*` 区；FormationSystem 必须独立 |
| 4 | 30+ 个模块级 `let` | L233-239，`resetWorld()` L265-276 手工重置 20 个 | 无状态对象 → 不能快照/回滚/多实例，`resetWorld` 漏一个字段就是隐性 bug |
| 5 | 绘制与逻辑共用同一批变量 | `px`（输入/绘制/瞄准）、`shake`/`flash`（表现层写进 update） | 表现层副作用混进模拟（`eaten()` 里 `burst/pop/shake/flash/sndBite` L476-484） |
| 6 | UI 是"画"出来的，不是 DOM | 全部 `fillText` 调用在 `numText/uiText` L688-701 | 计划要求 HTML+CSS UI → **每个界面都要重写**，不是移植；且命中测试只存在于 `KEYS/BTN_*` 坐标表 L242-261 |
| 7 | `z3d.get()` 被 HUD 直接调用 | L1044（人数旁的小人图标）、L1178（标题页敌人名录） | 贴图系统被 UI 依赖，换 3D 后这两处断掉 |
| 8 | 用 Canvas 2D 画"3D 感"（伪深度） | 门牌缩放 `s = .8+.2*…` L804、路面透视渐变 L755-759 | 这些在真 3D 里全部作废，但**视觉基调（深紫夜/暖灯/纸门牌）要保留** |
| 9 | 输入是单指拖拽 + 屏幕坐标 | L1463-1523 | 3D 需要把指针 x 映射成世界 x（受摄像机影响），触控/throttle 逻辑可复用但公式要重写 |
| 10 | 测试面是 `window.__omGame` | L1564-1587（getState/step/answer/aim/spawn/render/fx） | 这是**唯一的自动化测试缝**，好东西：新架构应保留同构的 debug facade，否则 Playwright 无从驱动 |

## 4. 保留 / 替换 / 新增

| 模块 | 处置 | 依据 |
| --- | --- | --- |
| `logic.js` 6 个纯函数 | **保留并扩展** | `applyOp`（0..999 夹取）、`makeQuestion`、`tradeAtLine`、`lineBreached`、`battleReady`、`battleWon` 语义就是玩法核心 |
| 关卡表 / 僵尸表 / 刷怪公式 / 齐射公式 | **搬进 TS，数值一字不改** | 见 `GAMEPLAY_BASELINE.md`；这是"玩法不缩水"的唯一硬指标 |
| 阵型算法（楔形 + 贴边内移） | **移植为 FormationSystem**（px→米换算） | 视觉识别度的一部分 |
| 音效合成（WebAudio） | **保留（改成 AudioManager 类）** | 无音频资产、零加载成本，符合"本地资源"要求 |
| 视觉 token（`P` L81-89）+ Baloo 2 | **保留为 CSS 变量 + 字体** | 深紫夜/暖灯/薄荷/番茄是本作身份 |
| 答题纸样式 | **保留，但改为 DOM** | 计划明确 UI 用 HTML/CSS |
| 程序化像素小人 `sprite()` | **保留为 fallback/占位** | 不允许作为最终交付模型，但可作为加载前的占位与降级路径 |
| `z3d.js` 离屏烘焙 | **删除（重构完成后）** | 计划明令禁止"烘焙成图片再交给 2D 画" |
| Canvas 2D 世界渲染 `drawWorld/drawGates/drawZombies/...` | **全部替换** | 伪深度必须换成真几何 |
| `frame()` 帧循环 | **替换为固定步长 GameLoop** | 现无 accumulator，暂停靠 phase 判断 |
| `models/*.glb` 环境道具 | **保留 + 重压** | 已确认 Poly Haven CC0（见资产清单），但三角面过高 |
| `models/zombie_lo_draco.glb` | **降级为占位/道具** | 无骨骼无动画无贴图，**不能**承担"真正的 3D 人物" |

## 5. 迁移边界（旧版怎么留）

- 旧版**一个字节都不动**：`index.html` / `logic.js` / `z3d.js` / `vendor/` / `models/` / `tools/` / `clips/` 保持在仓库根。
- 新版进 `src/` + 新的 `index.html`（Vite 入口）。切换期内两条入口并存：
  - 旧版：`/legacy/index.html`（构建时把根目录旧入口 copy 进去，或直接 `python3 -m http.server` 起根目录）
  - 新版：Vite dev `:5175` / 构建产物 `dist/`
- 规则对照：新版 `src/game/*` 必须能复现旧版 `logic.js` 的 7 条自测 + `tools/sim.mjs` 的三策略曲线（数量级一致，允许 ±1 关的随机抖动）。

## 6. 迁移风险（按严重度）

| # | 风险 | 证据 | 处置 |
| --- | --- | --- | --- |
| R1 | **没有任何骨骼动画资产** | 5 个 GLB：`skins:0`、`animations:[]`、`nodes:1`（僵尸）/`1..10`（道具） | Phase 3 前置：Blender 4.0.2（可 apt 装）+ 自建骨架/动作，或用 CC0 带骨骼包（KayKit/Quaternius），**Mixamo 的再分发授权要先确认** |
| R2 | **本机无 GPU** | `nproc=4, RAM 3.6G, 无 CUDA`；headless WebGL 走 swiftshader | 84 人 60fps 只能验 CPU 侧（`renderer.info`/帧预算），**FPS 验收必须在有 GPU 的设备上做**，不许用本机数字冒充 |
| R3 | **本机未装 Blender** | `which blender` 空；`apt-cache policy blender` = 4.0.2 可装；磁盘剩 7.3G | Phase 3 第一步装 Blender（约 1GB），headless `-b -P` 脚本化建模/绑定/烘焙 |
| R4 | UI 全量重写 | 现 UI 100% 是 `fillText`（`numText/uiText`），无 DOM 结构 | Phase 6 单独立项，不要在 Phase 1 顺手做 |
| R5 | 坐标系反转（y 向下 → z 前进） | §2.3 | 先写 `src/world/Units.ts` 单一换算表，禁止各模块自算 |
| R6 | 全局可变状态 | L233-239 | Phase 1 起就用 `GameState` 类 + `EventBus`，任何 `let` 不进模块作用域 |
| R7 | 数值被"顺手优化" | `DESIGN.md` 已与代码不一致 3 处（§7） | 以**代码**为基线，`GAMEPLAY_BASELINE.md` 冻结数值；改数值必须单独提 PR 并重跑 sim |
| R8 | 资产体积/面数 | boulder 66,122 tris、dead tree 101,802 tris、1K JPEG×15 | 道具进场景前必须减面 + 合并材质 + （可选）KTX2；否则 84 人场景预算被背景吃光 |
| R9 | 环境模型风格不统一 | 现 4 个道具是 Poly Haven 写实 PBR（boulder/barrel/crate 的 `_nor_gl_1k` 贴图） | 与"卡通低多边形"冲突：需 Blender 精简 + 换平面色/渐变材质，或只保留剪影用途 |
| R10 | 授权链不完整 | 仓库内**无** LICENSE/ATTRIBUTION；僵尸 GLB 来源不明 | Phase 1 前补 `ASSETS_LICENSE.md`；不明来源资产不得进最终交付 |

## 7. 代码与文档的口径漂移（新架构以代码为准）

| 项 | `DESIGN.md` 说 | 代码实际 | 位置 |
| --- | --- | --- | --- |
| 齐射间隔 | `clamp(0.92 − army×0.011, 0.24, 0.92)` | `max(.24, .85 − army*.011)` | L442-448 |
| 阵型行数 | `ceil(√n)` | `min(6, ceil(n/8))`（1 人 1 行、6 人 3 行、84 人 6 行） | L892 |
| 阵型间距 | 固定 `dx=12` | `clamp(span/(widest−1), 12, 26)`，`span = min(274−24, 44+n*2.4)` | L904-905 |
| 僵尸种类 | 正文说"四种敌人"（`game.json` 也这么写） | **五种**：walker/runner/brute/bucket/shooter | L373-381 |
| 命中盒 | 早期 §七 写 `w×0.55` | `w*.72, h*.62` | L618 |
| 音效 | 未提 | 全部 WebAudio 实时合成（无音频文件） | L132-230 |

另有 4 处死代码（重构时不得"复活"误解语义）：

- `LEVELS[].cap` L63-69：定义了 7 次，**从未被读**（难度旋钮空转）。
- `battleCarry` L236/273：只声明与重置，无读写。
- `originalArmy` L236/273/517：只写不读。
- `drawSquad()` 里 `const dy = 0` L928；`drawClear()` 上方重复注释 L1254-1259。

## 8. Plan（用户方案）与真实代码的差异

| Plan 假设 | 真实情况 | 影响 |
| --- | --- | --- |
| "Three.js 离屏渲染人物图片" | 准确：`z3d.js` 烘焙 22 张 144×180 贴图 | Phase 3 要从零建骨骼角色，工作量最大的一环 |
| "士兵和僵尸使用真正的 3D 模型" | 僵尸是**无骨骼静态网格**；士兵是同一网格染色 | 模型必须重做/换源；不能"复用现有模型直接上" |
| "现有模型是否包含骨骼、材质、动画" → 预期有 | 材质有（6 个色块材质），**骨骼/动画/贴图全无** | `clips/` 里也没有动作资源（是截图/录屏） |
| "预留 `levels/` 配置目录" | 现为 `index.html` 内 `GATES(7×8)` + `LEVELS(7)` 两个数组 | Phase 1 先冻结成 `levels/level-01..07.json`，数值逐字抄 |
| "加法门/减法门是 3D 模型" | 现为纸牌横幅 + 点阵 + 选中箭头（2D） | Phase 5 新建门模型；"纸门牌"视觉语言要保留（贴图） |
| "音效资源统一管理" | **没有任何音频文件**，14 个音效 + 16 步 BGM 全是振荡器合成 | AudioManager 应包装现有合成器，而非找 mp3；这条反而是优势（无版权/无加载） |
| "测试：Vitest + Playwright" | 现为自研 CDP 脚本（`tools/*.mjs`）+ `logic.js` 自带 7 条断言 | 测试资产可迁移思路，工具链需新建 |
| "3D 模型压缩 Draco，纹理 KTX2" | Draco 已用；纹理是 1K **JPEG**，无 KTX2 | KTX2 只对新增贴图有意义；纯色材质模型可直接省掉纹理 |
| "84 人性能要求" | 现上限 `min(army,84)` 只是**绘制**上限，齐射上限 64；模拟层不设人数上限 | 新架构沿用 84/64 两个数，不要合并成一个 |
| "保留原有射击方向和战斗规则" | 子弹严格垂直（`vx=0`），**站位即准星**；这是第三轮刻意改的玩法，不是 bug | 3D 里必须保持"直射、无追踪"，否则难度曲线全废 |

## 9. 建议的新仓库结构（与 Plan 一致，按真实代码微调）

Plan 给的结构可用，只需三处贴合现状：

1. `src/game/rules/*`（把 `logic.js` 全部搬进去，纯函数、零 three 依赖）
2. `src/legacy/` 不建——旧版留在根目录，通过 `/legacy/` 路径访问，避免"旧代码混进新打包"
3. `tests/parity/` 新增：把 `tools/sim.mjs` 的三策略（blind/greedy/dodge）改写成 Vitest + headless 逻辑回放，作为"玩法未缩水"的回归门

## 10. Phase 0 验收

| 验收项 | 状态 | 证据 |
| --- | --- | --- |
| 已检查全部核心源代码 | ✅ | 1,599 + 109 + 195 + 54 + 291 行全读；17 个 `draw*`、`update()`、输入、`__omGame` 全覆盖 |
| 已梳理游戏逻辑调用链 | ✅ | §2 结构图 + §3 耦合表 + `GAMEPLAY_BASELINE.md` |
| 已盘点所有模型和动画 | ✅ | `ASSET_INVENTORY.md`（5 GLB，0 骨骼，0 动画） |
| 已确认可复用资源 | ✅ | 环境 4 个 GLB（CC0）、字体、合成音效、`logic.js`、阵型算法 |
| 已确认模型授权 | ⚠️ 部分 | 4 个环境模型经 Poly Haven API 逐个核对（作者/CC0）；**僵尸 GLB 来源不明，仓库无 LICENSE 文件** |
| 已记录原游戏规则和数值 | ✅ | `GAMEPLAY_BASELINE.md`（7 关/8 门/5 敌/全部公式） |
| 已生成四份审计文档 | ✅ | 本文件 + 另三份 |
| 已明确迁移边界 | ✅ | §5：旧版冻结在根目录，新版进 `src/`，`/legacy/` 对照 |
| 旧代码未被删除/覆盖 | ✅ | `git status` 干净，仅新增 `docs/` 与 `.audit/` |
