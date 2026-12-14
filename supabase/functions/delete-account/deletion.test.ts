import { describe, expect, it } from 'vitest'
import { analyticsProfileIds, buildDistinctIdInput, parseProjectIdList, posthogDeleteUrl } from './deletion'

describe('delete-account analytics helpers', () => {
  it('uses the same domain-separated identity input as the client', () => {
    expect(buildDistinctIdInput(' user-123 ')).toBe('vasuli-analytics-distinct-id/v1:user-123')
  })

  it('parses configured project IDs and builds safe deletion URLs', () => {
    expect(parseProjectIdList('111, 222')).toEqual(['111', '222'])
    expect(posthogDeleteUrl('https://us.i.posthog.com/', 'a/b')).toBe(
      'https://us.i.posthog.com/api/projects/a%2Fb/persons/bulk_delete/',
    )
  })

  it('deletes analytics for the profile ids the app identified with, not the auth id', () => {
    const rows = [
      { id: 'profile-linked', auth_user_id: 'auth-1', email: 'me@example.com' },
      { id: 'profile-legacy', auth_user_id: null, email: ' Me@Example.com ' },
      { id: 'someone-else', auth_user_id: 'auth-2', email: 'me@example.com' },
      { id: 'unrelated', auth_user_id: null, email: 'other@example.com' },
    ]
    expect(analyticsProfileIds(rows, 'auth-1', 'me@example.com')).toEqual(['profile-linked', 'profile-legacy'])
    expect(analyticsProfileIds(rows, 'auth-1', null)).toEqual(['profile-linked'])
  })
})
