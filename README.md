# 吾唱 · Muse 歌源插件

适用于 **吾唱（WuSing）** 电视端 KTV 的独立歌源插件，为吾唱提供 Muse 曲库同步、歌曲与歌手检索、热歌榜、在线点播与离线保存能力。

- **适用宿主**：吾唱 WuSing（需支持 SDK 8 详情菜单及 `initialCatalogAction`、`managementOnly` 声明）
- **版本说明**：本插件由独立仓库维护，首次正式发布版本为 `v1.0.0`

---

## 功能特性

- **曲库同步与本地导入**：支持一键在线检查并同步曲库，也支持通过文件选择器导入本地 `muse.db` / GZIP 曲库或公网 HTTPS 曲库文件，导入过程在后台完成，切出页面不中断。
- **搜歌与热歌榜**：支持按歌名、歌手名及拼音首字母快速搜索，并根据曲库热度自动生成「Muse 热歌榜」（取热度前 100 首），可与其它歌源的热歌榜无缝合并展示。
- **边下边播与离线保存**：点播时自动获取播放地址，支持边下边播，并允许将喜欢的歌曲离线保存到本机、U 盘或 OpenList 网盘。
- **智能同名合并**：保留曲库原歌名与语言信息，配合吾唱的「合并同名歌曲」开关，可自动忽略括号内的版本标识与其他歌源合并选源。
- **安全与独立性**：停用或卸载插件不会删除已保存到本地或 U 盘的歌曲文件，也不会影响收藏与播放历史。

---

## 电视端界面与菜单说明

插件安装后**默认处于关闭状态**。进入 **「设置 → 歌源与存储 → 歌源 → MUSE」**，可见以下菜单项：

| 菜单项 | 说明 |
| --- | --- |
| **启用** | 开启或停用插件；首次空库时按「启用」会在同一行显示后台同步进度，成功导入非空曲库后才启用；失败可重试，已有曲库可直接开启。 |
| **用于搜索** | 控制搜索面板与综合搜索是否检索 Muse 曲库（可按歌名与歌手名找歌，不向「歌手」页添加独立歌手墙）。 |
| **显示的榜单** | 可单独勾选或隐藏「Muse 热歌榜」。 |
| **更新曲库** | 右侧显示当前已导入首数；按 `OK` 即刻在后台检查版本并同步，版本未变化时不重复下载，失败时保留原有曲库。 |

### 「高级配置」页面功能
启用后，可从 **「设置 → 歌源与存储 → 歌源 → 管理已安装插件 → MUSE → 高级配置」** 查看曲库首数、同步授权与媒体授权状态，并执行以下维护操作：
- **导入 Muse 服务授权 JSON**：通过文件选择器导入自定义的曲库同步或媒体服务配置，手动配置优先于默认配置。
- **移除服务授权**：清除手动导入的授权配置并恢复默认设置（仅当已配置自定义授权时显示；不会删除已有曲库和已保存歌曲）。
- **从文件导入 SQLite / GZIP 曲库**：选择电视或外置存储中的单文件 `muse.db` / `.gz` 曲库文件直接导入。
- **从 HTTPS 导入曲库**：输入单文件曲库的 HTTPS 直链进行下载与导入（链接仅本次使用，不会保存）。
- **导入备用媒体地址 JSON**：导入曲目与播放地址的映射表，用于指定或补充特定歌曲的播放地址。

---

## 安装与使用建议

1. **启用方式**：若使用的吾唱安装包已预装本插件，直接进入「设置 → 歌源与存储 → 歌源 → MUSE」开启「启用」即可自动同步并开始使用。
2. **直链安装与更新**：在「安装歌源插件」中输入受信任的包直链完成安装（自签或开发测试包需开启「插件开发者模式」）；后续可在「管理已安装插件」中点击「更新插件」检查同签名新版本。
3. **下载插件包**：正式包附在 GitHub Release。测试样包不含正式服务配置，不能在空库时完成真实的首次同步。

---

## 开发者构建

### 环境与常用命令
需要 **Node.js ≥ 18**，在项目根目录运行：

```powershell
# 安装依赖并运行单元测试
npm.cmd ci --ignore-scripts
npm.cmd test

# 生成 QA 测试签名私钥（仅保存在仓库外）
npx.cmd --no-install ktv-song-source keygen path\to\qa-key.pem

# 构建不含正式入口和常量的测试包（输出路径不可已存在）
npm.cmd run build -- path\to\qa-key.pem dist\org.wusing.muse.ktvsp

# 同一测试构建的 CI 命令
npm.cmd run build:fixture -- path\to\qa-key.pem dist\muse-fixture.ktvsp

# 校验插件包签名
npm.cmd run verify -- dist\org.wusing.muse.ktvsp <公钥SHA256指纹>
```

### 正式签名与本地更新服务
- **正式包内置值**：主入口固定为 `release.json` 中的 `http://zk.ktv1.top:6677`。登录版本（`media.ver`、`media.vn`）、设备标识、服务请求签名参数和媒体常量固定在 `src/legacy-constants.cjs`，打包时写入包内的 `index.js`。自动构建直接使用本仓库源码，不需要常量 JSON 或环境变量；测试包不读取该模块。
- **本地正式签名**：使用 MUSE 自己的发布私钥，放在本仓库根目录中已被 Git 忽略的 `plugin-signing-key.pem`，无需把私钥上传至 GitHub：
  ```powershell
  npm.cmd run build:release -- .\plugin-signing-key.pem dist\release-v1.0.0 v1.0.0
  ```
- **本地更新测试服务**：运行 `node src/serve-qa.cjs` 可在本地启动 HTTP 测试服务供电视端测试「更新插件」。

### GitHub Actions 自动发布

`.github/workflows/plugin.yml` 在推送和 PR 时运行测试并打包 fixture。在 GitHub 的 `plugin-release` Environment 中将部署限制为可信的 `v*` 标签。

- **测试预发布**：推送 `v1.0.0-test.1` 即可发布 `muse-fixture.ktvsp`，无需配置私钥或 Secrets。工作流使用临时测试签名，不读取真实媒体入口和常量，包不支持真实点播。它是独立的 GitHub Pre-release，不占用 `v1.0.0`，也不会被设为 Latest。

- **GitHub 自动签名发布**：只需给 MUSE 仓库配置 `PLUGIN_SIGNING_KEY`（MUSE 自己的 `plugin-signing-key.pem` 原文，指纹须匹配 `release.json`）。Repository secret 或 `plugin-release` 的 Environment secret 都可以。推送 `v1.0.0` 后，工作流会从本仓库源码打包、签名，创建草稿，核验签名和版本后发布。不需要常量 Secret。
- **本地签名后自动发布**：不上传私钥，改为设置变量 `PLUGIN_DISTRIBUTION_APPROVED=true`，并将本机签好的 `muse.ktvsp` 上传至同名 Release 草稿。若标签已推送，上传后重跑该标签的工作流。工作流不会覆盖已有草稿的附件。

发布者 PEM 私钥不要提交到仓库。MUSE 的原地更新要求新旧包使用同一发布者签名。首个正式版本为 `v1.0.0`，以后使用递增的 `vMAJOR.MINOR.PATCH` 标签。

### 目录结构

```text
wusing-muse/
├── .github/workflows/plugin.yml    # 自动测试、fixture 打包与私有发布校验流程
├── src/
│   ├── manifest.json               # 插件清单、能力声明与歌源详情菜单定义
│   ├── index.js                    # 搜索、榜单、曲库导入、设置与取址逻辑
│   ├── legacy-constants.cjs        # 正式包内置的服务常量
│   ├── vocal-layouts.json          # 已确认曲目的原伴唱音轨/声道规则
│   ├── build.cjs                   # 测试包、fixture 包与正式签名打包脚本
│   ├── import-legacy-constants.cjs # 常量迁移辅助脚本
│   ├── serve-qa.cjs                # 本地插件更新调试 HTTP 服务
│   └── muse.test.cjs               # 插件单元测试
├── release.json                    # 插件 ID、发布者指纹、主入口与发布附件名
└── package.json                    # 依赖与构建脚本定义
```
