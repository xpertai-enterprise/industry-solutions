import { LogLevel, Univer, type DependencyOverride, type IUniverConfig, type Plugin, type PluginCtor } from '@univerjs/core'
// Univer 0.25 publishes this facade at runtime, but its legacy package metadata
// cannot expose the declaration under this repository's Node resolution mode.
import { FUniver } from '@univerjs/core/lib/facade'

interface UniverPreset { plugins: Array<PluginCtor<Plugin> | [PluginCtor<Plugin>, ConstructorParameters<PluginCtor<Plugin>>[0]]> }
type Options = Partial<IUniverConfig> & { presets: UniverPreset[]; plugins?: Array<PluginCtor<Plugin> | [PluginCtor<Plugin>, ConstructorParameters<PluginCtor<Plugin>>[0]]>; override?: DependencyOverride }
export function createQuotationUniver(options: Options) {
  const { presets, plugins, override = [], ...config } = options
  const univer = new Univer({ logLevel: LogLevel.WARN, ...config, override })
  const registered = new Map<string, { plugin: PluginCtor<Plugin>; options?: ConstructorParameters<PluginCtor<Plugin>>[0] }>()
  presets.forEach((preset) => preset.plugins.forEach((entry) => { const [plugin, pluginOptions] = Array.isArray(entry) ? entry : [entry, undefined]; registered.set(plugin.pluginName, { plugin, options: pluginOptions }) }))
  plugins?.forEach((entry) => { const [plugin, pluginOptions] = Array.isArray(entry) ? entry : [entry, undefined]; if (registered.has(plugin.pluginName)) throw new Error(`Plugin ${plugin.pluginName} was registered twice`); registered.set(plugin.pluginName, { plugin, options: pluginOptions }) })
  registered.forEach(({ plugin, options: pluginOptions }) => univer.registerPlugin(plugin, pluginOptions))
  return { univer, api: FUniver.newAPI(univer) }
}
