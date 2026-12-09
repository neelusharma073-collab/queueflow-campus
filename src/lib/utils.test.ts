import { describe, expect, it } from 'vitest'
import { formatMinutes, formatTokenCode } from './utils'

describe('QueueFlow formatting utilities', () => {
  it('formats sequential token codes cleanly with department prefix', () => {
    expect(formatTokenCode('EXM', 1)).toBe('EXM-001')
    expect(formatTokenCode('lib', 42)).toBe('LIB-042')
    expect(formatTokenCode(undefined, 7)).toBe('Q-007')
  })

  it('formats estimated wait minutes clearly', () => {
    expect(formatMinutes(0)).toBe('< 1 min')
    expect(formatMinutes(12)).toBe('~12 min')
    expect(formatMinutes(60)).toBe('~1 hr')
    expect(formatMinutes(75)).toBe('~1h 15m')
  })
})
