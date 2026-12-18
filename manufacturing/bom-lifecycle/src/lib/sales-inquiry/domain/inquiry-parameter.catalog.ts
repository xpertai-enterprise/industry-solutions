export type InquiryParameterValueType = 'string' | 'number' | 'boolean' | 'date'

export interface InquiryParameterDefinition {
  key: string
  groupKey: 'project' | 'electrical' | 'mechanical' | 'environment' | 'certification'
  title: { en_US: string; zh_Hans: string }
  valueType: InquiryParameterValueType
  unit?: string
  required: boolean
  order: number
}

export const SALES_INQUIRY_PARAMETER_CATALOG_VERSION = 'motor-sales-inquiry-v1'

export const SALES_INQUIRY_PARAMETER_DEFINITIONS: readonly InquiryParameterDefinition[] = [
  definition('application_duty', 'project', 'Application duty', '应用工况', 'string', true, 10),
  definition('rated_power_kw', 'electrical', 'Rated power', '额定功率', 'number', true, 20, 'kW'),
  definition('rated_voltage_v', 'electrical', 'Rated voltage', '额定电压', 'number', true, 30, 'V'),
  definition('rated_frequency_hz', 'electrical', 'Rated frequency', '额定频率', 'number', true, 40, 'Hz'),
  definition('pole_count', 'electrical', 'Pole count', '极数', 'number', true, 50),
  definition('efficiency_class', 'electrical', 'Efficiency class', '能效等级', 'string', false, 60),
  definition('mounting_method', 'mechanical', 'Mounting method', '安装方式', 'string', true, 70),
  definition('enclosure_type', 'mechanical', 'Enclosure type', '机座/外壳形式', 'string', false, 80),
  definition('cooling_method', 'mechanical', 'Cooling method', '冷却方式', 'string', true, 90),
  definition('protection_rating', 'environment', 'Protection rating', '防护等级', 'string', true, 100),
  definition('ambient_temperature_c', 'environment', 'Ambient temperature', '环境温度', 'number', false, 110, '°C'),
  definition('altitude_m', 'environment', 'Altitude', '海拔', 'number', false, 120, 'm'),
  definition('hazardous_area', 'certification', 'Hazardous area', '防爆区域', 'string', false, 130),
  definition('required_certification', 'certification', 'Required certification', '认证要求', 'string', false, 140)
] as const

export function requireInquiryParameterDefinition(key: string): InquiryParameterDefinition {
  const definition = SALES_INQUIRY_PARAMETER_DEFINITIONS.find((candidate) => candidate.key === key)
  if (!definition) throw new Error(`Unknown sales inquiry parameter: ${key}`)
  return definition
}

function definition(
  key: string,
  groupKey: InquiryParameterDefinition['groupKey'],
  en_US: string,
  zh_Hans: string,
  valueType: InquiryParameterValueType,
  required: boolean,
  order: number,
  unit?: string
): InquiryParameterDefinition {
  return { key, groupKey, title: { en_US, zh_Hans }, valueType, required, order, ...(unit ? { unit } : {}) }
}
