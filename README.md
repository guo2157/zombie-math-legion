# 丧尸数学军团 · Zombie Math Legion（3D）

Three.js 实时 3D 版：小队自动建军行军，穿过「加减法门」答对题目改变人数，最后在防线前与尸潮决战。
人数就是生命，撞线同归于尽，七个关卡递进。

**本项目只有一个游戏版本。** 访问 `/` 直接进入 3D 游戏，没有 2D 版本、没有 `/legacy/` 入口、
没有构建期的旧版复制步骤。2D 版本已于 2026-12-11 从仓库移除（历史仍在 git 里）。

## 快速开始

```bash
npm install
npm run dev        # http://localhost:5175/
```

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | Vite 开发服务器（端口 5175） |
| `npm run build` | `tsc --noEmit` + `vite build` → `dist/` |
| `npm run preview` | 预览 `dist/`（端口 4175） |
| `npm run typecheck` | TypeScript 严格模式检查 |
| `npm run test` | Vitest 单元测试（规则 / 关卡 / 阵型 / 无渲染流程） |
| `npm run e2e` | Playwright 端到端（系统 Chrome + swiftshader，端口 5175） |
| `npm run lint` | ESLint |

## 目录

| 路径 | 内容 |
| --- | --- |
| `index.html` | 唯一入口：`canvas#scene` + HUD/答题/结算的挂载点 |
| `src/main.ts` | 装配：Game + GameView + UI + 输入 + 调试门面 `window.__game` |
| `src/app/` | 游戏状态机、视图编排、配置 |
| `src/core/` | 游戏循环、事件总线、对象池、资源加载、时间 |
| `src/engine/` | WebGLRenderer、场景、相机、灯光、环境、尺寸管理 |
| `src/entities/` | 小队、士兵 GLB 视图、僵尸 GLB 视图与五类变体 |
| `src/game/` | 关卡数据/管理、战斗模拟、纯规则（math / line / battle / score / formation / zombies） |
| `src/world/` | 世界单位换算与门规格 |
| `src/ui/` | 开始页、HUD、答题面板、结算面板、僵尸图鉴 |
| `src/styles/` | 全局样式与游戏样式 |
| `public/models/` | 上线 GLB：士兵、五类僵尸、道具 |
| `public/draco/`、`public/basis/` | Draco / KTX2 解码器（本地部署，无 CDN） |
| `levels/` | 七关数据（`level-01..07.json`） |
| `tests/` | Vitest 单测 + `tests/e2e/` Playwright + `tests/fixtures/` 冻结关卡基线 |
| `scripts/` | 证据截图、探针、部署冒烟脚本 |
| `tools/` | Blender 无头建模脚本（士兵 / 僵尸） |
| `docs/` | 技术决策、资产管线、玩法基线、阶段报告 |

## 资产与回退

- 角色是**骨骼动画 GLB**（`public/models/characters/`），由 `tools/blender-soldier.py`、
  `tools/blender-zombies.py` 无头生成；道具来自 Poly Haven（CC0）。
- 授权台账见 `ASSETS_LICENSE.md`，任何新资产进 `public/` 前必须登记。
- **模型加载失败时保留程序化 3D 占位体**（方块士兵 / 方块尸群），游戏照常可玩，
  绝不会退回 2D 渲染。

## 文档

- `docs/GAMEPLAY_BASELINE.md` — 玩法与数值基线（数值冻结在 `levels/*.json`，
  并由 `tests/fixtures/levels.frozen.json` 锁定）
- `docs/TECHNICAL_DECISIONS.md` — 引擎、相机、材质与入口/测试分层决策
- `docs/ASSET_PIPELINE.md` — 资产加工与压缩流程
- `docs/CAMERA_AND_SCALE_SPEC.md` — 相机、比例与可读性规格
- `docs/PHASE_REPORT.md`、`docs/REFACTOR_AUDIT.md`、`docs/ASSET_INVENTORY.md` — 历史阶段记录
