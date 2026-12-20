import { describe, expect, it } from 'vitest'
import { roles, type FinanceRole } from '../lib/roles.js'
import { roleGuidance, roleHome } from './role-home.js'

describe('Assistant home pages', () => {
  it.each([
    ['director', 'overview'],
    ['accountant', 'journal'],
    ['reviewer', 'review'],
    ['analyst', 'analysis']
  ] as const)('starts %s on %s', (role, expected) => {
    expect(roleHome(role)).toBe(expected)
  })

  it('provides a distinct starting page and bilingual guidance for each published role', () => {
    const team = Object.keys(roles) as FinanceRole[]
    expect(new Set(team.map(roleHome)).size).toBe(team.length)
    for (const role of team) {
      expect(roleGuidance[role]['zh-CN']).toMatch(/\p{Script=Han}/u)
      expect(roleGuidance[role]['en-US']).toMatch(/[a-z]/i)
    }
  })
})
