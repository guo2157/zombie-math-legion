# 资源流水线（ASSET_PIPELINE）

> 版本：2026-12-10，Phase 2 结束时的事实快照
> 范围：`src/` 新 3D 版。旧版 `index.html` 的资源引用不在本文件管辖内，且不得改动。
> 权威顺序：实测数据 > 本文件 > `docs/ASSET_INVENTORY.md` > 其他文档。
> 本文件所有数字均为本轮实测（GLB 二进制解析、目录清点），不是估算，也不是计划值。

---

## 0. 一页结论

| 项 | 现状（实测） | 目标 | 差距 |
|---|---|---|---|
| 角色骨骼 | 0 skin | 士兵 + 5 僵尸共用骨架 | 全部缺失 |
| 角色动画 | 0 animation | 士兵 6 clip、僵尸 5～7 clip | 全部缺失 |
| 角色模型 | 1 个 5,396 面静态网格，来源不明 | 自建低模 6 变体 | 全部重做 |
| 上线道具 | 2 个：barrel 2,682 面、crate 10,476 面 | 4 个环境道具 | boulder 与 dead_tree 未进 public |
| 几何压缩 | Draco（extensionsRequired）已生效 | 角色 Meshopt 或 Draco | Meshopt 解码器未接入 |
| 纹理压缩 | 0 个 KTX2，`public/basis/` 为空目录 | 颜色贴图 KTX2 | 转码器文件缺失，链路断开 |
| 环境主力 | 程序化几何 + CanvasTexture 噪点 | Poly Haven 加工后 GLB | 目前 Poly Haven 只贡献 2 个小道具 |
| 授权文件 | 仓库无任何 LICENSE 文件 | 完整台账 + ASSETS_LICENSE.md | 缺失 |

一句话：**几何压缩通了，纹理压缩断了，角色资产是空的，环境贴图还是程序化的。**

---

## 1. 现状资产总账

### 1.1 源目录 `models/`（5 个文件，1,832,164 字节，186,478 三角面）

| 文件 | 字节 | 三角面 | 用途 | 授权 |
|---|---:|---:|---|---|
| `zombie_lo_draco.glb` | 65,288 | 5,396 | 旧版 z3d 贴图烘焙 | **未知** |
| `Barrel_01_draco.glb` | 134,688 | 2,682 | 桶 | CC0 |
| `boulder_01_draco.glb` | 1,029,636 | 66,122 | 岩石 | CC0 |
| `dead_tree_trunk_draco.glb` | 436,952 | 101,802 | 枯树 | CC0 |
| `old_military_crate_draco.glb` | 165,600 | 10,476 | 军械箱 | CC0 |

5 个文件全部 `skins = 0`、`animations = 0`；共 12 张 1K JPEG（每模型 diff / nor_gl / arm 三张）。

### 1.2 上线目录 `public/models/props/`（2 个文件）

| 文件 | 字节 | primitives | 三角面 | 顶点 | 材质 | 节点 | 贴图 | 生成器 |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `barrel_01.glb` | 134,688 | 1 | 2,682 | 2,086 | 1 | 1 | 3 × JPEG 1K | Blender I/O v4.2.70 |
| `crate_01.glb` | 165,600 | 5 | 10,476 | 8,600 | 1 | 10 | 3 × JPEG 1K | Blender I/O v4.2.70 |

两文件的 `extensionsUsed` 与 `extensionsRequired` 都是 `KHR_draco_mesh_compression`，即**已强制 Draco 压缩**。

### 1.3 必须纠正的三处记录

1. **crate 没有合并**：仍是 5 个 primitive、10 个 node、10,476 面；字节数与 `models/old_military_crate_draco.glb` 完全一致（165,600），贴图名仍是 Poly Haven 原名（`old_military_crate_diff_1k` 等）。它只是复制改名，没有加工。
2. **barrel 同理**：134,688 字节、贴图名 `Barrel_01_explosive_*`，未减面、未卡通化。
3. **boulder 与 dead_tree 从未进入 `public/`**：66,122 与 101,802 面仍留在源目录。当前场景里的 10 块岩石、22 棵枯树是**程序化几何**，不来自这两个 GLB。

所以 `ASSET_INVENTORY.md` 里「boulder 66k → ≤3k、dead_tree 101k → ≤4k、crate 10 个子网格合并」是**计划**，不是已完成。本文件按实测记录，避免后续误判工作量。

### 1.4 运行时真正加载了什么

`src/app/GameView.ts` L103 只请求两个 URL：

```
./models/props/barrel_01.glb
./models/props/crate_01.glb
```

全仓 grep `.glb` 无其他引用。结论：`zombie_lo_draco.glb` 在新 3D 版中**完全未被加载**，战场上的僵尸与士兵都是程序化几何；`boulder` 与 `dead_tree` 完全未使用。

`public/basis/` 目录存在但为空，`KTX2Loader.setTranscoderPath('basis/')` 指向空目录。

---

## 2. 目录约定

```
assets/
├── source/{polyhaven,characters,animations,textures}/   ← 待建（Phase 3）
├── blender/{environment,characters,zombies,props,gates}/ ← 待建，.blend 源工程
├── exported/                                             ← 待建，中间产物
└── manifests/asset-manifest.json                          ← 待建
public/
├── draco/            ← 已就位（3 个文件：512 KB js + 192 KB wasm + 58 KB wrapper）
├── basis/            ← 存在但为空，必须补
└── models/props/     ← 已就位 2 个
（根目录 models/ vendor/ assets/ 已随 2D 版删除；源工程进 assets/blender/，上线资产进 public/models/）
```

原则：上线资产一律进 `public/models/`，源工程进 `assets/blender/`，两者之外的文件不会进入构建产物。GLB 一旦进 `public/`，就必须在 `asset-manifest.json` 有对应条目。

---

## 3. Poly Haven 素材

### 3.1 已核实授权的 4 个

| 源模型 | 作者 | 面数 | 处置 |
|---|---|---:|---|
| Barrel_01 | Jorge Camacho | 2,682 | 保留轮廓，改纯色 + 描边 |
| Old Military Crate | Jack Mava | 10,476 | 合并为 1 primitive、≤2,000 面 |
| Boulder 01 | Rico Cilliers | 66,122 | 减面到 ≤3,000 |
| Dead Tree Trunk | Rob Tuytel | 101,802 | 减面到 ≤4,000 |

四个均为 CC0 1.0，可再分发。

### 3.2 选用原则

1. 只取形状，不取贴图：现有 1K 写实 PBR 与卡通低模冲突，优先改顶点色/纯色材质。
2. 不用 4K；1K 已足够，且 5 m 路面用不到大贴图。
3. 不把外链当唯一来源，一律落地成本地文件。
4. Phase 3 若补充地面材质、木栅栏、沙袋、废旧车辆，逐个登记作者与许可后才可入库。

---

## 4. Blender 加工规范

### 4.1 环境与版本

- 源 GLB 的 `asset.generator` 为 `Khronos glTF Blender I/O v4.2.70`，说明源工程出自 **Blender 4.2 LTS**。
- 本机实测 `which blender` 为空；snap 提供 5.0.1；apt 版本未验证。
- **统一使用 Blender 4.2 LTS**，避免 5.x 的导出参数改名。装好后把 `blender --version` 写入 `assets/manifests/toolchain.txt`。
- 无 GPU 不影响导出（导出不渲染）；磁盘剩 7.1 GB，snap 版约占 1.5 GB。

### 4.2 尺度与朝向（硬约束）

| 项 | 规定 |
|---|---|
| 单位 | Scene unit scale = 1.0，Length = Meters |
| 上方向 | +Y（导出 `export_yup=True`） |
| 角色正面 | +Z（three 中面向 −Z 由实体层旋转，模型本身不预转） |
| 原点 | 脚底中心（3D Cursor 归零后 Origin to 3D Cursor） |
| 变换 | 应用全部 rotation / scale，禁止负缩放 |
| 身高 | 士兵 2.5 m；普通/射手 2.3 m；快速 2.15 m；铁桶 2.4 m；大块头 3.17 m |
| 肩宽 | **≤0.28 m**（最密间距 0.219 m，必须靠描边分离，不能靠缩人） |

身高口径见 `docs/CAMERA_AND_SCALE_SPEC.md` §5.3；改动身高必须同步重算占屏比。

### 4.3 减面与合材质（验收阈值）

| 资产 | 当前面 | 目标 | 允许上限 |
|---|---:|---:|---:|
| barrel | 2,682 | 1,200 | 1,500 |
| crate | 10,476 | 2,000 | 2,500 |
| boulder | 66,122 | 3,000 | 3,500 |
| dead_tree | 101,802 | 4,000 | 4,500 |
| 士兵单体 | — | 3,500 | 4,000 |
| 僵尸变体单体 | — | 4,000 | 4,500 |

合并：同材质多 mesh 先 `Ctrl+J`；道具材质数 ≤1；角色材质数 ≤2（皮肤 / 装备），靠顶点色区分颜色。
清理：删除相机与灯光、`Merge by Distance`、`Recalculate Outside`、只保留必要 UV、删除未用材质槽。

### 4.4 卡通化

- Principled BSDF：Roughness 0.85～1.0、Metallic 0、Specular 0.2。
- 颜色走顶点色或 3～5 个纯色材质，不用 1K PBR。
- 描边用 three 侧的反向外壳（`BackSide` + `MeshBasicMaterial`，顶点沿法线偏移 0.012 m），比在 Blender 里烘第二层省面。
- 明度：环境压暗偏紫，角色提亮，保证 0.22 m 间距下轮廓可分。

### 4.5 角色与骨架

- 一套骨架，士兵与 5 种僵尸共用命名：`root / hips / spine / chest / head / armL / armR / legL / legR / weapon`，骨骼数 ≤20，每顶点影响 ≤4。
- 6 个变体 = 同一骨架 + 不同 mesh 与配件：士兵（步枪 + 头盔）、walker（空手）、runner（前倾、细长）、brute（1.38 倍骨骼缩放、宽肩）、bucket（铁桶头 + 装甲板）、shooter（长枪）。
- 首选单文件 `zombie.glb`：内含 5 个 SkinnedMesh 共享同一 skeleton，加载一次，克隆时按类型只保留对应 mesh。若 `SkeletonUtils.clone` 对多 SkinnedMesh 共享骨架表现异常，退化为 5 个独立 GLB，接受动画数据重复（每 clip 约 10～30 KB）。

### 4.6 动画清单

| 角色 | clip | 时长 |
|---|---|---|
| 士兵 | idle / walk / run / shoot / hurt / death | 0.6～1.8 s |
| 僵尸（5 类共用） | idle / walk / attack / hurt / death | 0.6～1.8 s |
| runner 追加 | run | 0.7 s |
| shooter 追加 | shoot | 0.8 s |

规范：30 fps；循环 clip 首尾同姿态；`death` 一次性、末帧保持；所有 clip 从统一待机姿态起步（避免切换跳变）；`shoot` 在后坐峰值留 2 帧。Action 名与 clip 名完全一致，`export_nla_strips=False`。

---

## 5. GLB 导出设置

脚本化调用（脚本待建）：

```bash
blender -b assets/blender/<name>.blend -P tools/blender-export.py -- --out public/models/<name>.glb
```

Blender 4.2 的 glTF I/O 关键参数：

```python
bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', use_selection=True,
    export_apply=True, export_yup=True,
    export_texcoords=True, export_normals=True, export_materials='EXPORT',
    export_skins=True, export_all_influences=False, export_def_bones=True,
    export_animations=True, export_animation_mode='ACTIONS',
    export_nla_strips=False, export_force_sampling=True, export_frame_step=1,
    export_optimize_animation_size=True, export_anim_slide_to_zero=True,
    export_cameras=False, export_lights=False,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_draco_position_quantization=14,
    export_draco_normal_quantization=10,
    export_draco_texcoord_quantization=12,
)
```

参数名以 4.2 为准（用 `bpy.ops.export_scene.gltf.__doc__` 校对；5.x 不保证兼容）。导出后必须用校验脚本比对 `{tris, verts, materials, images, skins, animations, bytes}` 与清单是否一致，不一致即视为导出失败。

---

## 6. 压缩策略

### 6.1 Draco（在用，勿动）

两个上线 GLB 的 `extensionsRequired` 均为 `KHR_draco_mesh_compression`。`AssetManager` 用 wasm 解码器，文件在 `public/draco/`（512 KB js + 192 KB wasm + 58 KB wrapper），本地部署、无 CDN。`GLTFLoader` 走 wasm 解码器，已在浏览器验证可加载。

### 6.2 Meshopt（依赖已装，未接线）

`three` 自带 `examples/jsm/libs/meshopt_decoder.module.js`。当前**未接入**（全仓 grep 无 `MeshoptDecoder`），因此任何 meshopt 压缩的 GLB 现在都会加载失败。接线方式：

```ts
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
await MeshoptDecoder.ready;
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
```

选型：角色（带骨骼与动画）优先 Meshopt，解码快且对 float 动画友好；静态道具保留 Draco。**同一个 GLB 不同时用两种压缩。**

### 6.3 KTX2（链路断开）

现状：`public/basis/` 为空 → `setTranscoderPath('basis/')` 指向空目录，一旦出现 KTX2 纹理就 404。补法三步：

1. 拷转码器：`cp node_modules/three/examples/jsm/libs/basis/* public/basis/`（`basis_transcoder.js` + `.wasm`）。
2. 生成：`npx @gltf-transform/cli etc1s in.glb out.glb --quality 128`（颜色贴图）；法线用 `uastc` 或保留 JPEG。
3. 保留 `detectSupport(renderer)`；不支持 ETC1S 的设备回退未压缩变体。

当前 0 个 KTX2 纹理，所以还没有故障，但 Phase 7 之前必须补齐或书面放弃。

### 6.4 选型矩阵

| 资产 | 几何 | 纹理 | 理由 |
|---|---|---|---|
| 角色 6 变体 | Meshopt | 无贴图（顶点色） | 实例最多，纹理显存是主要成本 |
| 道具 | Draco | 1K KTX2 或纯色 | 数量少，省显存 |
| 地面 / 道路 | 无 | 程序化 256² | 5 m 路面不需要大贴图 |

---

## 7. Three.js 加载架构

### 7.1 现状（`src/core/AssetManager.ts`）

- 每个 URL 一个 Promise，并发调用共享同一请求。
- 状态机 `idle / loading / ready / failed`，失败记录错误并删除缓存，允许重试。
- `loadAll` 用 `Promise.allSettled`，单个失败不阻塞启动。
- `dispose` 释放 DRACO 与 KTX2 两个 loader。
- 已挂 DRACOLoader（`draco/`）+ KTX2Loader（`basis/`）+ GLTFLoader。

### 7.2 待补

1. MeshoptDecoder 接线（§6.2）。
2. `SkeletonUtils.clone` 封装：角色实例化专用，禁止直接 clone 带 SkinnedMesh 的根节点。
3. AnimationMixer 池：每实例一个 mixer，`AnimationClip` 全场景只加载一份；LOD0（最近 24 人）60 Hz，其余 30 Hz，屏外 0 Hz。
4. 关卡预加载：进入关卡前 `await loadAll([...])`，避免首帧卡顿。
5. 材质与几何共享：克隆后复用同一 `material` 与描边 `geometry` 实例。
6. 失败降级：GLB 失败 → 程序化占位角色（现有方案），并在 HUD 记一次 warning，不静默。

---

## 8. 脚本与工具（待建）

| 文件 | 职责 |
|---|---|
| `tools/blender-export.py` | 按 §5 参数批量导出，输出 manifest 片段 |
| `tools/validate-glb.mjs` | 解析 GLB JSON chunk，打印 tris / verts / materials / images / skins / animations / bytes（本轮已用内联版验证，需固化） |
| `tools/compress-models.sh` | 调 `@gltf-transform/cli` 做 draco / meshopt / etc1s |
| `tools/validate-assets.sh` | 校验 `public/` 与 `assets/manifests/asset-manifest.json` 一致 |
| `assets/manifests/asset-manifest.json` | `{file, source, author, license, url, tris, bytes, sha256}` |

---

## 9. 授权台账

| 资产 | 作者 | 许可 | 可再分发 | 结论 |
|---|---|---|---|---|
| Barrel_01 | Jorge Camacho（Poly Haven） | CC0 1.0 | 是 | 可交付 |
| Boulder 01 | Rico Cilliers（Poly Haven） | CC0 1.0 | 是 | 可交付 |
| Dead Tree Trunk | Rob Tuytel（Poly Haven） | CC0 1.0 | 是 | 可交付 |
| Old Military Crate | Jack Mava（Poly Haven） | CC0 1.0 | 是 | 可交付 |
| Baloo 2 | Eduardo Tunni（Google Fonts） | OFL 1.1 | 是（保留版权声明） | 可交付 |
| `zombie_lo_draco.glb` | 未知 | 未知 | 无法证明 | **不得进入最终交付**，仅作临时占位 |
| Mixamo 任意资产 | — | 禁止再分发 | 否 | 一律不用 |

必须新建仓库根 `ASSETS_LICENSE.md`：上表 + OFL 声明指引 + 每份加工产物的 sha256。当前仓库**没有任何 LICENSE 文件**（`find -iname '*licen*'` 无结果），这是发布阻断项。

---

## 10. 验收清单（Phase 3 出口）

- [ ] 每个上线 GLB 在 manifest 有条目（source / author / license / sha256）
- [ ] `validate-glb` 的 tris 与 manifest 一致，且不超 §4.3 阈值
- [ ] 角色 `skins ≥ 1`、`animations ≥ 5`
- [ ] 单角色材质 ≤2、贴图数 ≤2（目标 0，走顶点色）
- [ ] 肩宽 ≤0.28 m（附 Blender 尺寸测量截图）
- [ ] 原点在脚底、+Y 上、面朝 +Z（导入 three 后截图核对）
- [ ] Draco 或 Meshopt 至少一种生效，控制台无解码错误
- [ ] KTX2：要么有 ≥1 个 KTX2 且 `public/basis/` 就位，要么写明放弃理由
- [ ] `ASSETS_LICENSE.md` 存在，且 `public/` 内无来源不明资产

---

## 11. 风险

| # | 风险 | 等级 | 处理 |
|---|---|---|---|
| 1 | Blender 未安装、版本未定，5.x 导出参数与 4.2 不同 | 高 | Phase 3 第一件事：装 4.2 LTS 并锁定版本 |
| 2 | 6 变体共享骨架在多 SkinnedMesh 克隆下的兼容性未验证 | 中 | 先做 1 个士兵跑通，再扩变体 |
| 3 | 无 GPU 本机，纹理显存与真机 FPS 无法验证 | 高 | 只验 draw calls / 三角形 / CPU 帧预算，FPS 交用户真机 |
| 4 | 磁盘剩 7.1 GB，Blender + 源工程 + 中间件可能吃紧 | 中 | 导出后删 `.blend1`，中间件不进 git |
| 5 | `zombie_lo_draco.glb` 授权不明，若 Phase 3 未替换会卡发布 | 高 | Phase 3 必须产出自建角色，占位不得进 dist |
