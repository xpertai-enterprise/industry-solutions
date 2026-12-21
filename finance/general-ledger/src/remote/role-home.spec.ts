import { describe, expect, it } from 'vitest'
import { roles, type FinanceRole } from '../lib/roles.js'
import { roleHome } from './role-home.js'

describe('Assistant home pages', () => {
  it.each([
    ['director', 'overview'],
    ['accountant', 'journal'],
    ['reviewer', 'review'],
    ['analyst', 'analysis']
  ] as const)('starts %s on %s', (role, expected) => {
    expect(roleHome(role)).toBe(expected)
  })

  it('provides a distinct authorized starting page for each published role', () => {
    const team = Object.keys(roles) as FinanceRole[]
    expect(new Set(team.map((role) => roleHome(role))).size).toBe(team.length)
    expect(roleHome('director', 'analysis')).toBe('analysis')
    expect(() => roleHome('reviewer', 'missing')).toThrow()
  })
})
