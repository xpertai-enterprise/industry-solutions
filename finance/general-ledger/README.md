# Xpert Finance · 专业总账

Xpert Finance 将获授权的演练账和四位独立发布的 Assistant 接入 Xpert Chat Group。沈知衡负责财务部群聊的总账视图。林溪、顾言、程澄各自通过独立的查账和测算工具提供依据。

[月结整改与复验](docs/close-follow-up.mdx) 说明如何查看顾言的跟进、由真人认领、退回补正、记账并进入新一轮复验。

[经营简报中断后如何交付](docs/brief-recovery.mdx) 说明如何检查原交付、由有权真人补交，并回到原轮核验。

**只使用虚构资料。** 个人账簿由一名用户模拟不同岗位。在平台中可另建协作账，按岗位分工，单独授予原件、工资条和导出权限。暂不提供法定电子签章、支付、税务申报、法定档案或银行直连。

| 使用方式 | 账簿与进度 | 财务助手 |
|---|---|---|
| Xpert 工作台 | 按当前租户、组织、用户保存在平台数据库。首次进入需创建账簿，重新进入可继续 | 直接在当前 Assistant 的聊天中提问。已配置的 Finance Assistant 可只读查询本人有明细权限的演练账并测算 |
| 离线预览 | 构建后打开 `dist/preview.html`。样例和修改只在当前页面内存，刷新或重置后还原 | 仅提供本地规则演练，不包含聊天 |
| SQLite 独立验算 | 构建后执行 `corepack pnpm run verify:ledger`。两个 Node 进程写入和复核临时文件，结束后清理 | 无界面或助手，不读写平台账 |

本应用按 [GNU Affero General Public License v3](LICENSE) 开源。仓库中的演练账和示例数据不用于生产核算。

## 练习资金登记和制证

在宁松样例 11 月，从 **现金/银行日记账 → 导入 → 填入示例** 登记 100 元。关联已有凭证或生成新草稿，再到 **凭证录入** 核对并从 **审核记账** 完成过账。详见[操作手册](docs/cashbook.mdx)和[功能对照与领域模型](design/10-parity-and-cashbook.md)。

## 从一笔应收开始

打开财务部群聊中的 **Xpert Finance · 专业总账**，首次使用可点 **创建宁松示例账簿**。进入 **财务概览 → 经营协作**，选择领航信息并点 **引用到对话**。在平台聊天框的引用下方选择林溪，输入问题后发送。引用本身不会触发查账。

> 这位客户本期新增、收回和未收各是多少？给我可复查的凭证、日期和判断逾期还缺的资料。

原始样例应收余额为 5,500 元。再引用总账概览，选择程澄，询问回款一半的情景。其他条件不变，账面资金将从 55,900 元变为 58,650 元，应收剩 2,750 元，回款不增加利润。可到 **辅助账** 和 **凭证录入** 复查。

## 独立团队验收

当前财务群的主助手为沈知衡。群工作台、模板目录与安装后的主节点共用[透明头像](src/lib/portraits.ts)。四个独立角色各自查账，群内协作没有内嵌委派图。参阅[团队验收](design/09-independent-team.md)及[只读核验脚本](scripts/verify-team.mjs)。

## 文档

- [银行对账](docs/banking.mdx) · [凭证原件与制证](docs/originals.mdx) · [往来、调汇和交接](docs/operations.mdx)
- [五类业务子账与管理报表](docs/subledgers.mdx) · [协作账簿与岗位授权](docs/collaboration.mdx)
- [人员与工资条](docs/payroll.mdx) · [核算与项目](docs/controls.mdx) · [旧账迁移](docs/migration.mdx)
- [后续功能路线图](docs/roadmap.mdx) · 0.7.0 的交付范围、各阶段验收条件和 Assistant 分工。P3 仅作预留。
- [开始使用和数据范围](docs/index.mdx) · [两个月的账务练习与参考结果](docs/practice.mdx)
- [Assistant 分工、工具和证据边界](docs/assistant.mdx) · [集成、构建、验证与故障处理](docs/integration.mdx)
- 仓库内另有[产品与核算设计](design/README.md)、[领域模型和 ER 图](design/05-domain.md)与[独立验算样本](design/03-case.md)。

## 本地开发

使用 Node.js 22.13+ 和 Corepack 管理的 pnpm 10.24.0。从 `industry-solutions` 仓库根目录执行。以下步骤只需要公共依赖，无需平台账号、数据库或模型。

```sh
corepack pnpm install --frozen-lockfile
cd finance/general-ledger
corepack pnpm test:ledger
node design/verify-case.mjs
```

### 完整插件和离线页面

完整构建使用 Xpert 的 ResourceCard Action Gateway。截至本次验证，npm 发布的 `@xpert-ai/plugin-sdk` 与 `@xpert-ai/contracts` 3.43.0、3.43.1 尚不能提供所需接口。请按 [Xpert](https://github.com/xpert-ai/xpert) 对应版本的构建说明准备含该功能的源码构建，确保两个包均已生成 `dist`。版本号本身不足以证明支持该协议。若缺少该源码版本，可先运行上面的独立核算测试。

从当前插件目录执行。把 `XPERT_ROOT` 设为你自己的 Xpert 源码根目录。此步骤仅替换插件安装目录中的两个依赖链接，保持源仓库、锁文件和其他插件不变。重新安装依赖后请复查这两个链接。

```sh
(
  set -eu
  : "${XPERT_ROOT:?Set XPERT_ROOT to your built Xpert checkout}"
  for package in contracts plugin-sdk; do
    src="$(cd "$XPERT_ROOT/packages/$package/dist" && pwd)"
    link="node_modules/@xpert-ai/$package"
    test -f "$src/package.json" && test -L "$link" || exit 1
    ln -sfn "$src" "$link"
  done
)
corepack pnpm typecheck
corepack pnpm build
corepack pnpm test
corepack pnpm run verify:dist
corepack pnpm run verify:ledger
corepack pnpm exec playwright install chromium
corepack pnpm run verify:ui
```

构建成功后直接打开 `dist/preview.html` 可以演练两个月的业务。打包请在此目录使用 `corepack pnpm pack --pack-destination ../../artifacts`。宿主运行插件时也必须提供匹配的共享契约。产品设计和 ER 图随源码维护，安装包包含四个模板、工作台和用户文档。

[工作台事件订阅与群内复核](./docs/integration.mdx)说明了如何设置目标、授权候选成员和查看决策依据。

插件按 tenant 级安装。四位助手按各自任职进入总账。更新已有组织应用时，请使用[四岗模板同步脚本](docs/integration.mdx)，预检后再发布。套件初始化和群聊验收详见[群聊协作](design/08-chat-group.md)。群消息对全体成员可见，限虚构资料，禁止邀请无关人员。
