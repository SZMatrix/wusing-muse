# 吾唱 · Muse 歌源插件

适用于 **吾唱（WuSing）** 电视端 KTV 的独立歌源插件，为吾唱提供 Muse 曲库同步、歌曲与歌手检索、热歌榜、在线点播与离线保存能力。

- **适用宿主**：吾唱 WuSing（需支持插件 SDK 8 的版本）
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

插件安装后**默认处于关闭状态**。进入 **「设置 → 歌源与存储 → 歌源 → Muse 插件」**，可见以下菜单项：

| 菜单项 | 说明 |
| --- | --- |
| **启用** | 开启或停用插件；首次空库时按「启用」会自动在后台同步曲库，同步完成后自动启用；已有曲库时可直接开启。 |
| **更多设置** | 打开 Muse 高级配置页，顶部实时展示当前曲库首数、同步授权与媒体授权状态（详见下方说明）。 |
| **用于搜索** | 控制搜索面板与综合搜索是否检索 Muse 曲库（可按歌名与歌手名找歌，不向「歌手」页添加独立歌手墙）。 |
| **显示的榜单** | 可单独勾选或隐藏「Muse 热歌榜」。 |
| **更新歌源** | 右侧直接显示当前已导入首数（如 `0 首`）；按 `OK` 即刻在后台检查版本并同步，版本未变化时不重复下载，失败时保留原有曲库。 |

### 「更多设置」页面功能
进入 **「更多设置」** 后，可执行以下维护操作（页面底部同时提供**更新插件**与**删除插件**入口）：
- **导入 Muse 服务授权 JSON**：通过文件选择器导入自定义的曲库同步或媒体服务配置，手动配置优先于默认配置。
- **移除服务授权**：清除手动导入的授权配置并恢复默认设置（仅当已配置自定义授权时显示；不会删除已有曲库和已保存歌曲）。
- **从文件导入 SQLite / GZIP 曲库**：选择电视或外置存储中的单文件 `muse.db` / `.gz` 曲库文件直接导入。
- **从 HTTPS 导入曲库**：输入单文件曲库的 HTTPS 直链进行下载与导入（链接仅本次使用，不会保存）。
- **导入备用媒体地址 JSON**：导入曲目与播放地址的映射表，用于指定或补充特定歌曲的播放地址。

---

## 安装与使用建议

1. **启用方式**：若使用的吾唱安装包已预装本插件，直接进入「设置 → 歌源与存储 → 歌源 → Muse 插件」开启「启用」即可自动同步并开始使用。
2. **直链安装与更新**：在「安装歌源插件」中输入受信任的包直链完成安装（试用自签或开发测试包需先开启「插件开发者模式」）；后续可在「更多设置」底部点击「更新插件」检查同签名新版本。
3. **分发范围提示**：包含授权服务配置的正式发布包仅在获准范围内分发，不作为匿名公开下载链接提供；如需测试插件交互流程，可使用无私有配置的测试样包。

---

## 开发者构建与参考

### 环境与常用命令
需要 **Node.js ≥ 18**，在项目根目录运行：

```powershell
# 安装依赖并运行单元测试
npm.cmd ci --ignore-scripts
npm.cmd test

# 生成 QA 测试签名私钥（仅保存在仓库外）
npx.cmd --no-install ktv-song-source keygen path\to\qa-key.pem

# 构建测试插件包（输出路径不可已存在）
npm.cmd run build -- path\to\qa-key.pem dist\org.wusing.muse.ktvsp

# 构建不含私有常量与服务配置的纯样包（用于公开 CI 验证）
npm.cmd run build:fixture -- path\to\qa-key.pem dist\muse-fixture.ktvsp

# 校验插件包签名
npm.cmd run verify -- dist\org.wusing.muse.ktvsp <公钥SHA256指纹>
```

### 正式签名、参考校验与本地更新服务
- **本地正式签名**：设置主媒体入口环境变量（`WUSING_MUSE_REFERENCE_JS` 或 `WUSING_MUSE_RESOLVER_URL`）后执行正式签名。此方式不需要把私钥上传至 GitHub：
  ```powershell
  npm.cmd run build:release -- path\to\publisher.pem dist\release-v1.0.0 v1.0.0
  ```
- **本地参考协议核对**：设置 `WUSING_MUSE_REFERENCE_JS` 后可运行 `npm.cmd run check:reference` 与 `npm.cmd run test:reference` 核对主入口格式与请求行为。
- **本地更新测试服务**：运行 `node src/serve-qa.cjs` 可在本地启动 HTTP 测试服务供电视端测试「更新插件」。
- **提取旧版常量**（新工作区缺少 `src/legacy-constants.json` 时使用）：通过 `npm.cmd run import-legacy-constants` 从旧源码提取约定常量。

### GitHub Actions 自动发布

`.github/workflows/plugin.yml` 在推送和 PR 时运行测试与无私有配置的 fixture 打包。正式版只允许发布到获准分发的**私有仓库**。在 GitHub 的 `plugin-release` Environment 中将部署限制为可信的 `v*` 标签，并设置变量 `PLUGIN_DISTRIBUTION_APPROVED=true`。

- **推标签自动签名发布**：确认允许托管签名后，设置 Environment 变量 `PLUGIN_SIGNING_MODE=github`，并配置 Environment Secrets：`PLUGIN_SIGNING_KEY`（与 `release.json` 指纹匹配的 PEM 私钥）、`WUSING_MUSE_LEGACY_CONSTANTS`（本地常量 JSON 内容）、`WUSING_MUSE_RESOLVER_URL`（已核准、无凭据的 HTTPS 主媒体入口）。推送 `v1.0.0` 后，工作流自动签名、创建 Release 草稿、复核签名与版本并发布。使用本地参考协议入口时，选择本地签名方式。
- **本地签名后自动发布**：不设置 `PLUGIN_SIGNING_MODE`，将签好的 `muse.ktvsp` 上传至同名标签的 Release 草稿。若标签已经推送，上传后重跑工作流，再由工作流校验和发布。已有草稿时，工作流不会覆盖其附件。

私钥、常量和服务配置不要提交到仓库；更换发布者指纹会阻止已安装的旧签名插件原地升级。首个正式版本为 `v1.0.0`，以后使用递增的 `vMAJOR.MINOR.PATCH` 标签。

### 目录结构

```text
wusing-muse/
├── .github/workflows/plugin.yml    # 自动测试、fixture 打包与私有发布校验流程
├── src/
│   ├── manifest.json               # 插件清单、能力声明与歌源详情菜单定义
│   ├── index.js                    # 搜索、榜单、曲库导入、设置与取址逻辑
│   ├── vocal-layouts.json          # 已确认曲目的原伴唱音轨/声道规则
│   ├── build.cjs                   # 测试包、fixture 包与正式签名打包脚本
│   ├── import-legacy-constants.cjs # 常量迁移辅助脚本
│   ├── serve-qa.cjs                # 本地插件更新调试 HTTP 服务
│   ├── muse.test.cjs               # 插件单元测试
│   └── maidong-compat.test.cjs     # 参考协议兼容对比测试
├── release.json                    # 插件 ID、发布者指纹与私有发布标识
└── package.json                    # 依赖与构建脚本定义
```
