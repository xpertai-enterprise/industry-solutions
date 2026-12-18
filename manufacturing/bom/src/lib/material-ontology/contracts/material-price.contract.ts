export type MaterialPriceType =
  | 'purchase_info'
  | 'contract_price'
  | 'supplier_quote'
  | 'standard_cost'
  | 'moving_average'
  | 'manual_price_list'

export type PricingStatus =
  | 'priced_exact'
  | 'priced_equivalent'
  | 'estimated_pending'
  | 'estimated_confirmed'
  | 'manual'
  | 'unpriced'

export type PricingEvidence = {
  sourceType: MaterialPriceType | 'manual'
  sourceSystem?: string
  sourceMaterialNo?: string
  priceListName?: string
  effectiveFrom?: string
  effectiveTo?: string
  confirmedById?: string
  confirmedAt?: string
  comment?: string
}

