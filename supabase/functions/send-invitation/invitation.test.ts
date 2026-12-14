import { describe, expect, it } from 'vitest'

import {
  buildInvitationEmail,
  deliverableInviteeEmail,
  inviteCtaUrl,
  inviteeDisplayName,
  inviterDisplayName,
  parseInvitationRequest,
} from './invitation'

const invitationId = '22222222-2222-4222-8222-222222222222'

describe('parseInvitationRequest', () => {
  it('accepts an invitation id in either case style', () => {
    expect(parseInvitationRequest({ invitationId })).toEqual({ ok: true, invitationId })
    expect(parseInvitationRequest({ invitation_id: invitationId })).toEqual({ ok: true, invitationId })
  })

  it('ignores recipient and name fields from the client', () => {
    const r = parseInvitationRequest({ invitationId, inviteeEmail: 'victim@example.com', inviterName: '<b>x</b>' })
    expect(r).toEqual({ ok: true, invitationId })
  })

  it('rejects missing or malformed ids', () => {
    expect(parseInvitationRequest({}).ok).toBe(false)
    expect(parseInvitationRequest({ invitationId: 'x&inviter_id=eq.y' }).ok).toBe(false)
    expect(parseInvitationRequest(null).ok).toBe(false)
    expect(parseInvitationRequest('x').ok).toBe(false)
  })
})

describe('deliverableInviteeEmail', () => {
  it('normalizes real addresses and refuses synthetic phone inboxes', () => {
    expect(deliverableInviteeEmail(' Friend@Example.com ')).toBe('friend@example.com')
    expect(deliverableInviteeEmail('123@phone.placeholder')).toBeNull()
    expect(deliverableInviteeEmail('')).toBeNull()
  })
})

describe('display names', () => {
  it('falls back when names are blank', () => {
    expect(inviterDisplayName('  ')).toBe('A friend')
    expect(inviteeDisplayName(null, 'alex@example.com')).toBe('alex')
  })
})

describe('buildInvitationEmail', () => {
  it('escapes every interpolated value in the HTML and keeps the subject on one line', () => {
    const email = buildInvitationEmail({
      inviteeEmail: 'friend@example.com',
      inviteeName: '<img src=x onerror=alert(1)>',
      inviterName: 'Sam <script>alert(1)</script>\r\nBcc: x@example.com',
      inviterId: '11111111-1111-4111-8111-111111111111',
      invitationId,
    })
    expect(email.to).toEqual(['friend@example.com'])
    expect(email.html).not.toContain('<script>')
    expect(email.html).not.toContain('<img src=x')
    expect(email.html).toContain('&lt;script&gt;')
    expect(email.html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(email.subject).not.toMatch(/[\r\n]/)
    expect(email.html).toContain(`href="https://split-space.com/invite/11111111-1111-4111-8111-111111111111?invitation=${invitationId}"`)
  })
})

describe('inviteCtaUrl', () => {
  it('encodes inviter id and appends invitation query', () => {
    const url = inviteCtaUrl('id/with space', 'uuid-here')
    expect(url).toContain(encodeURIComponent('id/with space'))
    expect(url).toContain('invitation=uuid-here')
    expect(url.startsWith('https://split-space.com/invite/')).toBe(true)
  })
})
