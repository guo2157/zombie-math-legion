# 资产授权登记（ASSETS LICENSE）

本文件登记仓库内所有第三方与自建 3D 资产的来源与授权。红线：**Mixamo 一律不用**；只接受 CC0 或自建。

## 1. 自建资产（本项目所有，随仓库分发）

| 文件 | 生成方式 | 授权 |
|---|---|---|
| `public/models/characters/soldier.glb` | `tools/blender-soldier.py` 程序化生成，Blender 4.2.23 LTS 无头导出 | 本项目原创，无第三方权利 |

再生成方式：

```bash
blender -b -P tools/blender-soldier.py
```

脚本内自带断言（三角形 ≤ 3500、骨骼 13、clip 6），产物可复现，不依赖任何外部素材或贴图。

## 2. 第三方资产：Poly Haven（CC0）

| 文件 | 原始来源 | 授权 |
|---|---|---|
| `public/models/props/barrel_01.glb` | Poly Haven | CC0 1.0 Universal |
| `public/models/props/crate_01.glb` | Poly Haven | CC0 1.0 Universal |

CC0 允许商用、修改、再分发，无需署名。此处仍登记来源以便追溯。

## 3. 未采用的候选与原因

| 来源 | 结论 |
|---|---|
| Mixamo | 授权条款不可证实可商用，红线排除，不得引入 |
| KayKit / Quaternius CC0 角色包 | 授权合规，但风格与五种僵尸剪影不统一，且肩宽需收到 0.28 m 必须二次改模，本轮未采用 |
| 僵尸 GLB（早期候选） | 授权不可证实，已降级为占位，不进入最终交付 |

## 4. 待补

- 五种僵尸改为骨骼 GLB 时，逐个人形资产都要在本文件登记来源与授权。
- 若引入音效，需同样登记（CC0 或自建）。
