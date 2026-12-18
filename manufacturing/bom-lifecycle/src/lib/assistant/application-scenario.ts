export const DEFAULT_BOM_LIFECYCLE_APPLICATION_SCENARIO = '汽车零部件'

export const BOM_LIFECYCLE_APPLICATION_SCENARIO_MAX_LENGTH = 64

export function resolveBomLifecycleApplicationScenario(value?: string | null): string {
  const scenario = value?.trim()
  return scenario || DEFAULT_BOM_LIFECYCLE_APPLICATION_SCENARIO
}
