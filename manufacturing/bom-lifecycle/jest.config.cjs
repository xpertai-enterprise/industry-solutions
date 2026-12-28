const fs = require('fs')

const { exclude: _exclude, ...swcJestConfig } = JSON.parse(
  fs.readFileSync(`${__dirname}/.swcrc`, 'utf-8')
)

if (swcJestConfig.swcrc === undefined) swcJestConfig.swcrc = false

module.exports = {
  displayName: 'bom-lifecycle',
  rootDir: __dirname,
  testMatch: ['<rootDir>/src/**/*.spec.ts', '<rootDir>/src/**/*.test.ts'],
  transform: {
    '^.+\\.[tj]s$': ['@swc/jest', swcJestConfig]
  },
  // The host SDK depends on ESM packages; transform their real paths in both
  // flat node_modules and pnpm's virtual store when running CommonJS tests.
  transformIgnorePatterns: ['/node_modules/(?!((\\.pnpm/)?(?:lodash-es(?:@|/)|@xpert-ai(?:/|\\+)chatkit-types(?:@|/))))'],
  moduleNameMapper: {
    '^axios$': '<rootDir>/src/testing/axios-jest-stub.cjs'
  },
  moduleFileExtensions: ['ts', 'js'],
  testEnvironment: 'node',
  coverageDirectory: '../../coverage/manufacturing/bom-lifecycle'
}
