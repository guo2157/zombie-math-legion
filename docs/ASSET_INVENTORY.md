# ASSET_INVENTORY — 素材清单与授权核查

> **历史文档（2026-12-11 补注）**：本文清点的是 2D 版本的资产。该版本已移除，文中
> `models/`、`vendor/`、`z3d.js`、`logic.js`、`index.html` 均已删除；当前上线资产见
> `public/models/` 与 `ASSETS_LICENSE.md`。

数据来源：直接解析 GLB 二进制头（JSON chunk）+ 仓库文件清点 + Poly Haven API `api.polyhaven.com/assets?t=models` 逐个核对。所有数字为实测，非估算。

---

## 1. 3D 模型（`models/`，5 个，全部 Draco 压缩）

| 文件 | 大小 | 三角面 | 顶点 | 材质 | 贴图 | 骨骼 | 动画 | 包围盒 (m) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `zombie_lo_draco.glb` | 65 KB | 5,396 | 10,401 | 6 个纯色 PBR（mouth/pants/shirt/skin/eye/bucket） | **0** | **无** | **无** | 1.14 × 2.19 × 1.18 |
| `Barrel_01_draco.glb` | 135 KB | 2,682 | 2,086 | 1 | 3 × 1K JPEG | 无 | 无 | 0.56 × 0.88 × 0.56 |
| `old_military_crate_draco.glb` | 166 KB | 10,476 | 8,600 | 1（10 个子网格共用） | 3 × 1K JPEG | 无 | 无 | 0.93 × 0.36 × 0.68 |
| `dead_tree_trunk_draco.glb` | 437 KB | 101,802 | 52,797 | 1 | 3 × 1K JPEG | 无 | 无 | 3.05 × 0.29 × 0.28 |
| `boulder_01_draco.glb` | 1,030 KB | **66,122** | 115,963 | 1 | 3 × 1K JPEG | 无 | 无 | 1.27 × 1.00 × 1.83 |
| 合计 | **1.83 MB** | **186,478** | 189,847 | — | 12 张 | 0 | 0 | — |

压缩：全部 `KHR_draco_mesh_compression`（`extensionsRequired` 声明，必需解码器）；纹理压缩 **无**（JPEG 1K，`*_diff_1k` / `*_nor_gl_1k` / `*_arm_1k` 三件套，Poly Haven 命名规范）。僵尸模型带 `KHR_materials_emissive_strength`（眼睛 emissive 强度 4）。

### 1.1 僵尸模型 —— 关键结论

`zombie_lo_draco.glb` 的结构是：**1 个节点**（`ZombieGrunt`）、1 个 mesh、6 个 primitive（按材质分组的色块身体）、**0 个 skin、0 个 animation、无 UV 用不到贴图**。

因此：

- 它**不能**承担"真正的 3D 人物"——没有可播放的动作，`z3d.js` 的"动画"只是渲染两帧时整体旋转 ±3.15°（`bakeAll()` L185-187）。
- 它当前承担了 6 个角色身份（5 类僵尸 + 士兵染色），全部靠 `TINTS` 染色 + 缩放 + 加帽子/加枪（`buildInstance()` L99-135）。
- **可以**留作"低模剪影族"的参考/占位，或者当作坏掉的桶/雕像类道具。

### 1.2 环境道具

| 文件 | Poly Haven 名称 | 作者 | 类别 | 授权 | 结论 |
| --- | --- | --- | --- | --- | --- |
| `Barrel_01_draco.glb` | Barrel_01 | Jorge Camacho | industrial / containers | **CC0 1.0** | 可用（面数友好），材质需卡通化 |
| `boulder_01_draco.glb` | Boulder 01 | Rico Cilliers | rocks / nature | CC0 1.0 | **需大幅减面**（66k 面只做路边石头） |
| `dead_tree_trunk_draco.glb` | Dead Tree Trunk | Rob Tuytel | nature / plants | CC0 1.0 | **需减面**（101k 面），且是"倒木"，缺立树 |
| `old_military_crate_draco.glb` | Old Military Crate | Jack Mava | props / containers | **CC0 1.0** | 可用；10 个子网格建议合并 |

授权核查方式：Poly Haven 全站素材为 CC0 1.0（可商用、可改名、无需署名），上表作者名取自其 API 的 `authors` 字段，可逐条复核 `https://polyhaven.com/a/Barrel_01` 等页面。**但仓库内没有任何 LICENSE / ATTRIBUTION 文件** —— Phase 1 必须补 `ASSETS_LICENSE.md`（CC0 也建议记录来源，便于日后替换）。

### 1.3 来源不明资产（阻塞项）

- `models/zombie_lo_draco.glb`：`asset.generator = "Khronos glTF Blender I/O v4.2.70"`，无版权字段；`z3d.js` L2 注释称其 "from zombie-3d"（外部项目名，无链接、无授权声明）。
- 结论：**授权不可证实**。处置二选一：(a) 找到原项目并记录许可；(b) Phase 3 用自建/CC0 骨骼角色替换，此文件不进入最终交付。

---

## 2. 动画资源

| 类型 | 数量 | 说明 |
| --- | --- | --- |
| GLB 内置动画 | **0** | 5 个文件 `animations: []` |
| 骨骼（skin/joint） | **0** | 无蒙皮网格 |
| 动作片段（`clips/`） | **0** | `clips/` 是 60+ 张 PNG 截图 + 1 个 `bite.mp4`（1.2 MB 录屏），**不是动画资产** |
| 伪动画（代码） | 1 | `z3d.js` 烘焙 2 帧根节点旋转；`index.html` 里僵尸 `sway`、士兵 `sin(elapsed*9+i*.7)*.9` 浮动（L933）、待机摆动（L569） |

**Phase 3 需要从零准备（这是全项目最大缺口）：**

- 士兵：`idle / walk / run / shoot / hurt / death` 6 个 clip（建议同一骨架，5–8 千面，1 套材质）
- 僵尸 ×5：`idle / walk / attack / hurt / death`（runner 加 `run`；shooter 加 `shoot`）—— 可共享骨架与动作，靠网格变体/材质区分
- 合计约 **11 个 clip、6 个角色变体**

---

## 3. 贴图

| 来源 | 数量 | 规格 | 压缩 |
| --- | --- | --- | --- |
| 环境道具 PBR | 12 张（diff/normal/arm × 4 模型） | 1K JPEG | 无（未用 KTX2） |
| 僵尸 | 0 | 纯 `baseColorFactor` 色块 | — |
| UI/世界 | 0 | 全部程序化（`sprite()` 画 14×18 像素图；`drawPail()` 画铁桶） | — |
| 字体 | 1 | `assets/baloo2-800.woff2`，33 KB，weight 600–900 | — |

除字体外**没有任何图片资产**：夜空的星、墓碑剪影、路面色带、门牌纸纹、粒子全部是 Canvas 2D 实时绘制。迁移时要决定"哪些变成 3D 材质、哪些变成 CSS"——不存在"搬贴图"这件事。

---

## 4. 音频

| 类型 | 数量 | 实现 |
| --- | --- | --- |
| 音频文件 | **0** | 无 mp3/ogg/wav |
| 音效 | 14 | WebAudio 振荡器 + 带通噪声：`sndShoot/sndHit/sndKill/sndRight/sndWrong/sndKey/sndBite/sndWin/sndLose/sndClang/sndBreak/sndUi/sndLevelClear/sndFoeShot/sndHurt`（L212-230） |
| BGM | 1 首 16 步循环 | 100 bpm，`setInterval(150ms)`；`BASS_F[8]` + `LEAD_F[16]`，bass 三角波 + lead 方波 + kick + hat（L180-210） |
| 音量/静音 | 有 | `MUSIC_VOL=.12`、`muted`、`musicBus` 增益；`wake()/unlockAudio()` 处理自动播放限制 |

结论：**音效层不需要找素材**，把现有合成器包进 `AudioManager` 即可满足"统一管理 + 音量 + 静音 + 自动播放限制"。注意保留"点击才解锁"的行为（`unlockAudio()` L1451-1455）。

---

## 5. 引擎与工具链

| 项 | 版本 / 情况 |
| --- | --- |
| three | **r169**（`vendor/three.module.js` 1.3 MB，`REVISION='169'`） |
| 加载器 | `GLTFLoader.js` / `DRACOLoader.js` / `OrbitControls.js` / `BufferGeometryUtils.js`（同 r169，examples/jsm 原样拷贝） |
| Draco 解码器 | `draco_decoder.js`(512 KB) + `draco_decoder.wasm`(192 KB) + `draco_wasm_wrapper.js`，**本地部署**，`setDecoderConfig({type:'js'})` 强制 JS 版（`z3d.js` L169） |
| 加载方式 | `importmap` → `./vendor/three.module.js`，无打包器 |
| 测试/工具 | `tools/{shoot,audit,sim,won,shots-levels,live-check}.mjs`，仅依赖 Node 22 内置 WebSocket + 系统 Chrome，**零 npm 依赖** |
| 构建 | 无。生产环境就是静态目录（当前线上 `http://212.64.16.68:8896/`） |

Draco 用 JS 解码器是刻意的（`type:'js'`），wasm 只在某些环境才走 —— 新版建议改用 wasm 并在 `public/draco/` 本地放一份。

---

## 6. 素材处置结论

| 素材 | 处置 | 理由 |
| --- | --- | --- |
| 4 个 Poly Haven 环境 GLB | **可用，需 Blender 处理**：减面（boulder 66k→≤3k，tree 101k→≤4k）、合并材质、贴图换纯色/渐变 | CC0 可商用；现面数对 84 人场景是灾难 |
| 僵尸 GLB | **降级为占位**，最终由自建骨骼角色替换 | 无骨骼无动画，授权不明 |
| Baloo 2 字体 | **直接用**（CSS `@font-face`） | 33 KB，本作数字性格来源 |
| 合成音效 | **直接用**（重构成类） | 零加载、零版权 |
| 程序化精灵 | **保留为加载期占位** | 3D 资源未就绪时保证可玩 |
| 需新增（Phase 3/5） | 士兵 ×1、僵尸变体 ×5（或 1 套网格 + 5 套材质/配件）、门 ×2（加/减）、地面/路面、路障/帐篷/灯杆、子弹与命中粒子 | 用户方案的硬性要求 |

---

## 7. 授权风险登记

| 资产 | 风险 | 建议 |
| --- | --- | --- |
| 僵尸 GLB | 高（来源不明） | 找源或替换；不得随最终版发布 |
| Poly Haven 4 件 | 低（CC0） | 补 `ASSETS_LICENSE.md` 记录名称/作者/URL/CC0 |
| 字体 Baloo 2 | 低（OFL） | 记录 OFL 文本 |
| 未来角色资产 | **高**（最容易踩坑） | 只接受 CC0（KayKit / Quaternius / Poly Haven）或自建；Mixamo 资产**默认不可再分发**，如使用须确认 Adobe 条款并在文档中标注，且不得作为项目内再分发文件 |
