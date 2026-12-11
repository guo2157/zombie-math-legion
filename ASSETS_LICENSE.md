# 第三方资产授权台账（ASSETS_LICENSE）

> 建立时间：2026-12-10
> 适用范围：public/ 下随产物分发的全部二进制资产，以及 src/assets/ 内的字体。
> 维护规则：任何新资产进入 public/ 前，必须在本文件登记一行（来源 / 作者 / 许可 / sha256）；未登记即视为不可交付。
> 所有 sha256 为 2026-12-10 实测值，可用于校验发布包是否被替换。

---

## 1. 模型（GLB）

### 1.1 随产物分发

| 文件 | 来源 | 作者 | 许可 | 可再分发 | sha256 |
|---|---|---|---|---|---|
| public/models/props/barrel_01.glb | Poly Haven — Barrel 01 | Jorge Camacho | CC0 1.0 | 是 | 7595fb45b4b25d7f1f37e2c9b284ae2648bc0473b4c0584170c3e25e4e07a179 |
| public/models/props/crate_01.glb | Poly Haven — Old Military Crate | Jack Mava | CC0 1.0 | 是 | d63b41205574d48cfffd56516fb4480805c791015146e4a352d3715b8e9ce0c9 |
| public/models/characters/soldier.glb | 自建（tools/blender-soldier.py 无头生成） | 本项目 | 项目原创（随仓库许可） | 是 | 85b9e2d99d57f9fcfe826493d6e8abb73e00abc580a9e4384dcff64fd86fdb2d |
| public/models/characters/zombies/walker.glb | 自建（tools/blender-zombies.py 无头生成） | 本项目 | 项目原创（随仓库许可） | 是 | 72b6d5512669a20455eedabe11d9835742e8e356b4e6a859dae66294b7053872 |
| public/models/characters/zombies/runner.glb | 自建（tools/blender-zombies.py 无头生成） | 本项目 | 项目原创（随仓库许可） | 是 | 9a68830442f2aad8dba539f1c6545115d43f114e87c2556ced9850c6d1a37731 |
| public/models/characters/zombies/brute.glb | 自建（tools/blender-zombies.py 无头生成） | 本项目 | 项目原创（随仓库许可） | 是 | 9b203b63311433773e0f62705d5f50a5be9af1921b62f08d1df8207e6f9faca9 |
| public/models/characters/zombies/bucket.glb | 自建（tools/blender-zombies.py 无头生成） | 本项目 | 项目原创（随仓库许可） | 是 | 18b190780934d2804d5da0161b6889e24dc224e94629eb1c16db4cae77f06825 |
| public/models/characters/zombies/shooter.glb | 自建（tools/blender-zombies.py 无头生成） | 本项目 | 项目原创（随仓库许可） | 是 | f74e2f5cc01f006161bfff7d8a641c3dcc5bce54cbe16178330f2537ca588403 |

来源页面：https://polyhaven.com/a/Barrel_01 、https://polyhaven.com/a/old_military_crate
CC0 1.0 全文：https://creativecommons.org/publicdomain/zero/1.0/legalcode
CC0 不要求署名，本文件仍完整登记作者，以便后续替换溯源。

### 1.2 已随 2D 版本删除的源模型（2026-12-11）

根目录 `models/` 已随 2D 版本一并删除，以下仅保留删除前的授权记录，便于日后复用同一素材时溯源：

| 文件 | 来源 | 作者 | 许可 | 状态 |
|---|---|---|---|---|
| models/boulder_01_draco.glb | Poly Haven — Boulder 01 | Rico Cilliers | CC0 1.0 | 已删除（非上线资产） |
| models/dead_tree_trunk_draco.glb | Poly Haven — Dead Tree Trunk | Rob Tuytel | CC0 1.0 | 已删除（非上线资产） |
| models/Barrel_01_draco.glb / old_military_crate_draco.glb | Poly Haven | Jorge Camacho / Jack Mava | CC0 1.0 | 已删除；加工版在 public/models/props/ |
| models/zombie_lo_draco.glb | 来源不明，无 URL / LICENSE / 作者，无法证明可再分发 | — | 未知 | **已删除**。五类僵尸已由自建骨骼模型替换（见 1.1）。 |

2D 版本的 `index.html` / `z3d.js` 曾间接引用那个来源不明的僵尸模型；两者均已删除，
仓库与构建产物中不再存在该资产，该阻塞项已消解。

---

## 2. 代码与工具链

| 组件 | 版本 | 许可 | 位置 |
|---|---|---|---|
| Three.js | 0.169.0 | MIT | node_modules/three（构建期打包；旧版 vendor/ 副本已删除） |
| Draco 解码器 | three r169 随附 | Apache-2.0 | public/draco/ |
| KTX2 / Basis 转码器 | 待补 | Apache-2.0 | public/basis/（当前为空目录） |
| Vite | ^5.4.11 | MIT | devDependency |
| TypeScript | ^5.6.3 | Apache-2.0 | devDependency |
| Vitest / Playwright / ESLint / Prettier | 见 package.json | MIT / Apache-2.0 | devDependency，不进产物 |

Draco 三文件实测校验值：

| 文件 | sha256 |
|---|---|
| public/draco/draco_decoder.js | 8625489da79a805f4f2a7d511c3e52d8b4085608a9d2a4d5f4f9de5db0aea04f |
| public/draco/draco_decoder.wasm | a680d927bed9cb864ddbd63521868891af2bfbe755092761b4837487618df8ac |
| public/draco/draco_wasm_wrapper.js | 8bb2952d2ba7d67e1414f8df819410cb0434a666be53f671fff75f68843d76f6 |

Apache-2.0 要求保留版权与许可声明：分发时须随包提供 three 的 LICENSE（MIT）与 Draco 的 LICENSE（Apache-2.0），建议在构建脚本中自动复制到 dist/licenses/。

---

## 3. 字体

| 文件 | 字体 | 作者 | 许可 | sha256 |
|---|---|---|---|---|
| src/assets/fonts/baloo2-800.woff2 | Baloo 2 (800) | Eduardo Tunni / Ek Type | SIL Open Font License 1.1 | 26fb4610d4bc976d2584ca15e66c11465dbc1f267a10dca668fcb3080dfe59c1 |

来源：Google Fonts — https://fonts.google.com/specimen/Baloo+2
OFL 1.1 全文：https://openfontlicense.org/open-font-license-official-text/

OFL 义务：可自由使用与嵌入，但不得单独售卖字体文件；分发时须保留版权声明与许可文本。建议把 OFL.txt 放到 src/assets/fonts/ 并在 README 中标注。

---

## 4. 音频

当前没有任何音频文件。全部音效（15 个）与 BGM 由 WebAudio 实时合成，代码原创，位于 src/audio/（Phase 6 落地）。后续若引入音频素材，逐个登记来源与许可。

---

## 5. 明确排除的来源

| 来源 | 原因 | 结论 |
|---|---|---|
| Mixamo（任意角色或动画） | Adobe 条款禁止再分发原始或衍生资产文件 | 一律不用，含其重定向动画 |
| Sketchfab 未标注许可的模型 | 无法证明可商用 | 不用 |
| 未知来源的 zombie_lo_draco.glb | 同上 | 不得交付 |
| 外部 CDN 直链（unpkg / jsdelivr 等） | 可用性不可控，且不符合离线部署要求 | 一律本地化 |

允许来源白名单：CC0（Poly Haven / KayKit / Quaternius）、CC-BY（须署名）、OFL（字体）、MIT / Apache-2.0（代码）、自建资产。

---

## 6. 交付前检查清单

- [ ] public/ 下每个文件在本文件都有登记行
- [ ] 所有 sha256 与 sha256sum 实测一致
- [x] 来源不明的 zombie_lo 模型已从仓库和构建产物中删除（根目录 `models/` 已移除）
- [ ] dist/licenses/ 含 three（MIT）与 Draco（Apache-2.0）许可文本
- [ ] 字体目录含 OFL.txt
- [ ] 仓库根含 LICENSE（项目自身代码许可，待定：MIT / 私有）
