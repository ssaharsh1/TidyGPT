# TidyGPT — 批量删除与归档对话

`TidyGPT` 是一个 Chrome 扩展程序，用于批量清理 **ChatGPT**、**Claude**、**Gemini** 上的对话记录。免费，无需注册，没有数量限制，也没有广告。

# 使用说明

1. 在 `chrome://extensions/` 中开启开发者模式，点击"加载已解压的扩展程序"，选择本项目文件夹。
2. 打开 [ChatGPT](https://chatgpt.com)、[Claude](https://claude.ai) 或 [Gemini](https://gemini.google.com)。
3. 点击侧边栏中的 **Clean up**，扩展会加载您的全部对话。
4. 拖动时间轴、搜索标题或直接全选，选出要清理的对话。点击 **Keep** 可保护某个对话。
5. 点击 **Archive**（仅 ChatGPT）或 **Delete**，确认后自动完成。

## 注意事项

- 删除操作**不可撤销**。删除前可以勾选备份，将对话保存为本地 ZIP 文件。
- 扩展在您已登录的标签页中调用网站自身使用的内部接口。这些接口没有公开文档，可能随时变化。
- 所有请求只发送到您当前所在的网站，不会上传到任何其他服务器。

更多细节请参阅英文版 [README.md](README.md)。
