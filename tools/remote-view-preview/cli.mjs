import { startPreviewHost } from './preview-host.mjs'

const args = process.argv.slice(2)
const configIndex = args.indexOf('--config')
if (configIndex < 0 || !args[configIndex + 1]) {
  throw new Error('Usage: remote-view:preview --config <preview.config.mjs> [--port 4417]')
}
const portIndex = args.indexOf('--port')
const port = portIndex >= 0 ? Number(args[portIndex + 1]) : 4417
const preview = await startPreviewHost({ configPath: args[configIndex + 1], port })
console.log(`Remote View Preview: ${preview.url}`)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    await preview.close()
    process.exit(0)
  })
}
