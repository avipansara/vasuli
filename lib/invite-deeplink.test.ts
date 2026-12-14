import { beforeEach, describe, expect, it, vi } from 'vitest'

const parseMock = vi.fn()

vi.mock('expo-linking', () => ({
  parse: (...args: unknown[]) => parseMock(...args),
}))

import { buildInvitePath, parseInviteFromUrl, PENDING_INVITE_PATH_KEY } from './invite-deeplink'

describe('parseInviteFromUrl', () => {
  beforeEach(() => {
    parseMock.mockReset()
  })

  it('returns inviterId and invitationId from path and query', () => {
    parseMock.mockReturnValue({
      path: '/invite/abc-123',
      queryParams: { invitation: 'inv-uuid' },
    })
    expect(parseInviteFromUrl('https://example.com/invite/abc-123?invitation=inv-uuid')).toEqual({
      inviterId: 'abc-123',
      invitationId: 'inv-uuid',
    })
  })

  it('uses first query value when invitation is an array', () => {
    parseMock.mockReturnValue({
      path: 'invite/user-id',
      queryParams: { invitation: ['first', 'second'] },
    })
    expect(parseInviteFromUrl('vasuli://invite/user-id?invitation=first')).toEqual({
      inviterId: 'user-id',
      invitationId: 'first',
    })
  })

  it('returns the private invite code from the query', () => {
    parseMock.mockReturnValue({
      path: '/invite/user-id',
      queryParams: { code: 'abc123' },
    })
    expect(parseInviteFromUrl('https://example.com/invite/user-id?code=abc123')).toEqual({
      inviterId: 'user-id',
      code: 'abc123',
    })
  })

  it('returns null when invite path is missing', () => {
    parseMock.mockReturnValue({
      path: '/home',
      queryParams: {},
    })
    expect(parseInviteFromUrl('https://example.com/home')).toBeNull()
  })

  it('returns inviterId directly when string is a UUID', () => {
    const uuid = '8470a257-22d7-4632-9c1a-5ff7b5a83a1b'
    expect(parseInviteFromUrl(uuid)).toEqual({
      inviterId: uuid,
    })
    expect(parseMock).not.toHaveBeenCalled()
  })

  it('returns null on parse errors without invite path', () => {
    parseMock.mockImplementation(() => {
      throw new Error('bad url')
    })
    expect(parseInviteFromUrl('x')).toBeNull()
  })

  it('recovers inviterId on parse errors if raw string contains /invite/', () => {
    parseMock.mockImplementation(() => {
      throw new Error('bad url')
    })
    expect(parseInviteFromUrl('custom-scheme://invite/user-999')).toEqual({
      inviterId: 'user-999',
    })
  })
})

describe('buildInvitePath', () => {

  it('encodes invitation id in query', () => {
    expect(buildInvitePath('u1', 'a b')).toBe('/invite/u1?invitation=a%20b')
  })

  it('omits query when invitation omitted', () => {
    expect(buildInvitePath('u1')).toBe('/invite/u1')
  })

  it('adds the invite code, with or without an invitation', () => {
    expect(buildInvitePath('u1', undefined, 'c0de')).toBe('/invite/u1?code=c0de')
    expect(buildInvitePath('u1', 'inv', 'c0de')).toBe('/invite/u1?invitation=inv&code=c0de')
  })
})

describe('PENDING_INVITE_PATH_KEY', () => {
  it('is a stable storage key', () => {
    expect(PENDING_INVITE_PATH_KEY).toBe('vasuli_pending_invite_path')
  })
})
