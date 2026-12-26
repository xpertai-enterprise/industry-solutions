import { describe, expect, it } from 'vitest'
import { roles, type FinanceRole } from '../lib/roles.js'
import { roleHome } from './role-home.js'

describe('Assistant home pages', () => {
  it.each([
    ['director', 'overview'],
    ['accountant', 'journal'],
    ['reviewer', 'review'],
    ['analyst', 'analysis'],
    ['solo', 'overview']
  ] as const)('starts %s on %s', (role, expected) => {
    expect(roleHome(role)).toBe(expected)
  })

  it('provides a distinct authorized starting page for each published role', () => {
    const team = Object.keys(roles) as FinanceRole[]
    const collaborative = team.filter((role) => role !== 'solo')
    expect(new Set(collaborative.map((role) => roleHome(role))).size).toBe(collaborative.length)
    expect(roleHome('solo')).toBe('overview')
    expect(roleHome('director', 'analysis')).toBe('analysis')
    expect(() => roleHome('reviewer', 'missing')).toThrow()
  })
})
