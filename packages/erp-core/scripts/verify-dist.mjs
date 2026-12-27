import { access } from 'node:fs/promises'

const requiredFiles = ['../dist/index.js', '../dist/index.d.ts']
for (const file of requiredFiles) {
  await access(new URL(file, import.meta.url))
}
console.log('VERIFY_EXIT:0')
