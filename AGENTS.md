# Muse 取址协议

- 原协议主入口可以是 HTTP 或 HTTPS。发布者用 `WUSING_MUSE_REFERENCE_JS` 明确选择可信的本地参考文件。构建只读取 `CONFIG.HOSTS` 的首个字面地址，不要求它出现在旧备用名单中，也不从参考文件导入凭据。签包前由发布者确认该入口可用于本插件的媒体配置。
- 登录和取址使用同一地址，不跟随重定向；不把 HTTP 改写为 HTTPS，也不在 HTTPS 失败时降级。HTTP 明文不保护会话和响应完整性，不能把这个例外用于手动授权、发布者接口或媒体下载。
- 每次按原协议点歌最多重试一次被宿主标记为临时断线或超时的请求；HTTP 或业务拒绝不重试，不更换服务。已知公告用转换后长度和前缀摘要匹配，不能仅凭文件长度拒绝歌曲。
- 改动此链路时运行 `npm.cmd test`。设置 `WUSING_MUSE_REFERENCE_JS` 后，分别用 `npm.cmd run check:reference` 检查主入口格式、用 `npm.cmd run test:reference` 离线对照协议。两者都不能代替同签名正式插件的无配置实播验收。
