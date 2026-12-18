const { readFileSync } = require('node:fs')

const { exclude: _exclude, ...swcJestConfig } = JSON.parse(readFileSync(`${__dirname}/.swcrc`, 'utf8'))
swcJestConfig.swcrc = false
swcJestConfig.module = { type: 'commonjs' }

module.exports = {
  displayName: 'bom',
  rootDir: __dirname,
  transform: {
    '^.+\\.[tj]sx?$': ['@swc/jest', swcJestConfig]
  },
  transformIgnorePatterns: ['/node_modules/(?!((\\.pnpm/)?lodash-es(?:@|/)))'],
  moduleNameMapper: {
    '^@xpert-ai/shadcn-ui$': '<rootDir>/../../packages/shadcn-ui/src/index.ts',
    '^@/(.*)$': '<rootDir>/../../packages/shadcn-ui/src/$1'
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  testEnvironment: 'node',
  testPathIgnorePatterns: ['/node_modules/', '/dist/'],
  coverageDirectory: '../../coverage/manufacturing/bom'
}
