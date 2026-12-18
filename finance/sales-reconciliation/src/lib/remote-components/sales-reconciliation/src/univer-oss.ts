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

type CreateOptions = Partial<IUniverConfig> & {
  presets: UniverPreset[]
  plugins?: Array<PluginCtor<Plugin> | [PluginCtor<Plugin>, ConstructorParameters<PluginCtor<Plugin>>[0]]>
  override?: DependencyOverride
}

export function createOssUniver(options: CreateOptions) {
  const { presets, plugins, override = [], ...config } = options
  const univer = new Univer({ logLevel: LogLevel.WARN, ...config, override })
  const registered = new Map<string, {
    plugin: PluginCtor<Plugin>
    options?: ConstructorParameters<PluginCtor<Plugin>>[0]
  }>()
  presets.forEach((preset) => {
    preset.plugins.forEach((entry) => {
      const [plugin, pluginOptions] = Array.isArray(entry) ? entry : [entry, undefined]
      registered.delete(plugin.pluginName)
      registered.set(plugin.pluginName, { plugin, options: pluginOptions })
    })
  })
  plugins?.forEach((entry) => {
    const [plugin, pluginOptions] = Array.isArray(entry) ? entry : [entry, undefined]
    if (registered.has(plugin.pluginName)) throw new Error(`Plugin ${plugin.pluginName} registered twice`)
    registered.set(plugin.pluginName, { plugin, options: pluginOptions })
  })
  registered.forEach(({ plugin, options: pluginOptions }) => univer.registerPlugin(plugin, pluginOptions))
  return { univer, univerAPI: FUniver.newAPI(univer) }
}
