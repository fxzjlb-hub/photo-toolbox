# 光影工具箱 · PhotoToolbox

面向外拍与暗房场景的**纯静态摄影工具箱**。全站统一字体与暗房/强光双主题风格，无需构建工具与后端服务，双击 `index.html` 即可本地运行，也可一键部署至 Cloudflare Pages / GitHub Pages / Vercel。

## 目录结构

```text
photo-toolbox/
├── index.html                      # 应用外壳与静态脚本入口
├── styles.css                      # 统一字体与暗房/强光双主题设计系统
├── core/
│   ├── exposure-math.js            # 共享曝光与传感器画幅数学库
│   └── app.js                      # 工具注册表、Hash 路由、移动端抽屉、提示音
├── tools/
│   ├── home.js                     # 工具主页（分类筛选 + 12 工具卡片）
│   ├── nd-calculator.js            # 1. ND 滤镜快门速度计算器（含每秒提示音 B 门计时）
│   ├── dof-calculator.js           # 2. 景深与超焦距计算器（DOF）
│   ├── timelapse-calculator.js     # 3. 延时摄影参数计算器（Time-lapse）
│   ├── astro-calculator.js         # 4. 星空曝光 500 法则 / NPF 计算器
│   ├── equiv-focal.js              # 5. 等效焦距 / 视角 / 等效光圈换算
│   ├── reciprocity-calculator.js   # 6. 胶片倒易律失效计算器（11 款胶卷 + B 门计时）
│   ├── ev-calculator.js            # 7. EV 曝光值与阳光十六法则换算器
│   ├── flash-calculator.js         # 8. 闪光灯指数 GN 与布光计算器
│   ├── storage-calculator.js       # 9. 视频码率 / 照片连拍与存储卡容量估算
│   ├── exif-viewer.js              # 10. 本地 EXIF 查看器（JPG + ARW/CR2/CR3/NEF/RAF/DNG/ORF/RW2）
│   ├── color-screen.js             # 11. 色温 Mired 滤镜换算 & 全屏灰卡/补光板
│   └── skylight-link.js            # 12. 火烧云预测 · 星图查询（skylight.jlb9182.cc）
└── README.md
```
