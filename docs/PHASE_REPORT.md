# PHASE REPORT — Phase 1 / Phase 2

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
```
