# TidyGPT — 批量删除与归档对话

`TidyGPT` 是一个 Chrome 扩展程序，用于批量清理 **ChatGPT**、**Claude**、**Gemini** 三个平台上的对话记录。在 ChatGPT 上执行归档（可恢复），在 Claude 和 Gemini 上执行删除（不可恢复）——所有操作都通过每个网站自身真实的界面按钮完成，不依赖任何逆向工程的内部接口。

# 截图

<table>
  <tr>
    <td><img src="./assets/1.jpg" alt="图片1" style="max-width: 100%;"></td>
    <td><img src="./assets/2.jpg" alt="图片2" style="max-width: 100%;"></td>
    <td><img src="./assets/3.jpg" alt="图片3" style="max-width: 100%;"></td>
  </tr>
</table>

# 使用说明

1. 在 `chrome://extensions/` 中开启开发者模式，点击"加载已解压的扩展程序"，选择本项目文件夹。
2. 打开 [ChatGPT](https://chat.openai.com)、[Claude](https://claude.ai) 或 [Gemini](https://gemini.google.com)。
3. 在侧边栏中找到 TidyGPT 卡片，点击 **Select**。
4. 点击对话进行选择，按住 Shift 点击可选中一个范围内的多个对话。
5. 点击 **Archive**（ChatGPT）或 **Delete**（Claude / Gemini），在弹出的确认对话框中确认数量后，扩展会自动完成整批操作。

## 注意事项

- Claude 和 Gemini 上的删除操作**不可撤销**，扩展在执行前始终会显示一次包含确切数量的确认对话框。
- 在 Claude 上，扩展直接使用侧边栏中每个对话的三点菜单，因此在侧边栏即可完成批量操作（`claude.ai/recents` 的 Chats 页面同样可用）。

更多细节请参阅英文版 [README.md](README.md)。
