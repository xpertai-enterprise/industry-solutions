const QUICK_QUOTATION_UNIT_ALIASES: Readonly<Record<string, string>> = {
  KG: 'KG',
  KGS: 'KG',
  KILOGRAM: 'KG',
  KILOGRAMS: 'KG',
  '千克': 'KG',
  '公斤': 'KG',
  G: 'G',
  GRAM: 'G',
  GRAMS: 'G',
  '克': 'G',
  PC: 'PC',
  PCS: 'PC',
  PIECE: 'PC',
  PIECES: 'PC',
  EA: 'PC',
  EACH: 'PC',
  '个': 'PC',
  '件': 'PC',
  '只': 'PC',
  M: 'M',
  METER: 'M',
  METERS: 'M',
  METRE: 'M',
  METRES: 'M',
  '米': 'M',
  MM: 'MM',
  MILLIMETER: 'MM',
  MILLIMETERS: 'MM',
  MILLIMETRE: 'MM',
  MILLIMETRES: 'MM',
  '毫米': 'MM'
}

export function normalizeQuickQuotationUnit(value: string): string {
  const normalized = value.trim().toLocaleUpperCase().replace(/\s+/g, '')
  return QUICK_QUOTATION_UNIT_ALIASES[normalized] ?? normalized
}
