# PHASE REPORT — Phase 1 / Phase 2

> **历史文档（2026-12-11 补注）**：Phase 8 起项目只保留 3D 版本。`game.html` 已更名为
> `index.html`，2D 入口、`logic.js`、`z3d.js`、根目录 `vendor/`、`models/`、`assets/`、
> `game.json` 与 `dist/legacy/` 以及 `copy-legacy` 构建步骤均已删除。下文提到的双轨入口
> （`/index.html` + `/game.html`）描述的是当时的中间状态。

每个阶段以"能跑的代码 + 实测数字"收口，不接受"方案已给出"。所有数字来自本机命令输出，不估算。

---

## Phase 1 — 工程基础 + 规则迁移（已完成）

### 交付

| 内容 | 文件 |
| --- | --- |
| 工程 | `package.json` / `tsconfig.json` / `vite.config.ts` / `playwright.config.ts` / `eslint.config.js` / `.prettierrc` / `.npmrc` |
| 入口 | `game.html`（新 3D 入口，旧版仍是 `/index.html`） |
| 规则（零 three 依赖） | `src/game/rules/{math,line,battle,score,formation,zombies}.ts` |
| 关卡数据 | `levels/level-01..07.json`（从旧代码生成） |
| 核心 | `src/core/{GameLoop,EventBus,ObjectPool,AssetManager,Time}.ts` |
| 应用 | `src/app/{Game,GameState,GameView,GameConfig}.ts` |
| 世界 | `src/world/Units.ts`（唯一 px↔m 换算） |
| 引擎 | `src/engine/{Renderer,SceneManager,CameraManager,Lighting,Environment,ResizeManager}.ts` |
| 实体 | `src/entities/Squad.ts`（占位几何） |
| UI | `src/ui/{HUD,QuestionPanel,StartScreen,ResultPanel}.ts` + `src/styles/*` |
| 测试 | `tests/{rules,levels,formation,game-flow,game-loop}.test.ts`、`tests/e2e/game-flow.spec.ts` |
| 工具 | `scripts/{copy-legacy,capture-phase1,probe-net,probe-aim,probe-scene}.mjs` |

### 验证（真实输出）

```
npx tsc --noEmit                → 0 error
npx vitest run                  → 5 files / 36 tests passed
npx playwright test             → 5 passed (system chrome + swiftshader)
npm run build                   → tsc + vite build 成功；dist/game.html + dist/legacy/
旧版                            → /index.html 200，window.__omGame 存在（E2E 断言）
控制台                          → 0 error（favicon 404 已修）
```

规则一致性：`tests/levels.test.ts` 在测试运行时**重新解析 `index.html`**，逐字段 diff
7 关 × 8 个数值 + 56 个门算子；`tests/rules.test.ts` 复刻旧版 `logic.js` 的 7 条自测。

### 本阶段修掉的 4 个真 bug

1. 相机沿 +Z 观察会镜像屏幕 → 前进方向改为 **−Z**（three 原生）。
2. 相机横向跟随导致"拖拽→相机跟着跑"的反馈死循环 → 相机 x 固定（整条赛道在画面内）。
3. 答题面板被下一帧立刻关闭（`questionHold` 初始 0）→ 新增 `answered` 标志；已补回归测试。
4. `[hidden]` 被 `display:grid` 覆盖，隐藏面板仍拦截指针 → `[hidden]{display:none!important}`。

---

## Phase 2 — 3D 场景与可读性（本轮）

### 用户反馈驱动的返工

用户原话：**"僵尸和人物都太小 看不清"**。按此返工，全部改动都围绕"手机竖屏上看得清"：

| 项 | 改前 | 改后 |
| --- | --- | --- |
| 世界尺度 | 12 m 路面 / 0.0438 m per px | **5 m 路面 / 0.01825 m per px**（时间不变，只改绝对尺寸） |
| 正交竖向视野 | 26 m | **12.4 m**（横向 7.0 m） |
| 相机俯角 / 前视 | 55° / 9 m | **52° / 6 m** |
| 士兵高度 | 1.6 m | **2.5 m**（实测屏幕高度 **144 px = 72 CSS px = 9:16 画面的 10.4%**） |
| 士兵外形 | 单胶囊 | **躯干+肩+颈+头合并网格 + 深色描边 + 头盔色块**（仍是占位，Phase 3 换 GLB） |
| 士兵绘制批次 | 1 | 3（body / helmet / outline，共用 1 个合并几何） |
| 光照 | hemi .55 + ambient .35 + dir 2.6 | hemi 1.25 + ambient .75 + dir 4.2 + 后方暖色轮廓光 |
| 曝光 | 1.1 | **2.0**（ACES） |
| 地面 | 纯色平面 | **程序化噪点贴图**（路面 + 地面，各 256²）+ 路缘石 + 每 24 m 一条距离带 |
| 门 | 2 根柱子 + 悬空贴图（且被 180° 旋转 → **文字是镜像的**） | 柱 + 柱帽 + 横梁 + **朝向玩家不镜像的纸牌** + 地面光斑 + 触发线；只渲染前方 46 m 内的门 |
| 远景 | 单排 34 个方块 | 双排交错尸墙 + 背景板（跟随队伍） |
| 路边 | 无 | 22 棵程序化枯树 + 10 块岩石（确定性布局，无 RNG） |

### 实测数字

| 场景 | Draw calls | Triangles | 备注 |
| --- | --- | --- | --- |
| 行军（5 人，门口） | 34 | 26.1k | 含 2 个 Poly Haven GLB 道具 |
| 行军（5 人，中段） | 18 | 22.5k | 门被距离剔除后 |
| 84 人楔形 | 51 | 116k | 84 × 合并人形网格 |

### 视觉验收（同一张 390×844@2x 截图，反复对照）

- 能读出：竖向赛道、路缘、带 `+4 / +5` 纸牌的门框、左侧岩石与红色油桶、底部小队、HUD。
- 士兵尺寸达标（10.4% 画面高度），但**个体仍不够分离**——这是阵型密度的必然结果：
  最密间距 12 px ≈ 0.22 m，人形肩宽 0.34 m，必然互相接触。旧版 2D 同样重叠 33%。

### 仍未解决（交接给后续阶段）

1. **角色仍是占位几何**：Phase 3 用骨骼 GLB 替换；新模型必须 ≤0.3 m 宽 + 描边，否则整队糊成一块。
2. **门的"可穿过"感不足**：柱子在两侧 1.62 m，中间是空的，但缺少拱形/地面引导，读不出"左右各一扇"。
   Phase 5 用正式门模型解决。
3. **纵深仍偏平**：正交投影没有灭点，靠雾 + 距离带 + 剪影墙补；如果仍不够，Phase 7 再评估
   是否换成窄 FOV 透视相机（属于表现层，不改玩法）。
4. **本机无 GPU**：所有 FPS 结论无效，只能用 draw calls / 三角形 / CPU 帧预算代理；
   真机 FPS 必须由用户设备出具。

---

## 常用命令

```bash
npm run dev          # http://localhost:5175/game.html?stats=1
npm run test         # vitest（36）
npm run e2e          # playwright（5）
npm run build        # dist/game.html + dist/legacy/
node scripts/capture-phase1.mjs   # 重新生成 docs/evidence/phase1/*.png
node scripts/measure-scale.mjs    # 三视口实测占屏比 + 截图，输出到 docs/evidence/phase3/
```

---

# Phase 3 第 1 步：尺度修正（人物看不清的直接修复）

日期：2026-12-10。范围：只改镜头与士兵占位几何，未动任何玩法数值。

## 1. 为什么先做这一步

用户原话是「僵尸和人物都太小，看不清」。Phase 2 结束时士兵占屏 12.4%（刚好擦下限），僵尸类角色按几何只有 9.9%（低于 14% 目标 4 个百分点）。这一步把镜头与世界尺度调到目标区间，是后续所有角色资产工作的前置条件：先把画框定对，再做模型，避免模型做完才发现尺寸又不对。

## 2. 改了什么

| 项 | 改前 | 改后 | 位置 |
|---|---:|---:|---|
| 相机俯角 | 52 度 | **38 度** | `src/app/GameConfig.ts` 的 `camera.pitchDeg` |
| 竖向视野 | 12.4 m | **11.0 m** | `camera.viewHeightM` |
| 士兵高度 | 1.94 m（胶囊） | **2.5 m**（腿 / 躯干 / 肩 / 颈 / 头 / 步枪） | `src/entities/Squad.ts` |
| 士兵最宽处 | 0.34 m | **0.30 m** | 同上，肩宽就是最宽处 |
| 头盔高度 | y = 1.82 | **y = 2.42** | 同上 |
| 描边系数 | 1.07 | **1.04** | 同上 |
| 路肩装饰 x | 3.1 到 3.9 m | **2.55 到 2.97 m** | `src/app/GameView.ts` |

路肩那一项是俯角改动的连带修正：新视野半宽只有 3.09 m，原来的 3.1 到 3.9 m 会让 22 棵树、10 块岩石、8 个桶、5 个箱子全部落到画面外，等于白白加载。

## 3. 实测数据（不是公式）

`scripts/measure-scale.mjs` 用 `window.__game.measure()` 在真实浏览器里把脚底（y = 0）与头顶（y = h）通过活的投影矩阵投到 NDC，再换算 CSS 像素。相机、视锥、画布尺寸任何一环错了，这个数字就错。

| 视口 | 视野 | 士兵 2.5 m | 僵尸 2.3 m | 大块头 3.17 m |
|---|---:|---:|---:|---:|
| 390×844 | 11 m | 124.2 px，**17.91 %** | 114.2 px，**16.48 %** | 157.4 px，**22.71 %** |
| 360×800 | 11 m | 114.6 px，**17.91 %** | 105.5 px，**16.48 %** | 145.3 px，**22.71 %** |
| 1280×720 | 11 m | 128.9 px，**17.91 %** | 118.6 px，**16.48 %** | 163.5 px，**22.71 %** |

三个视口的百分比完全一致，这正是正交相机的性质，也是当初选它的理由：画幅比例变化只改左右留白，不改角色大小。

对照需求书：

| 对象 | 目标 | 实测 | 判定 |
|---|---:|---:|---|
| 前排士兵 | 12 到 16 % | 17.91 % | 超出上限 1.9 个百分点，按宁大勿小接受 |
| 普通僵尸 | 14 到 20 % | 16.48 % | **达标** |
| 大块头僵尸 | 20 到 30 % | 22.71 % | **达标** |

改前到改后：士兵 12.4 % 到 17.91 %（放大 1.44 倍），僵尸 9.9 % 到 16.48 %（放大 1.66 倍）。

## 4. 性能

| 场景 | draw calls | 三角形 |
|---|---:|---:|
| 84 人行军（390×844） | 38 | 29,308 |
| 84 人行军（1280×720） | 38 | 29,308 |
| 第一道门前 | 73 | 50,538 |

改前是 33 / 18.8k（行军）与 61 / 34.6k（门前）。上升的部分来自路肩装饰与 2 个 GLB 道具重新进入画面，这是修正前它们被裁掉造成的虚假便宜。全部仍在预算内（draw calls ≤120，三角形 ≤350k）。

## 5. 验证

- `npm run typecheck` 通过，0 error
- `npx vitest run` 通过，5 文件 / **36 用例全通过**
- `npm run e2e` 通过，**5 条全通过**（含拖拽、答题、暂停恢复、旧版可玩）
- 三视口截图零控制台报错
- 证据：`docs/evidence/phase3/` 下的 6 张截图与 `measure-report.json`

## 6. 未完成，明确留到下一步

1. **僵尸在 3D 场景中还不存在**。`src/app/Game.ts` 里写着 horde phase arrives with the combat systems，现在只有士兵被渲染。上表的僵尸数字是同一投影矩阵下换高度算出来的，不是从画面里量到的僵尸。要真正看到僵尸，必须等战斗系统接上。
2. 士兵仍是程序化几何，不是骨骼 GLB。下一步装 Blender 4.2，先做一个士兵跑通导出、压缩、加载、克隆、84 实例独立动画的全链路。
3. 俯角 38 度下门牌（y = 1.86 m）在画面上部，需要人眼确认没有被 HUD 遮住；截图已生成，待验收。

---

# Phase 3 第 2 步：五种僵尸剪影（装备即身份）

日期：2026-12-10。提交：`ad8b053`。

## 1. 设计依据

需求书禁止「同一模型改颜色冒充五种僵尸」。本项目参照了用户提供的参考项目 `seth-xh.github.io/pvz`（Canvas 2D 的 PVZ 复刻，实测抓取 6.5 MB 单文件）：它的路障、铁桶、橄榄球僵尸都是**一具基础身体 + 一件醒目头部装备**，玩家靠剪影分辨，不靠色相。

因此五变体共用**同一个肤色** `#7fae6a`，差异全部来自轮廓：

| 变体 | 身高 | 区分手段 |
|---|---:|---|
| walker 普通 | 2.3 m | 双臂前伸 |
| runner 快速 | 2.15 m | 躯干前倾、腿细长、无装备 |
| brute 大块头 | 3.17 m | 0.68 m 肩宽、粗臂（比 walker 整个身体还宽三分之一） |
| bucket 铁桶 | 2.4 m | 圆柱铁桶罩头 + 胸甲 |
| shooter 射手 | 2.3 m | 0.95 m 长枪外伸，明显突破身体包围盒 |

## 2. 实现

- `src/entities/ZombieVariants.ts`：纯几何构造，五个 builder 各自返回 body 与 gear 两组缓冲，合批后每个变体只有 2 个 geometry。
- `src/entities/ZombieView.ts`：几何按变体缓存、材质三种共享、每个僵尸 3 个 mesh（皮肤 / 装备 / 反向外壳描边）。描边系数 1.05，用途与士兵一致——0.219 m 的密集间距下靠轮廓分离。
- 调试入口 `window.__game.showHorde(kinds?)`，仅供验收，**不接玩法**。

## 3. 实测

`scripts/capture-horde.mjs`，390×844 dpr 2：

| 场景 | draw calls | 三角形 |
|---|---:|---:|
| 行军（无僵尸） | 38 | 29,308 |
| 五僵尸同屏 | 53（+15） | 34,180（+4,872） |
| 清除后 | 46 | 32,078 |

五个僵尸 15 个 draw call、4,872 个三角形，即单个约 3 call / 974 面。控制台零报错。截图 `docs/evidence/phase3/05-five-zombies.png` 与五张单体图。

## 4. 回归守卫与一次方法纠错

新增 `tests/e2e/horde.spec.ts`。第一版用 `renderer.info.render.calls` 的差值做断言，跑出**假失败**：队伍在行进，身后的门与路肩道具会离开视锥，draw calls 会**双向漂移**，差值本身不构成证据。

第二版改用**场景图结构断言**：`inspect().meshes` 在加入五僵尸前后必须**正好差 15**（5 变体 × 3 mesh），与相机位置无关。draw calls 只保留为上限检查（< 120）。这个改法比原方案更严格，也更稳定。

同一轮还修掉一个真实语义缺陷：`showHorde([])` 原本会退化成「生成全部五个」并返回 5，现改为 `kinds === undefined` 才展示全部，空数组返回 0。

---

# Phase 3 第 3 步：运行时图鉴缩略图与可访问性反馈

日期：2026-12-10。

## 1. 借鉴点：缩略图由渲染器生成

参考项目把植物卡片做成**离屏 canvas + `toDataURL`** 运行时生成，而不是打包手工图标。本项目的 `src/ui/ZombieCodex.ts` 采用同样思路，但改为一处关键差异：**渲染进主渲染器的 `WebGLRenderTarget`，不新建第二个 WebGL 上下文**。手机上开第二个上下文是黑屏的常见原因。

收益明确：图鉴不可能与模型脱节（它就是模型渲的），且新增图片资源为 0。

实现约束：

- 保存并恢复 `renderTarget`、`clearColor`、`clearAlpha`、`toneMapping`、`toneMappingExposure`；
- 每次读回像素后按 Y 轴翻转（WebGL 帧缓冲原点在左下，`ImageData` 在左上）；
- 单次生成后缓存，第二次调用零成本；
- 任何异常只降级为纯文字卡片，绝不影响启动。

## 2. 借鉴点：可访问性反馈

采纳两处：键盘聚焦可见（`focus-visible` 金色 3px 描边，覆盖按钮、数字键、画布、链接）、按钮按压下陷反馈。手机端「按了没反应」与「按下了」的差别，就靠这个。

## 3. 实测

`scripts/capture-codex.mjs`，390×844 dpr 2：

| 项 | 结果 |
|---|---|
| 卡片数 | 5 |
| 成功生成 PNG 的卡片 | **5 / 5** |
| 首张 data URL 长度 | 4,974 字符（真实 PNG，非占位） |
| 降级态 `codex--text-only` | 未激活（说明渲染成功） |
| 控制台报错 | 0 |

截图 `docs/evidence/phase3/06-title-codex.png`、`06-codex-grid.png`。

## 4. 回归守卫与一次误用纠错

新增 `tests/e2e/codex.spec.ts`，断言五张缩略图都是 `data:image/png;base64`、长度 > 1500、类型与名称顺序正确、降级态未激活、零报错。

第一版误用 `toHaveAttribute` 对匹配 5 个元素的 locator 断言，触发 Playwright 严格模式失败。该断言本就多余（紧随的 `evaluateAll` 已做更强的数组比较），故删除并在注释中记录原因。

## 5. 当前完整验证状态

| 项 | 结果 |
|---|---|
| `npm run typecheck` | 0 error |
| `npx vitest run` | 5 文件 / 36 用例全通过 |
| `npm run e2e` | **7 条全通过**（原 5 + 僵尸展示 + 图鉴） |
| 控制台报错 | 0 |

## 6. 仍未完成

1. 僵尸仍然是程序化几何，不是骨骼 GLB；也没有战斗、寻路和动画。Blender 4.2.23 LTS 已装好（`io_scene_gltf2` 可用），下一步做士兵骨架模型并跑通全链路。
2. 图鉴只在起始界面出现，尚未进入关卡内或结算界面。
3. 可访问性只做到焦点可见与按压反馈，尚未做屏幕阅读器播报（`#live` 区域已存在但未接入战况）。
```

---

# Phase 3 第 4 步：骨骼士兵替换占位几何

## 1. 为什么自建而不是下载

| 方案 | 结论 |
|---|---|
| Mixamo | 授权不可证实，红线排除 |
| KayKit / Quaternius CC0 包 | 风格与五种僵尸不统一，且肩宽需收到 0.28 m，必须二次改模 |
| 自建 Blender 脚本 | 完全可控，产物可复现 |

尺寸契约来自 docs/CAMERA_AND_SCALE_SPEC.md：脚在 y=0、头盔顶 2.5 m、任何部位宽度不超过 0.30 m。楔形最密间距 0.219 m，所以肩宽收到 0.28 m（SHOULDER_HALF=0.14）。

## 2. tools/blender-soldier.py

- 200 三角形、132 顶点、单 primitive、单材质
- 13 骨骼：root / hips / spine / chest / head / 双臂各 2 / 双腿各 2
- 刚性单骨绑定（每顶点权重 1），避免软权重在小尺寸下抖动
- 顶点色代替贴图：CLOTH 0x63B6FF / HELMET 0xA8DCFF / GEAR 0x2A2A35 / SKIN 0xD9B38C（sRGB 转 linear 写入 FLOAT_COLOR）
- 6 个 clip（30 fps）：idle 1.00s / walk 0.80s / run 0.60s / shoot 0.60s / hurt 0.40s / death 0.80s（落地定格）
- 导出参数：export_apply=False（保 skin）、export_yup=True、export_vertex_color=ACTIVE、export_animation_mode=ACTIONS、Draco level 6 / 位置量化 14 / 法线量化 10

首版 GLB 出现 materials:0 / images:0，three 会渲染成白模。改用 COLOR_0 顶点色后仍保持单 primitive、单 draw call，问题消除。

## 3. src/entities/SoldierView.ts

| 决策 | 原因 |
|---|---|
| SkeletonUtils.clone | Object3D.clone 会共享第一具骨架，64 人会变成同一具身体 |
| 每实例独立 AnimationMixer | 每人需要自己的相位 |
| crossFadeTo 0.15s | 走 / 射 / idle 之间过渡不闪 |
| 死亡用 fadeIn + LoopOnce + clampWhenFinished | crossFade 会把死亡姿态混回去 |
| 前 24 人 60 Hz、其余 30 Hz | 正交近景下玩家注视前排，按槽位而非距离分档 |
| frustumCulled = false | 蒙皮网格包围球是绑定姿态，死亡动画会跑出包围球被误剔除 |
| 池预分配 maxRendered | 运行时零分配 |

位置不由 SoldierView 自己算：它读 SquadView.slots 与 squad.centreM，两套渲染共用同一份阵型数据，不会漂移。答题与暂停时 animateDt 置 0，混合器随模拟一起冻结。

## 4. 两个真实问题

1. GLTFLoader 会对节点名调用 sanitizeNodeName，把 Blender 的 thigh.L 变成 thighL。原正则匹配不到，调试探针拿到空数组。改为按词干匹配并在注释里写清原因。
2. swiftshader 软件渲染下，64 人时一帧可能超过 300 ms。第一次用固定 250 ms 间隔采样，误判为动画冻结。改用 expect.poll 轮询后确认骨骼四元数确实逐帧变化。

## 5. 用户决定：绘制上限 84 → 64

用户要求屏幕上人数不超过 64。改动与影响：

| 项 | 变更 |
|---|---|
| CONFIG.army.maxRendered | 84 → 64 |
| 64 人阵型行数 | [3, 6, 9, 12, 15, 19] |
| 最宽排行 | 216 px（路面 274 px），首次不再溢出 |
| maxVolley | 仍为 64（数值相同，语义独立） |

旧版 84 人溢出测试保留为规则层输入用例，新增 64 人断言：宽度落在路面内、居中不偏移、贴边整体内收。

## 6. 实测（本机 swiftshader，FPS 无效）

| 场景 | draw calls | triangles | rig.count | 士兵屏占比 |
|---|---:|---:|---:|---:|
| 5 人 | 40 | 25,448 | 5 | 17.909% |
| 64 人（上限） | 100 | 37,268 | 64 | 17.909% |
| 回到 5 人 | 41 | 25,468 | 5 | 17.909% |

骨骼接管后屏占比与程序化占位完全一致（124.17 CSS px / 693.33 px 视口），说明绑定姿态高度确实落在 2.5 m 契约上。64 人 draw calls 100，距 120 预算仍有 20 的余量。

## 7. 验证

| 项 | 结果 |
|---|---|
| npm run typecheck | 0 error |
| npx vitest run | 5 文件 / 37 用例 |
| npm run e2e | 8 条全通过（新增 soldier.spec.ts） |
| 控制台 | 0 error |

## 8. 仍未完成

1. 五种僵尸仍是程序化几何，需自建 5 变体（runner 前倾 / brute 宽肩 / bucket 头盔 / shooter 枪）与 16 个 clip 缺口。
2. hurt clip 尚未接战斗系统，目前只在 lost 相位播 death。
3. 64 人乘独立 mixer 的 CPU 成本需真机验证。
4. cap 参数 7 处定义 0 处读取，Phase 4 处理。

# Phase 3 第 5 步：骨骼僵尸替换占位几何

## 1. tools/blender-zombies.py（644 行，无头可复现）

与 blender-soldier.py 同一契约：COLOR_0 顶点色（SKIN 0x7FAE6A / CLOTH 0x4A4458 / METAL 0x9AA4B2）、单 primitive、刚性单骨绑定、Draco 6 / 位置量化 14 / 法线 10。5 变体 × 13 骨骼（root/hips/spine/chest/head/双臂×2/双腿×2），共 27 个 clip：

| 变体 | 身高 | 剪影要点 | clip 数 |
|---|---|---|---|
| walker | 2.30 m | 双臂前伸 | 5（idle/walk/attack/hurt/death） |
| runner | 2.15 m | 前倾烘焙进骨骼（spine/chest/head 带 −Y 偏移） | 6（+run） |
| brute | 3.17 m | 肩宽 0.68 m | 5 |
| bucket | 2.42 m | 铁桶 tube(0.3,0.44)@head + 胸甲 | 5 |
| shooter | 2.30 m | 步枪 0.95 m + 枪管 tube_forward + 背包 | 6（+shoot） |

walk 36f@30fps=1.2s，右腿 0.72x 拖行（shamble）；步幅调参 walker 0.34 / runner 0.55 / brute 0.28 / bucket 0.32 / shooter 0.30；death 24f 前扑定格；brute attack ×1.3。

**坐标契约（与士兵不同）**：Blender Z-up 面向 −Y → 导出 Y-up 面向 +Z，正是僵尸走向小队的方向，three.js 侧无需 PI 旋转。

## 2. src/entities/ZombieRigView.ts

保持 ZombieView 契约（spawn/spawnRow/clear/count/setVisible/dispose），GameView.showHorde 不需要知道哪个视图在画。结构差异：

| 决策 | 原因 |
|---|---|
| 每僵尸 1 个 SkinnedMesh | 占位版是 3 mesh，五变体展示从 15 draw calls 降到 5 |
| 每僵尸独立 AnimationMixer | 共享 mixer 会让全排重放同一份骨骼缓冲 |
| rotY − PI 内部偏移 | GLB 已面向 +Z，契约的 rotY=PI 按 −Z 建模，偏移后仍面向小队 |
| frustumCulled = false | 同士兵：绑定姿态包围球会误剔除行进中的肢体 |
| walk 循环播放 | 展示行进中的僵尸；thigh 四元数变化是 mixer 运行的廉价证明 |

## 3. GameView 接入

- attachZombies：5 个 GLB all-or-nothing 加载，任一失败保留程序化僵尸——半骨骼半占位的对比毫无意义。
- 渲染循环 zombiesRig.update(dt)，答题/暂停时 dt=0，与小队同冻结。
- showHorde/clearHorde 双清两个视图，避免 rig 中途挂载时占位僵尸残留在骨骼僵尸旁边。
- hordeRig() 探针暴露到 __game，供 e2e 验证。

## 4. 测试调整

| 文件 | 变更 |
|---|---|
| horde.spec.ts | meshes 增量 15→5（每僵尸 1 SkinnedMesh）；['brute']→+1；新增 rigged horde 守卫（thigh poll 变化 + clearHorde 后 count=0） |
| soldier.spec.ts | 修复时序竞态：attach 与首次 update 是不同 tick，count 断言改 poll（与 setArmy(200) 后 poll=64 同模式） |

## 5. 实测（本机 swiftshader，FPS 无效）

| 项 | 结果 |
|---|---|
| GLB 二进制解析 | 5/5 通过：skins=1、joints=13、COLOR_0 齐全、tris 164–232（预算 3500）、动画清单与契约一致 |
| GLB 体积 | 63,820–75,580 B（Draco 压缩比约 15:1） |
| npm run typecheck | 0 error |
| npx vitest run | 5 文件 / 37 用例 |
| npm run e2e | 9 条全通过（horde 2 条 + soldier 1 条 + 其余 6 条） |

## 6. 授权登记

ASSETS_LICENSE.md 1.1 节补 6 行自建 GLB（soldier + 5 僵尸），来源标注 tools/blender-*.py 无头生成，附实测 sha256。

## 7. 仍未完成

1. attack/hurt/death clip 未接战斗系统（Phase 4）。
2. 5 僵尸独立 mixer 的 CPU 成本需真机验证。
3. cap 参数 7 处定义 0 处读取，Phase 4 处理。


---

# Phase 4 — 战斗结算抽离为 CombatSim

日期：2026-12-11。提交：`918666d`。范围：只搬逻辑，不改任何数值与玩法。

## 1. 为什么这一步先做

Phase 3 结束时，战斗（刷怪、齐射、命中、撞线换命）还埋在 `Game.ts` 里，且只在终局对撞时跑。
后果有两层：一是 `Game.ts` 一边管相位一边管逐帧实体，任何调参都要动 305 行的状态机；二是
**行军期没有尸潮**，玩家在 8 道门之间只有答题、没有威胁，`army` 从开局到最后只受门影响。

## 2. 改了什么

| 项 | 变更 |
|---|---|
| 新增 | `src/game/combat/CombatSim.ts`（435 行，纯模块：无 three、无 DOM、无时钟，`Game` 用 `step(dt)` 驱动） |
| 搬迁 | `index.html` L368-670 的刷怪 / 齐射 / 命中 / 撞线全部逐行移植，位置仍用 legacy 逻辑像素（360×640，y 向下），保证难度曲线不动 |
| 相位 | `Game` 新增 `battle`；行军期也跑 `combat.step()`，末门离场后 `startHorde()` 接终局尸潮 |
| 契约 | `CombatSim` 只吐出 `zombies / bullets / foes` 与计数，`Game` 独占 `army`；视图只读不写 |

## 3. 开局保护（两条闸，缺一个都不够）

实测症状：种子僵尸沿用旧坐标铺在路面 `−220~10`，`t≈4.9 s` 就撞线，而第一道门 `t≈6.8 s` 才开
——玩家还没答第一个字就掉 2 人；站在车道边缘时更惨（`kills=0`，几发子弹全打空地）。

| 闸 | 实现 |
|---|---|
| 刷怪门槛 | `CombatSim.step` 在 `passed < 1` 时把 `spawnTimer` 归零，第一道门答完前不刷新 |
| 种子退场 | 种子僵尸 y 改为 `−720 + rng()*140`，撞线距离 720 px ÷ 85 px/s ≈ 8.5 s > 6.8 s |

回归用例 `leaves the opening question free of bites, even at the lane edge`：`aim(-2)`（最坏站位）
走到第一道门，`army` 与 `kills` 都不许变。

## 4. 验证

```
npm run typecheck   → 0 error
npx vitest run      → 5 文件 / 38 用例，连续 5 次全绿（含新增开局保护用例）
```

## 5. 仍未完成（交接给 Phase 5 之后）

1. **动作 clip 还没接**：五个僵尸各有 idle/walk/attack/hurt/death，但视图只循环 `walk`，撞线与受击只有
   逻辑变化，画面上看不出来。
2. `LEVELS[].cap` 7 处定义 0 处读取（难度旋钮空转），仍待处理。


---

# Phase 5 — 正式门模型：门变成可以从下面走过去的门框

日期：2026-12-11。触发问题：`CAMERA_AND_SCALE_SPEC §10` 第 6 项「纵深偏平，门的可穿过感不足」。

## 1. 先量出来的两个缺陷

不是"看着不够好"，是两处可量化的错误：

| # | 缺陷 | 数字 |
|---|---|---|
| 1 | **纸牌从士兵身上穿过** | 纸牌 1.47–2.25 m，士兵头盔 2.5 m ⇒ 每道门经过时都把人的上半身切开 |
| 2 | **读不出"左右各一扇"** | 两张纸牌各 1.66 m、中心 ±0.9 m ⇒ 中间只剩 **0.14 m** 缝，视觉上是一堵纸墙 |
| 3 | 没有门框 | 两根柱子 `±1.62 m` 就在楔形阵（最宽 ±1.97 m）内部，柱子会穿过队形 |

## 2. 新门（尺寸全部来自 `src/world/gateSpec.ts`）

| 项 | Phase 2 | Phase 5 |
|---|---|---|
| 立柱 | ±1.62 m，高 2.5 m | **±2.20 m**，高 3.9 m，带基座/柱帽/斜撑 |
| 门洞 | — | **4.12 m**（最宽楔形 3.94 m，余 0.09 m） |
| 顶梁 | 无（横梁只从柱头向中心挑 1.7 m） | **4.6 m 跨顶梁**，3.74 m 高，两柱连成一个门框 |
| 纸牌高度 | 1.47–2.25 m（穿人） | **2.75–3.61 m**，头盔上方留 **0.25 m** |
| 纸牌位置 | ±0.9 m，间距 0.14 m | 贴柱内侧 ±1.62 m，中间留 **1.84 m 空通道** |
| 阅读角度 | 正对 +z，被 38° 俯角压到 cos38° = **79 %** | 上沿后倾 18°，有效 **94 %** |
| 贴图 | 圆角纸 + 文字 | 撕边纸（12 齿确定性锯齿）+ 折痕 + 语义色带 + 104 px 字号 |

派生关系而不是硬编码：`signTopM = beamUndersideM − signDropM`、`signBottomM = signTopM − signH`，
所以调梁高不会悄悄破坏净空；`tests/gate-spec.test.ts` 反过来用 `CONFIG.army.soldierHeightM` 与真实
楔形阵（`squadSlots(64)`）检查这些派生值，而不是抄一遍数字。

## 3. 新增的探针

| 探针 | 回答什么 |
|---|---|
| `__game.gates()` | 门数 / mesh 数 / 门洞宽 / 纸牌下沿 / 净空 / 通道宽 |
| 同上 `sheet` | **实拍相机投影**出的纸牌屏幕矩形（CSS px），含 18° 倾角的边缘坐标 |
| 同上 `headY` | 同一帧、同一投影下 2.5 m 头盔所在的屏幕行 |

屏幕空间断言替代了口算：`sheet.y + sheet.h ≤ headY`（纸牌下沿必须在头盔行之上）与
`sheet.h ≥ 44 px`（可读下限）。实测 **88.2 × 50.9 CSS px**。

## 4. 实测

| 项 | 数值 |
|---|---|
| mesh / 门 | 14（每侧 base/post/cap/brace/sheet/glow + beam + 触发线），8 门共 **112** |
| draw calls（门前，390×844） | **78**，预算 120 |
| 纸牌屏幕尺寸 | **88.2 × 50.9 CSS px**（倾角生效前应为 42.7） |
| 头盔净空 | 2.75 − 2.50 = **0.25 m** |
| 门洞 vs 最宽楔形 | 4.12 m vs 3.94 m，肩部余量 **0.089 m** |
| 中间通道 | **1.84 m** |
| 控制台 | 0 error（三视口） |
| `npx vitest run` | 6 文件 / **43 用例**（新增 5 条几何契约） |
| `npx playwright test` | 12 条全通过（新增 3 条门契约） |

证据：`docs/evidence/phase5/`（approach / question / 360×800 / before / after）、
`scripts/capture-gate.mjs`（同一脚本拍改前改后）、`scripts/measure-gate-paper.py`（数纸牌像素）。

## 5. 两次方法纠错

1. **相机阻尼会骗过投影测量**：一次性 `step()` 600 帧期间 rAF 被 JS 独占，相机落后约 9 m，
   投出的纸牌跑到屏幕外。改成**分块步进 + 等帧**让相机收敛，数字才对得上画面。
   这条写进了 e2e 的 `marchTo` 注释：一次长 evaluate 得到的投影描述的是玩家永远看不到的一帧。
2. **投影探针第一版漏了倾角**：量出 42.7 px，正好等于 cos38° × 0.86 × 63，看起来"达标 44 的下限
   附近"，其实是拿未旋转的坐标投的。补 `sheetPoint()`（取旋转后的 y 与 z）后才是真实的 50.9 px。
   教训：探针本身也要有独立校验，否则它会把自己的 bug 报成产品数字。

## 6. 已知问题（不属于本阶段）

3D 画面整体偏暗紫、饱和度低：全图**0 个饱和绿色像素**，而门柱是 `0x3ec48b` mint 绿。
核对 Phase 3 的 `docs/evidence/phase3/05-five-zombies.png` 同样为 0，说明这是既有渲染观感
（ACES + 雾 + 弱光），不是本轮引入；但它让纸牌比设计中的奶油白暗一档。**建议单独立项做一次调色 pass。**

---

# Phase 6 — 动画搬到运行时（GLB 只留几何与骨架）

日期：2026-12-11。要求：「人物和丧尸不是从 Poly Haven 找的，场景和动画也不是在 Blender 上生产 GLB 的」。

## 1. 逐条对照

| 要求 | 之前 | 现在 |
|---|---|---|
| 角色/僵尸不来自素材库 | 自建（`tools/blender-*.py`），本来就不是 Poly Haven | 不变 |
| 场景不在 Blender 出 GLB | 地面/路面/路缘/枯树/石头已是代码图元 | 不变；**最后 2 个 Poly Haven 道具（Barrel/Crate）删除**，改为 `addVerge('barrel'/'crate')` 代码生成 |
| **动画不在 Blender 出 GLB** | 士兵 6 clip + 僵尸 27 clip 烘在 GLB 里 | **`export_animations=False`**；动画全部由 `src/entities/rigPose.ts` 在运行时计算 |

## 2. 实现

- `tools/blender-soldier.py` / `blender-zombies.py`：导出参数改为 `export_animations=False`，保留 `export_skins=True`。
  GLB 从 **63–75 KB 降到 5.3–5.9 KB**，`animations: 0`、`skins: 1 / joints: 13`（二进制解析实测）。
- `src/entities/rigPose.ts`（纯函数，无 three）：`poseFor(state, t)` 给 idle/walk/run/shoot/hurt/death 六态的角度。
  走路 = 正弦步态（腿反相、膝盖只向一侧弯、手臂反摆），死亡 = 0.8 s 缓动前扑并定格。
- `src/entities/RigDriver.ts`：按骨名匹配（`thigh.L` 经 GLTFLoader 变成 `thighL`），把
  `poseFor` 的角度**叠加在 bind 旋转上**再 slerp。这条是踩出来的坑：Blender 骨骼局部 Y 沿骨向，
  thigh 的 bind 本身是绕 X 的 180°，直接赋值会把腿翻进躯干，必须 `bind × delta`。
- `SoldierView` / `ZombieRigView`：`AnimationMixer` 全部删除，改为每人一个 `RigDriver` + 自己的相位偏移；
  前 24 人 60 Hz、其余 30 Hz 的分档保留。

## 3. 验证

```
npm run typecheck    → 0 error
npx vitest run       → 7 文件 / 50 用例（新增 tests/rig-pose.test.ts 7 条：
                       腿反相、膝盖单向、幅度上限、步态周期、死亡单调且定格、射击抬臂、确定性）
npx playwright test  → 12 条全通过（骨骼四元数在两次采样间变化 = 驱动真的在跑）
```

GLB 实测：

| 文件 | 字节 | animations | joints |
|---|---:|---:|---:|
| soldier.glb | 5,716 | 0 | 13 |
| walker / runner / brute / bucket / shooter | 5,300–5,928 | 0 | 13 |

## 4. 仍未解决

- 手臂摆动幅度偏小（视觉复核：腿能读出跨步，手臂只是"略微错开"），需要再调 `locomotion()` 的 `armSwing`。
- 死亡/受击/射击三态已写成 pose，但战斗层还没把它们接到具体事件上（僵尸撞线仍播放 walk）。
