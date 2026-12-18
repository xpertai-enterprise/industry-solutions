import { readFileSync } from 'node:fs'
import { join } from 'node:path'
it('keeps the production remote view bounded to its host viewport', () => {
  const source = readFileSync(join(__dirname, 'app.css'), 'utf8')
  expect(source).toContain('html, body, #root { height: 100%;')
  expect(source).toContain('overflow: hidden;')
})
