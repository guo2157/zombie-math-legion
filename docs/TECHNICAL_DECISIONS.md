# TECHNICAL_DECISIONS — 3D 重构技术裁定

本文件把用户方案中的技术选型落成**可执行的具体数字与规则**，并记录裁定理由。凡与 `GAMEPLAY_BASELINE.md` 冲突者，玩法以基线为准，表现以本文件为准。

---

## 1. 技术栈（锁定）

| 层 | 选型 | 版本/说明 |
| --- | --- | --- |
| 构建 | **Vite 5** + TypeScript 5（strict） | 替代现在的 `importmap` + 裸文件；`three` 由 npm 提供，不再 vendor 拷贝 |
| 3D | **three** | 与现有 vendor 同版起步（r169），npm 安装后锁版本，避免"vendor 与 npm 混用"双份 three |
| 加载 | `GLTFLoader` + `DRACOLoader` + `KTX2Loader` + `MeshoptDecoder` | 解码器全部 `public/draco/`、`public/basis/` 本地部署（禁止 CDN） |
| 建模 | **Blender 4.0.2**（apt 可装）+ `-b -P` 脚本化 | 本机无 Blender，Phase 3 第一步安装 |
| 压缩 | **Draco**（几何）+ **KTX2**（仅对新增位图）+ Meshopt（可选，不与 Draco 叠加） | 禁止对同一模型同时 Draco+Meshopt |
| 单测 | **Vitest**（node 环境，不加载 three） | 规则层零 three 依赖是硬约束 |
| E2E | **Playwright**（chromium）+ 现有 CDP 脚本保留 | E2E 依赖 `?debug=1` 暴露的调试 facade |
| Lint/格式化 | ESLint（typescript-eslint）+ Prettier | 无历史包袱，一次配好 |

**裁定：不引入任何物理引擎**（cannon/rapier）。碰撞只用 Sphere / AABB / 距离比较，理由：本作战斗是"直线上行 vs 直线下行"，物理引擎的收益为零、成本（包体、确定性、tick 同步）为负。

## 2. 世界坐标规范（唯一权威）

```
1 unit = 1 metre
+X = 战场右侧        +Y = 上        −Z = 队伍前进方向（僵尸来的方向）
```

> **实现修订（Phase 1 实测）**：原方案写的是 `+Z = 前进方向`。three.js 的相机 `up=+y` 时，
> 沿 +z 看会把画面左右镜像（世界 +x 出现在屏幕左侧），门牌的左右会整体反掉。
> 因此改为 **前进 = −z**（three 的原生视线方向），屏幕右 = 世界 +x。方案里"士兵沿 Z 轴前进"
> 的意图不变，只是符号换成 −。

| 概念 | 2D 基线 | 3D 定义 | 换算 |
| --- | --- | --- | --- |
| 路面宽度 | 274 px | **5.0 m**（x ∈ [−2.5, +2.5]） | 1 px ≈ **0.01825 m** |
| 队伍可站范围 | 63…297 px | x ∈ [−2.13, +2.13] | 夹取 |
| 防线 | `LINE_Y=500` | **z = 0** 平面 | 换命判定 `zombie.z <= 0` |
| 阵型顶点 | `apexY=520` | z = 0；后排向 −z 展开（行距 8px → **0.35 m**） | |
| 门间距 | 410 px | **7.48 m** | 首门 12.4 m，末门 64.8 m |
| 门触发 | `gate.y=470`（距队 50px） | 队伍 z 距门 ≤ **0.91 m** 时弹题 | |
| 僵尸出生 | y −20…−250（距队 540–770px） | `z = playerZ − 9.9 … −14.1` | |
| 僵尸速度 | walker 62–84 px/s | **1.13–1.53 m/s**（时间常数不变，手感不变） | ×0.01825 |
| 子弹 | 430 px/s 垂直 | **7.85 m/s 沿 −z** | 见 §2.1 |
| 摄像机可视深度 | 640 px | ≈ **12.4 m**（正交，竖向视野 12.4 m，宽 7.0 m） | |

**硬规则：`src/world/Units.ts` 是全项目唯一的 px→m 换算入口**（`PX_TO_M = 0.0438`，`gateZ(i)`, `laneX(px)` 等工具函数）。任何模块里出现裸 `0.0438` 视为 review 阻断。

### 2.0 世界绝对尺度：为什么是 5 m 路面 / 2.5 m 士兵

世界里所有速度、门距、出怪距离都是**时间驱动**的（`px/s × PX_TO_M`），所以把"米"整体缩小
不会改变任何一关的节奏——它只改变**画面里人有多大**。竖屏 9:16 下，正交竖向视野 12.4 m 时
横向只有 7.0 m：路面 5 m 填满画面、两侧各留 1 m 给路肩/树，2.5 m 的士兵约占屏幕高度 10.4%
（实测 144 图像像素 / 72 CSS px @390×844）。

正交相机俯角 52°，竖直物体在屏幕上会被 `cos(52°)≈0.62` 压缩，所以"看起来够大"的士兵
必须比直觉更高：2.5 m 的模型在画面上约等于 1.55 m 的透视高度。

**由此产生一条硬约束给 Phase 3**：楔形阵最密时间距只有 12 px ≈ **0.22 m**，而人形肩宽若要
分开至少需要 0.6 m。原版 2D 也是这样——18 px 精灵放在 12 px 间距上，本来就重叠 33%，读作
"一坨人"。所以 3D 士兵网格必须 **≤0.3 m 宽 + 深色描边**，否则整队会糊成一块；
想让个体彻底分开就必须改阵型间距，而间距 = 火力覆盖宽度，那属于**改玩法**，Phase 4 再拍板。

### 2.1 子弹速度为什么保留 7.85 m/s

它是"玩法时间常数"而不是物理常数：僵尸从 25 m 外冲来、子弹 1.3 s 到达，才能形成现在"先开火、后接触"的节奏。把子弹改成 300 m/s 会让所有僵尸在屏幕外就被打死 —— 那是**改玩法**。处置：

- 逻辑弹速固定 `0.01825 × 430`；
- 视觉上把弹体做成 0.35 m 长的加性曳光（`MeshBasicMaterial` + 拉伸几何），看起来像弹道而非飞镖；
- 命中判定在**到达时刻**结算（不允许"视觉先到、伤害后到"）。

## 3. 场景布局（Z 轴分段）

| 区段 | z 范围 | 内容 |
| --- | --- | --- |
| 后方营区 | −14 … −6 | 帐篷/箱子/灯杆（Poly Haven 道具，减面后） |
| 队伍区 | −6 … 0 | 楔形阵型（最多 64 人） |
| 交战线 | 0 … 12 | 僵尸下行、射手停火区（对应 70<y<404 px → 3…17.7 m） |
| 门区 | 每 18 m 一组 | 加法门/减法门（左右各 1，中心距 ±2.6 m 对应 ±60 px） |
| 远景 | 60 … 90 | 尸群剪影墙（**用 InstancedMesh 的静态剪影**，不是真僵尸）、枯树、墓碑、雾 |
| 天幕 | — | 深紫夜景：`scene.background` 渐变 + 少量星点（Sprite 或 shader） |

雾：`FogExp2(0x12102a, 0.012)`，让 60 m 外的剪影自然消隐，替代现在的 `drawTopFade()` 渐隐带。

## 4. 摄像机

- 类型：**OrthographicCamera**（等距感强、84 人不因透视变形、边缘不打折）。
- 参数（集中在 `CameraManager.CONFIG`）：

```
pitch = 52°            // 俯角：能看清阵型与前方僵尸（更陡会压扁人形）
yaw   = 0°             // 正对 +z，不做斜 45°（竖屏窄长，斜视会切掉侧翼）
viewHeight = 12.4 m     // 竖向可视高度（宽 7.0 m @9:16）
target   = (0, 1.2, squadZ - 6)   // 相机永不横移：整条赛道始终在画面内
follow: z 用 critically-damped 平滑（τ≈0.25s），x 直接跟（横移要跟手）
near/far = 1 … 200
```

- 可视裁剪：`orthoTop/Bottom = ±13`，`left/right = ±13×aspect`；竖屏 9:16 时宽度 ≈ 7.3 m —— **只看到 12 m 路面的 60%**，这是刻意的：横移才有意义，边缘道具作为"出画"的视觉引导。
- 禁止 OrbitControls / 玩家自由旋转；只在"结算/标题"页允许极缓慢的自动环绕（如果加，也必须能一键关掉）。
- 摄像机不得让任何实体出画：`target.z` 取"队伍 z"与"最近僵尸 z"的加权，且夹在 `[squadZ, squadZ+12]`。

## 5. 灯光与阴影预算

| 项 | 规格 |
| --- | --- |
| HemisphereLight | sky `#bdd0ff` / ground `#3a2f4a`，强度 0.55 |
| AmbientLight | `#8890b8`，0.35 |
| DirectionalLight（主光） | `#fff1d6`，强度 2.6，方向 (0.4, 1.0, 0.6)；**唯一投影光源** |
| 阴影 | `PCFSoftShadowMap`，贴图 **2048²**，shadow camera 紧紧包住"队伍 ±7 m"，`bias=-0.0008` |
| 补色光 | 2 个 PointLight（薄荷 `#4ee08a` / 靛蓝 `#4a86ff`）不投影，模拟原 `z3d.js` 的双边轮廓光 |
| 暖光池 | 队伍处一盏 `#ffc25c` PointLight + 地面贴花（对应原 `drawWorld` 的暖池，L778-780） |

规则：**只有角色投/受阴影**；道具只 receive；远景剪影 castShadow=false。任何"全场高精度阴影"都被视为性能违规。

## 6. 资源加载策略

```
启动（首屏 < 2s 可玩）
├─ 关键：soldier.glb（LOD0）+ 地面/路面几何 + 字体 + UI CSS
├─ 并行：5 个僵尸 GLB、门 GLB、环境道具（按关卡懒加载）
└─ 降级：任何 GLB 失败 → 用程序化占位（现有 pixel sprite 的 3D 对应：胶囊/方块）并记录
```

- **不允许**整包等待：`ready → marching` 的门槛只要求 soldier + ground。
- 每关只加载该关需要的道具（`levels/level-0X.json` 里声明 `props`）。
- 全部资源走 `AssetManager` 缓存（URL→Promise），同一 URL 只解析一次；`dispose()` 时释放 geometry/material/texture 与 mixer。
- 版本化：`public/models/...` 文件名带内容 hash（Vite `assetsInclude` + 构建时重命名），避免"改了模型浏览器还用旧缓存"。

## 7. 性能原则（可度量的硬指标）

| 指标 | 目标 | 采集方式 |
| --- | --- | --- |
| Draw calls | **≤ 120**（64 人战斗场景） | `renderer.info.render.calls` |
| Triangles | ≤ 350 k | `renderer.info.render.triangles` |
| 逻辑 update | ≤ **2.0 ms/帧**（不含渲染） | 自建 profiler（`performance.now()` 包 `systems.update`） |
| 动画更新 | LOD0（最近 24 人）60 Hz；其余 **30 Hz**；屏幕外 0 Hz | AnimationSystem 的 `updateRate` |
| GC | update 循环内**零** `new Vector3/Array` | 复用 `_v3a/_v3b` 模块级临时量；CI 里 ESLint 规则禁止 `new THREE.Vector3` 出现在 `systems/` |
| 内存 | 连续重开 10 次，`usedJSHeapSize` 不单调增长（±10%） | Playwright 采样 |

- 角色：**SkinnedMesh + 共享骨架/几何**（`SkeletonUtils.clone`），每角色独立 `AnimationMixer`（64 个 mixer 是可接受的，成本在骨骼矩阵更新）。
- **绝对不用** InstancedMesh 承载带独立骨骼动画的角色（用户方案已明确）。
- 静态道具/剪影/墓碑/星点：`InstancedMesh` 或 `Points`。
- 对象池：子弹（cap 320）、命中粒子（cap 260）、飘字（3D Sprite，cap 40）、门牌（不池化，最多 2 可见）。
- 阴影更新：`light.shadow.autoUpdate = false`，队伍移动超过 0.5 m 才 `needsUpdate = true`。

**关于本机的诚实说明**：这台服务器（4 核 / 3.6 GB / 无 GPU，WebGL 走 swiftshader）**不能**用来宣称"60 FPS 达标"。本机只验证：draw calls、三角形数、CPU 帧预算、逻辑正确性、内存趋势。**FPS 必须在有 GPU 的真机（用户手机/桌面）上测并附截图或录屏**，否则视为未验收。

## 8. 角色与动画资产策略

优先级（已裁定，不再询问）：

1. **Blender 自建低模卡通角色 + 自建骨架**（首选）：士兵 1 套、僵尸 1 套共用骨架，5 个变体靠网格/配件/材质区分（runner 瘦高倾身、brute 1.38 倍体型、bucket 加桶、shooter 加枪）。
2. **CC0 带骨骼包**（KayKit / Quaternius）作为加速路径：只接受明确 CC0 且允许再分发的包。
3. **Mixamo 一律不用**：其条款限制再分发，与"资源随仓库发布"冲突。

动画清单（最少）：
```
soldier: idle, walk, run, shoot, hurt, death
zombie : idle, walk, run(仅 runner), attack, hurt, death
shooter: + fire（可由 attack 复用）
```
技术约束：单个 clip ≤ 2 s、30 fps 烘焙、只 key 必要骨骼（≈20 根）；Death 用 `clampWhenFinished + LoopOnce`，其他 `LoopRepeat`；切换用 `crossFadeTo(0.15)`，每帧不重建 Action。

## 9. 入口与迁移（双轨已收口）

> Phase 8 起只有一条轨道：`index.html` 就是 3D 游戏，`/` 直接进入，没有 `/legacy/`。
> 2D 文件、`game.html` 与 `copy-legacy` 构建步骤已删除，`vite.config.ts` 用 `appType: 'mpa'`
> 保证 `/legacy/` 之类路径返回真 404。下面保留的是收口前用过的对照方法。

```
/                      → 3D 游戏（Vite 构建产物，唯一入口）
```

- 规则对照门（仍在 CI 常跑）：
  1. Vitest：原 `logic.js` 的 7 条自测由 `tests/rules.test.ts` 承接，在新 `src/game/rules/` 上原样通过；
  2. `levels/*.json` 与 `tests/fixtures/levels.frozen.json`（收口前从 `GATES/LEVELS` 冻结）逐字段 diff 为空；
  3. 平衡回归：`tests/parity/sim.test.ts` 用同一套策略驱动新规则，结果落在基线区间（blind 第1关死、greedy 到 5–6 关、dodge 有通关）。

## 10. 测试分层

| 层 | 工具 | 覆盖 |
| --- | --- | --- |
| 规则单测 | Vitest | 出题/校验/门计算/人数上下限/阵型槽位/僵尸属性/伤害/胜负/关卡推进/计分 |
| 系统单测 | Vitest（headless three 不参与） | MovementSystem 的位移公式、CollisionSystem 的 AABB 判定、SpawnSystem 的随机分布（注入 seed） |
| E2E | Playwright | 开新局 → 过门 → 答题 → 人数变化 → 战斗 → 过关 → 下一关 → 暂停/恢复 → 重开 → 胜负面板 |
| 视觉 | Playwright 截图 diff | 仅关键帧（首屏/战斗中/答题/结算），阈值宽（像素级抖动会误报） |
| 平衡 | Vitest + 加速时钟 | 三策略回归 |
| 性能 | Playwright + `renderer.info` | §7 指标 |

**`?debug=1` facade 契约**（替代现在的 `window.__omGame`，字段同构 + 3D 扩展）：

```ts
window.__game = {
  state(): GameStateSnapshot,      // phase, level, army, gates, enemies, score…
  step(dt: number): void,          // 推进固定步长（不渲染）
  answer(n: number): void,
  aim(x: number): void,            // 世界 x（米）
  spawn(type, x, z): void,         // QA 投放
  stats(): { calls, triangles, updateMs, mixerCount },
  reset(level?: number): void,
}
```

## 11. 风险与对策（工程侧）

| 风险 | 对策 |
| --- | --- |
| 无 GPU，FPS 无法本地验证 | 先做 §7 的可度量指标；FPS 交给用户真机，提供 `?stats=1` 面板 |
| Blender 未安装 | Phase 3 step 0：`apt install blender`（4.0.2），脚本化建模，产物 CI 可复现 |
| 64 人 × 独立 mixer 的 CPU 成本 | 30 Hz 降频 + 远处冻结 + 单骨架共享（`SkeletonUtils.clone` 共享 geometry/material） |
| 正交相机 + 阴影 → 阴影分辨率不够 | shadow camera 只包 ±7 m，2048² → 约 2.9 cm/texel，够用 |
| 竖屏视野太窄 | 视野 26 m 高、7.3 m 宽；横屏时自动提高 `viewHeight` 到 20 m 并放宽 x |
| 环境道具风格写实 | 换平面材质/顶点色；纹理直接丢弃（保留形状） |
| 全量重写导致回归失控 | 双轨 + 每阶段跑 §9 的 3 个对照门 |

## 12. Phase 1 实施步骤（下一步就按这个做）

1. `git switch -c feat/3d-refactor`；补齐 `docs/`（本阶段产物）并提交。
2. `npm init` + 安装 `vite typescript three @types/three vitest @playwright/test eslint prettier`；`npm ls three` 确认单版本。
3. `vite.config.ts`：`base:'./'`、`build.target:'es2022'`、`assetsInlineLimit:0`、`publicDir` 里放 `draco/`。
4. 搬规则：`logic.js` → `src/game/rules/{math.ts,line.ts,battle.ts,score.ts}`（纯函数、无 three），`tests/game-rules.test.ts` 复刻 7 条自测。
5. 冻结关卡：`levels/level-01..07.json`（字段：`army,hp,gap,burst,brute,bucket,gun,horde,gates[8][2]`），写 `tests/levels.test.ts` 与旧 `GATES/LEVELS` 逐字段 diff。
6. 骨架代码：`Game`/`GameLoop`（固定步长 1/60 + accumulator + 最多 5 次补偿）/`GameState`/`EventBus`/`AssetManager`/`ObjectPool`/`ResizeManager`，先不接 3D，用 `?debug=1` 打印 phase。
7. 最小 3D：`SceneManager/CameraManager/Renderer/Lighting` + 一块 12 m 宽地面 + 一个门占位方块；相机按 §4 参数；跑通 `marching` 的 z 位移。
8. 验证：`npm run typecheck`（0 error）、`npm run test`（规则全绿）、`npm run dev` 打开无报错、`/legacy/` 旧版仍可玩。
9. 提交并输出 Phase 1 报告（含 `renderer.info` 首帧数字与截图）。
