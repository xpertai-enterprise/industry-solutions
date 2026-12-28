# P0-011 App 元数据、许可证和发布检查

每个可发布 ERP App 都要有稳定的包元数据和可审阅的许可证材料。当前检查覆盖
Finance General Ledger 与 Purchase & Procurement 中的 Procurement Quote Comparison。

## 必要字段

- `name`、release semver `version`、`description` 和仓库目录
- `license: AGPL-3.0`
- `xpert.plugin.level`
- `xpert.plugin.artifactNamespace`
- `dist/index.js` 构建产物
- `README.md`、`LICENSE` 和 `THIRD_PARTY_NOTICES.md`
- `files` 明确包含 `dist` 和 `THIRD_PARTY_NOTICES.md`

## 检查命令

```sh
corepack pnpm verify:erp-app-metadata
```

成功时会输出 `ERP_APP_METADATA_CHECK:passed (2 apps)`，退出码为 `0`。
失败输出会指出具体 App 和缺失字段。该检查只验证发布边界，不执行数据库迁移，
也不替代插件的类型检查、契约测试或 Xpert 本地运行时验收。
