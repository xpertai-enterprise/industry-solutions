# 采购到总账只读协作 Fixture

这是 P0-007 和 P0-008 的虚构跨插件验收数据。它演示采购岗位完成供应商选择后，把批准决定和证据交给 Finance 的总账会计岗位生成过账预览。

## SOP 角色和步骤

| 模块 | 岗位 | SOP 步骤 | 结果 |
| --- | --- | --- | --- |
| Procurement Quote Comparison | `procurement.buyer` | `supplier-selection` | 形成报价决定、人工批准和证据 |
| Finance General Ledger | `finance.accountant` | `prepare-posting-preview` | 读取来源引用并生成借贷预览 |
| Finance reviewer | `finance.reviewer` | 后续人工复核 | P0 只保留 handoff，暂不执行过账 |

## 业务链

```text
quote-decision-fixture revision 3
  → approval decision decision-fixture
  → SOP handoff procurement.buyer → finance.accountant
  → ledger-fixture revision 4
  → CNY 1,250.00 借贷预览
```

所有对象使用同一 tenant、organization、workspace、project scope。事件、审批、证据和 PostingPreview 共享 correlation chain。原始报价文件仍由 Procurement 保管，Core 只保存来源引用、revision、摘要和 hash。

Fixture 只验证契约、权限边界和只读预览，不创建采购订单、不写入总账、不付款，也不替代平台 Project Pipeline 的调度、重试和人工等待能力。
