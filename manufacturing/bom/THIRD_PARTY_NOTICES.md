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

The BOM plugin uses `exceljs` version `4.4.0` on the server to populate the bundled enterprise
quotation template while preserving workbook styles, images, formulas, and print settings.
ExcelJS is distributed under the MIT License; source and license details are available at
<https://github.com/exceljs/exceljs>.

## Hugeicons

The remote components use icons from `@hugeicons/core-free-icons`, rendered with `@hugeicons/react` through the shared UI. Both packages use the following license.

MIT License

Copyright (c) 2025 Hugeicons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
