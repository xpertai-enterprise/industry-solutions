# P0-010 采购到财务预览验收样例

这是一个可重复的虚构验收场景。它把 Procurement 的供应商选择决定交给
Finance 生成只读 PostingPreview，验证引用、revision、scope、证据、事件和
correlation chain。它不会创建采购订单、写入总账或发起付款。

## 运行验收

在仓库根目录执行：

```sh
corepack pnpm --filter @xpert-ai/erp-core test -- \
  test/p0-010-acceptance.spec.ts
```

预期结果为 1 个测试文件、2 个测试通过，命令退出码为 `0`。

## 业务步骤

1. Procurement 产生 `quote-decision-fixture` revision `3`。
2. `procurement.buyer` 记录 `decision-fixture`，并绑定批准证据。
3. `procurement.buyer` 创建到 `finance.accountant` 的 SOP handoff。
4. Finance 通过引用读取 `ledger-fixture` revision `4`。
5. Finance 生成 CNY 1,250.00 的借贷相等 PostingPreview。
6. `finance.reviewer` 后续进行人工复核，P0 不执行过账。

## 可核对的证据

| 检查项 | 预期 |
| --- | --- |
| 所有对象 scope | `tenant-fixture / org-fixture / workspace-fixture / project-fixture` |
| 决定和来源 revision | `3` |
| Finance ledger revision | `4` |
| event correlationId | 与 handoff 一致 |
| PostingPreview | `ready` |
| 借贷合计 | 借方与贷方均为 `CNY 1,250.00` |
| 真实业务写入 | 不发生 |

Fixture 来源于 [`procurement-to-ledger.ts`](../../../../packages/erp-core/test/fixtures/procurement-to-ledger.ts)，
测试只使用虚构数据，不读取浏览器状态、真实凭证或平台数据库。
