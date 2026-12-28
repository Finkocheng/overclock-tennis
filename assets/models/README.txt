将带 PBR 贴图（建议用 tools/compress_glb.py 压到 1024x1024 贴图）的 .glb 模型按以下文件名放入本目录：

- penguin.glb          （极寒企鹅）
- lion.glb             （烈焰墨墨姬）
- mecha.glb            （超频机甲）
- racket_default.glb   （可选：通用 3D 球拍）

放好后重新运行 `node build.mjs`，构建脚本会自动刷新 manifest.json 并同步到 发布包_静态网站/。
游戏启动后会优先加载对应的 .glb（自动归一化身高、脚底对齐 y=0）；未放入的文件继续使用内置程序化潮玩 3D 模型。
