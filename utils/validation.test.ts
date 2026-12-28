import { describe, expect, it } from 'vitest'

import {
  formatCurrencyInput,
  getDisplayName,
  getPersonNameErrorMessage,
  getVisibleEmail,
  isEmailValid,
  normalizeCurrencyInput,
  normalizeDecimalInput,
  normalizeEmail,
  normalizePersonName,
} from './validation'

describe('isEmailValid', () => {
  it('returns false for empty or non-string', () => {
    expect(isEmailValid('')).toBe(false)
    expect(isEmailValid('   ')).toBe(false)
    expect(isEmailValid(null as unknown as string)).toBe(false)
  })

  it('accepts simple valid addresses', () => {
    expect(isEmailValid('a@b.co')).toBe(true)
    expect(isEmailValid('user.name+tag@example.com')).toBe(true)
  })
})

describe('normalizeEmail', () => {
  it('returns undefined for empty, whitespace, or missing', () => {
    expect(normalizeEmail(undefined)).toBe(undefined)
    expect(normalizeEmail('')).toBe(undefined)
    expect(normalizeEmail('   ')).toBe(undefined)
  })
})

describe('getDisplayName', () => {
  it('uses the email handle when the profile has the generic fallback name', () => {
    expect(getDisplayName('User', 'alex@example.com')).toBe('alex')
    expect(getDisplayName(undefined, '  Priya@Example.com ')).toBe('priya')
  })

  it('does not expose an Apple Private Relay token as the display name', () => {
    expect(getDisplayName(undefined, '8k2j4h9s7d@privaterelay.appleid.com')).toBe('Vasuli user')
    expect(getDisplayName('User', '8k2j4h9s7d@privaterelay.appleid.com')).toBe('Vasuli user')
  })
})

describe('Apple Private Relay email helpers', () => {

  it('hides Apple Private Relay addresses from public display', () => {
    expect(getVisibleEmail('abc123@privaterelay.appleid.com')).toBeUndefined()
    expect(getVisibleEmail('  alex@example.com  ')).toBe('alex@example.com')
    expect(getVisibleEmail('')).toBeUndefined()
  })
})

describe('normalizePersonName', () => {
  it('trims and collapses repeated whitespace', () => {
    expect(normalizePersonName('  Ada    Lovelace  ')).toBe('Ada Lovelace')
    expect(normalizePersonName('Grace\tHopper')).toBe('Grace Hopper')
  })

  it('returns null for names shorter than two characters after normalization', () => {
    expect(normalizePersonName('A')).toBe(null)
    expect(normalizePersonName('   ')).toBe(null)
  })

  it('returns null for names over fifty characters or with control characters', () => {
    expect(normalizePersonName('A'.repeat(51))).toBe(null)
    expect(normalizePersonName('Ada\nLovelace')).toBe(null)
  })
})

describe('getPersonNameErrorMessage', () => {
  it('describes empty, short, long, and control-character names', () => {
    expect(getPersonNameErrorMessage('')).toContain('enter')
    expect(getPersonNameErrorMessage('A')).toContain('at least 2')
    expect(getPersonNameErrorMessage('A'.repeat(51))).toContain('50')
    expect(getPersonNameErrorMessage('Ada\nLovelace')).toContain('line breaks')
  })
})

describe('normalizeCurrencyInput', () => {
  it('keeps at most two decimal places', () => {
    expect(normalizeCurrencyInput('12.345')).toBe('12.34')
    expect(normalizeCurrencyInput('0.999')).toBe('0.99')
  })

  it('treats a typed comma as the decimal point', () => {
    let typed = ''
    for (const key of '12,50') typed = normalizeCurrencyInput(typed + key)
    expect(typed).toBe('12.50')
    expect(normalizeCurrencyInput('12,50')).toBe('12.50')
    expect(normalizeCurrencyInput('12.5,')).toBe('12.5')
  })

  it('reads pasted amounts with thousands separators', () => {
    expect(normalizeCurrencyInput('$1,234.50')).toBe('1234.50')
    expect(normalizeCurrencyInput('1,234')).toBe('1234')
    expect(normalizeCurrencyInput('1.234,50')).toBe('1234.50')
  })
})

describe('normalizeDecimalInput', () => {
  it('accepts a comma and keeps every decimal place', () => {
    expect(normalizeDecimalInput('33,333')).toBe('33333')
    expect(normalizeDecimalInput('33,3')).toBe('33.3')
    expect(normalizeDecimalInput('33.333')).toBe('33.333')
  })
})

describe('formatCurrencyInput', () => {
  it('formats completed entries with two decimal places', () => {
    expect(formatCurrencyInput('2')).toBe('2.00')
    expect(formatCurrencyInput('2.5')).toBe('2.50')
    expect(formatCurrencyInput('.5')).toBe('0.50')
  })

  it('clears incomplete empty entries', () => {
    expect(formatCurrencyInput('')).toBe('')
    expect(formatCurrencyInput('.')).toBe('')
  })
})
