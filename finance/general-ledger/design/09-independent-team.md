# 四位独立财务助手的验收

## 先辨认环境

请使用自己的演练组织与空间。按[集成说明](../docs/integration.mdx)完成插件安装和模板发布，使用[套件清单](../finance-suite.json)创建一个受控群。确认主管沈知衡只有一个，林溪、顾言、程澄各有独立的已发布身份。每个角色的[头像](../src/lib/portraits.ts)应在工作台、模板和群聊中一致。

主管能从群内打开个人演练工作台。其他成员的核对视图只允许查看已授权的记录。模板被加载、插件已安装和成员已实际发布是三项不同的验证。

## 验收顺序

1. 从主管工作台新建虚构账簿，按[两期样例](03-case.md)核对余额。重新进入同一组织和账簿确认修改已保存。
2. 依次向[四位成员](07-owner-acceptance.md)提问。检查具体成员的执行与查账依据，记录当时账簿版本，确认只读操作没有生成新凭证。
3. 用[群聊引用](08-chat-group.md)启动一次成员间协作。检查请求和答复关联，再核对主管是否准确引用了同事结论。
4. 在具备订阅权限的测试群中选择演练账和「凭证过账」事件。设置目标、允许协作的成员、静默时段与每日上限，阅读授权说明后再启用。关闭工作台并通过受控演练操作产生新的过账事实。查看决策依据。只记录、询问用户或请求同事均可能符合目标，不能只数群消息条数。
5. 暂停本次测试订阅，核实状态。人工复核前先确认消息可见范围。不要把真实客户、银行或凭据数据带入示例。

## 本地核验

在插件目录运行，`XPERT_ROOT` 指向已构建的 Xpert 源码目录。`GROUP_RECEIPT` 为当前账号可读的私有群回执，`XPERT_API_URL` 为本机 API 的源地址。回执包含 `scope.tenantId`、`scope.organizationId`、`scope.workspaceId` 与 `groupId`，放在仓库外并限制为当前用户可读写。

```sh
node scripts/verify-team.mjs "$XPERT_ROOT" "$GROUP_RECEIPT" "$XPERT_API_URL"
node scripts/verify-card-actions.mjs "$XPERT_ROOT" "$GROUP_RECEIPT" "$XPERT_API_URL"
```

[团队核验](../scripts/verify-team.mjs)只读检查已发布角色、群成员、头像、运行图与视图范围。[卡片核验](../scripts/verify-card-actions.mjs)需要已有卡片，会获取刷新、引用和复核预览回执，不发送最终确认。请先查验授权范围和目标群。
