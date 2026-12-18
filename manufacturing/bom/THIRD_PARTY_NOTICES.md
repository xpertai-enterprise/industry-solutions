# Third-Party Notices

The BOM plugin bundles the following Univer Open Source Software packages at version `0.25.1` into its Drawing Material Remote View:

- `@univerjs/core`
- `@univerjs/themes`
- `@univerjs/preset-sheets-core`
- `@univerjs/preset-sheets-data-validation`
- `@univerjs/preset-sheets-filter`
- `@univerjs/preset-sheets-find-replace`

Copyright 2023-present DreamNum Co., Ltd.

These packages and their open-source transitive dependencies are distributed under the Apache License 2.0. The license text is available at <https://www.apache.org/licenses/LICENSE-2.0> and the source repositories are linked from each package's published metadata.

No `@univerjs-pro/*` package is included in this plugin.

The upstream `@univerjs/presets` aggregate package is intentionally not installed because its
`0.25.1` dependency manifest includes Advanced and Collaboration presets. The plugin uses an
equivalent local Preset Mode bootstrap with only the OSS presets listed above.

The Drawing Material Remote View also bundles `lucide-react` for its interface icons.
Lucide is distributed under the ISC License; source and license details are available at
<https://github.com/lucide-icons/lucide>.

The BOM plugin uses `exceljs` version `4.4.0` on the server to populate the bundled enterprise
quotation template while preserving workbook styles, images, formulas, and print settings.
ExcelJS is distributed under the MIT License; source and license details are available at
<https://github.com/exceljs/exceljs>.
