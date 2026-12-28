import { describe, expect, it } from 'vitest'

import {
  bucketGroupSize,
  normalizeCurrencyCode,
} from '@/lib/analytics/events'
import { buildDistinctIdInput, buildGroupKeyInput } from '@/lib/analytics/domains'

describe('analytics taxonomy', () => {
  it('buckets group sizes instead of collecting exact counts', () => {
    expect(bucketGroupSize(2)).toBe('2')
    expect(bucketGroupSize(4)).toBe('3-5')
    expect(bucketGroupSize(8)).toBe('6-10')
    expect(bucketGroupSize(25)).toBe('11+')
    expect(bucketGroupSize(null)).toBeUndefined()
    expect(bucketGroupSize(1)).toBeUndefined()
  })

  it('normalizes currency codes and rejects free text', () => {
    expect(normalizeCurrencyCode('usd')).toBe('USD')
    expect(normalizeCurrencyCode('Dinner with friends')).toBeUndefined()
    expect(normalizeCurrencyCode('')).toBeUndefined()
  })

  it('derives stable domain-separated inputs that cannot collide', () => {
    const id = '11111111-1111-4111-8111-111111111111'
    expect(buildDistinctIdInput(id)).toBe(`vasuli-analytics-distinct-id/v1:${id}`)
    expect(buildGroupKeyInput(id)).toBe(`vasuli-analytics-group-key/v1:${id}`)
    expect(buildDistinctIdInput(id)).not.toBe(buildGroupKeyInput(id))
  })
})
