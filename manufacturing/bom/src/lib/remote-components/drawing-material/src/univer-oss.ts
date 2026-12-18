import {
  LogLevel,
  Univer,
  type DependencyOverride,
  type IUniverConfig,
  type Plugin,
  type PluginCtor
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'

interface UniverPreset {
  plugins: Array<PluginCtor<Plugin> | [PluginCtor<Plugin>, ConstructorParameters<PluginCtor<Plugin>>[0]]>
}

interface UniverPresetOptions {
  lazy?: boolean
}

type CreateUniverOptions = Partial<IUniverConfig> & {
  presets: Array<UniverPreset | [UniverPreset, UniverPresetOptions]>
  plugins?: Array<PluginCtor<Plugin> | [PluginCtor<Plugin>, ConstructorParameters<PluginCtor<Plugin>>[0]]>
  override?: DependencyOverride
}

/**
 * Minimal Preset Mode bootstrap for the explicitly installed OSS presets.
 * The upstream `@univerjs/presets` meta-package cannot be used here because
 * v0.25.1 declares Advanced and Collaboration presets that pull in Pro code.
 */
export function createOssUniver(options: CreateUniverOptions): { univer: Univer; univerAPI: FUniver } {
  const { presets, plugins, override = [], ...config } = options
  const univer = new Univer({ logLevel: LogLevel.WARN, ...config, override })
  const registered = new Map<string, {
    plugin: PluginCtor<Plugin>
    options?: ConstructorParameters<PluginCtor<Plugin>>[0]
  }>()

  presets.forEach((entry) => {
    const preset = Array.isArray(entry) ? entry[0] : entry
    preset.plugins.forEach((pluginEntry) => {
      const [plugin, pluginOptions] = Array.isArray(pluginEntry) ? pluginEntry : [pluginEntry, undefined]
      registered.delete(plugin.pluginName)
      registered.set(plugin.pluginName, { plugin, options: pluginOptions })
    })
  })
  plugins?.forEach((pluginEntry) => {
    const [plugin, pluginOptions] = Array.isArray(pluginEntry) ? pluginEntry : [pluginEntry, undefined]
    if (registered.has(plugin.pluginName)) {
      throw new Error(`Plugin ${plugin.pluginName} was registered more than once`)
    }
    registered.set(plugin.pluginName, { plugin, options: pluginOptions })
  })
  registered.forEach(({ plugin, options: pluginOptions }) => univer.registerPlugin(plugin, pluginOptions))

  return { univer, univerAPI: FUniver.newAPI(univer) }
}
