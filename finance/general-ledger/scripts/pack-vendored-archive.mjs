#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const packageDir = resolve(scriptDir, '..')
const repoRoot = resolve(packageDir, '../..')
const outputDir = resolve(process.argv[2] ?? join(repoRoot, 'artifacts'))
const coreDir = join(repoRoot, 'packages/erp-core')
const runtimeDir = join(repoRoot, 'packages/erp-xpert-runtime')

function readJson(filePath) {
	return JSON.parse(readFileSync(filePath, 'utf8'))
}

function writeJson(filePath, value) {
	writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`)
}

function ensureDirectory(dir) {
	mkdirSync(dir, { recursive: true })
}

function addFileEntry(packageJson, entry) {
	const files = Array.isArray(packageJson.files) ? [...packageJson.files] : []
	if (!files.includes(entry)) files.push(entry)
	packageJson.files = files
}

function npmPack(sourceDir, destinationDir) {
	ensureDirectory(destinationDir)
	const result = JSON.parse(
		execFileSync(
			'npm',
			['pack', '--ignore-scripts', '--json', '--pack-destination', destinationDir],
			{ cwd: sourceDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
		)
	)
	const filename = result?.[0]?.filename
	if (typeof filename !== 'string' || !filename) {
		throw new Error(`npm pack did not return a filename for ${sourceDir}`)
	}
	const archive = resolve(destinationDir, filename)
	if (!existsSync(archive)) throw new Error(`npm pack did not create ${archive}`)
	return archive
}

function extractArchive(archive, destinationDir) {
	ensureDirectory(destinationDir)
	execFileSync('tar', ['-xzf', archive, '-C', destinationDir], { stdio: ['ignore', 'ignore', 'inherit'] })
	const packagePath = join(destinationDir, 'package')
	if (!existsSync(join(packagePath, 'package.json'))) {
		throw new Error(`Archive ${archive} did not contain package/package.json`)
	}
	return packagePath
}

function assertBuilt(packagePath, label) {
	if (!existsSync(join(packagePath, 'dist', 'index.js'))) {
		throw new Error(`${label} is not built: expected dist/index.js. Build the workspace packages first.`)
	}
}

function sha256(filePath) {
	return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

const tempRoot = mkdtempSync(join(tmpdir(), 'xpert-finance-vendored-'))

try {
	assertBuilt(coreDir, '@xpert-ai/erp-core')
	assertBuilt(runtimeDir, '@xpert-ai/erp-xpert-runtime')
	ensureDirectory(outputDir)

	const packageStaging = join(tempRoot, 'package-staging')
	const coreArchive = npmPack(coreDir, join(tempRoot, 'core-pack'))
	const runtimeSourceArchive = npmPack(runtimeDir, join(tempRoot, 'runtime-pack'))

	const runtimePackageDir = extractArchive(runtimeSourceArchive, join(tempRoot, 'runtime-staging'))
	const runtimePackageJsonPath = join(runtimePackageDir, 'package.json')
	const runtimePackageJson = readJson(runtimePackageJsonPath)
	const runtimeVendorDir = join(runtimePackageDir, 'vendor')
	ensureDirectory(runtimeVendorDir)
	cpSync(coreArchive, join(runtimeVendorDir, 'erp-core.tgz'))
	runtimePackageJson.dependencies = {
		...(runtimePackageJson.dependencies ?? {}),
		'@xpert-ai/erp-core': 'file:vendor/erp-core.tgz'
	}
	addFileEntry(runtimePackageJson, 'vendor')
	writeJson(runtimePackageJsonPath, runtimePackageJson)
	const runtimeArchive = npmPack(runtimePackageDir, join(tempRoot, 'runtime-vendored-pack'))

	const financeSourceArchive = npmPack(packageDir, join(tempRoot, 'finance-pack'))
	const financePackageDir = extractArchive(financeSourceArchive, packageStaging)
	const financePackageJsonPath = join(financePackageDir, 'package.json')
	const financePackageJson = readJson(financePackageJsonPath)
	const financeVendorDir = join(financePackageDir, 'vendor')
	ensureDirectory(financeVendorDir)
	cpSync(coreArchive, join(financeVendorDir, 'erp-core.tgz'))
	cpSync(runtimeArchive, join(financeVendorDir, 'erp-xpert-runtime.tgz'))
	financePackageJson.dependencies = {
		...(financePackageJson.dependencies ?? {}),
		'@xpert-ai/erp-core': 'file:vendor/erp-core.tgz',
		'@xpert-ai/erp-xpert-runtime': 'file:vendor/erp-xpert-runtime.tgz'
	}
	addFileEntry(financePackageJson, 'vendor')
	writeJson(financePackageJsonPath, financePackageJson)

	const outputArchive = join(outputDir, `${financePackageJson.name.replace(/^@/, '').replace('/', '-')}-${financePackageJson.version}.tgz`)
	if (existsSync(outputArchive)) rmSync(outputArchive, { force: true })
	const packedArchive = npmPack(financePackageDir, outputDir)
	if (packedArchive !== outputArchive) {
		rmSync(outputArchive, { force: true })
		cpSync(packedArchive, outputArchive)
	}

	const manifest = readJsonFromArchive(outputArchive)
	const listing = execFileSync('tar', ['-tzf', outputArchive], { encoding: 'utf8' })
	for (const entry of ['package/vendor/erp-core.tgz', 'package/vendor/erp-xpert-runtime.tgz']) {
		if (!listing.split('\n').includes(entry)) throw new Error(`Missing vendored dependency ${entry}`)
	}
	for (const name of ['@xpert-ai/erp-core', '@xpert-ai/erp-xpert-runtime']) {
		if (!manifest.dependencies?.[name]?.startsWith('file:vendor/')) {
			throw new Error(`Expected ${name} to use a vendored file dependency`)
		}
	}

	console.log(
		JSON.stringify({
			archive: outputArchive,
			name: manifest.name,
			version: manifest.version,
			sha256: sha256(outputArchive),
			size: readFileSync(outputArchive).byteLength,
			vendored: ['@xpert-ai/erp-core', '@xpert-ai/erp-xpert-runtime']
		})
	)
} finally {
	rmSync(tempRoot, { recursive: true, force: true })
}

function readJsonFromArchive(archive) {
	return JSON.parse(
		execFileSync('tar', ['-xzOf', archive, 'package/package.json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
	)
}
