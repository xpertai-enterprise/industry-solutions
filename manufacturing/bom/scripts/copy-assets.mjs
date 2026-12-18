import { cp, mkdir, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourceRoot = join(packageRoot, 'src')
const distRoot = join(packageRoot, 'dist')

await mkdir(distRoot, { recursive: true })
await writeFile(
  join(distRoot, 'index.d.ts'),
  "import type { XpertPlugin } from '@xpert-ai/plugin-sdk'\ndeclare const plugin: XpertPlugin\nexport default plugin\n"
)

for (const entry of await readdir(sourceRoot, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.yaml')) {
    await cp(join(sourceRoot, entry.name), join(distRoot, entry.name))
  }
}

await cp(join(sourceRoot, 'lib', 'remote-components'), join(distRoot, 'lib', 'remote-components'), {
  recursive: true
})
await cp(join(packageRoot, 'docs'), join(distRoot, 'docs'), { recursive: true })
await cp(join(packageRoot, 'THIRD_PARTY_NOTICES.md'), join(distRoot, 'THIRD_PARTY_NOTICES.md'))
