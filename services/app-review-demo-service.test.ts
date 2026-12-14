import { beforeEach, describe, expect, it, vi } from 'vitest'

const reviewer = {
  id: 'reviewer-id',
  name: 'Apple Reviewer',
  email: 'reviewer@example.test',
}

const demoUsersByEmail: Record<string, any> = {
  'maya.demo@vasuli.app': { id: 'maya-id', name: 'Maya Rao', email: 'maya.demo@vasuli.app', isActive: true, createdAt: 1 },
  'ben.demo@vasuli.app': { id: 'ben-id', name: 'Ben Carter', email: 'ben.demo@vasuli.app', isActive: true, createdAt: 1 },
  'sofia.demo@vasuli.app': { id: 'sofia-id', name: 'Sofia Kim', email: 'sofia.demo@vasuli.app', isActive: true, createdAt: 1 },
}

const mocks = vi.hoisted(() => ({
  getByEmail: vi.fn(),
  createUser: vi.fn(),
  areFriends: vi.fn(),
  getUserGroups: vi.fn(),
  createGroup: vi.fn(),
  getMembers: vi.fn(),
  addMember: vi.fn(),
  getByGroup: vi.fn(),
  getUserExpenses: vi.fn(),
  createExpense: vi.fn(),
  logGroupCreated: vi.fn(),
  logMemberAdded: vi.fn(),
  logExpenseCreated: vi.fn(),
}))

vi.mock('@/services/user-service', () => ({
  userService: {
    getByEmail: mocks.getByEmail,
    create: mocks.createUser,
  },
}))

vi.mock('@/services/friendship-service', () => ({
  friendshipService: {
    areFriends: mocks.areFriends,
  },
}))

vi.mock('@/services/group-service', () => ({
  groupService: {
    getUserGroups: mocks.getUserGroups,
    create: mocks.createGroup,
    getMembers: mocks.getMembers,
    addMember: mocks.addMember,
  },
}))

vi.mock('@/services/expense-service', () => ({
  expenseService: {
    getByGroup: mocks.getByGroup,
    getUserExpenses: mocks.getUserExpenses,
    create: mocks.createExpense,
  },
}))

vi.mock('@/services/activity-service', () => ({
  activityService: {
    logGroupCreated: mocks.logGroupCreated,
    logMemberAdded: mocks.logMemberAdded,
    logExpenseCreated: mocks.logExpenseCreated,
  },
}))

import { ensureAppReviewDemoData } from '@/services/app-review-demo-service'

describe('ensureAppReviewDemoData', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getByEmail.mockImplementation((email: string) => Promise.resolve(demoUsersByEmail[email] ?? null))
    mocks.createUser.mockImplementation((user: { email: string }) => Promise.resolve(demoUsersByEmail[user.email]))
    mocks.areFriends.mockResolvedValue(true)
    mocks.getUserGroups.mockResolvedValue([])
    mocks.createGroup.mockImplementation((group: { name: string; description?: string }) =>
      Promise.resolve({
        id: `${group.name.toLowerCase().replaceAll(' ', '-')}-id`,
        name: group.name,
        description: group.description,
        createdAt: 1,
        updatedAt: 1,
      })
    )
    mocks.getMembers.mockResolvedValue([])
    mocks.addMember.mockResolvedValue(undefined)
    mocks.getByGroup.mockResolvedValue([])
    mocks.getUserExpenses.mockResolvedValue([])
    mocks.createExpense.mockImplementation((expense: { description: string }) =>
      Promise.resolve({
        id: `${expense.description.toLowerCase().replaceAll(' ', '-')}-id`,
        ...expense,
        createdAt: 1,
        updatedAt: 1,
      })
    )
    mocks.logGroupCreated.mockResolvedValue({})
    mocks.logMemberAdded.mockResolvedValue({})
    mocks.logExpenseCreated.mockResolvedValue({})
  })

  it('does nothing for non-reviewer users', async () => {
    await ensureAppReviewDemoData({
      id: 'regular-id',
      name: 'Regular User',
      email: 'regular@example.com',
    })

    expect(mocks.getByEmail).not.toHaveBeenCalled()
    expect(mocks.createExpense).not.toHaveBeenCalled()
  })

  it('creates groups, expenses, and activity with the server-seeded demo friends', async () => {
    await ensureAppReviewDemoData(reviewer)

    expect(mocks.getByEmail).toHaveBeenCalledTimes(3)
    expect(mocks.areFriends).toHaveBeenCalledTimes(3)
    expect(mocks.createUser).not.toHaveBeenCalled()
    expect(mocks.createGroup).toHaveBeenCalledTimes(2)
    expect(mocks.addMember).toHaveBeenCalledTimes(7)
    expect(mocks.createExpense).toHaveBeenCalledTimes(6)
    expect(mocks.logExpenseCreated).toHaveBeenCalledTimes(6)
  })

  it('splits every demo expense equally to the cent so the server accepts it', async () => {
    await ensureAppReviewDemoData(reviewer)

    const toCents = (amount: number) => Math.round(amount * 100)
    for (const [expense, splits] of mocks.createExpense.mock.calls as [{ amount: number }, { amount: number }[]][]) {
      expect(splits.reduce((sum, split) => sum + toCents(split.amount), 0)).toBe(toCents(expense.amount))
      const cents = splits.map(split => toCents(split.amount))
      expect(Math.max(...cents) - Math.min(...cents)).toBeLessThanOrEqual(1)
    }
    const groceries = mocks.createExpense.mock.calls.find(([expense]) => expense.amount === 89.99)
    expect(groceries?.[1].map((split: { amount: number }) => split.amount)).toEqual([30, 30, 29.99])
  })

  it('stops with setup instructions when the demo friends were not seeded', async () => {
    mocks.getByEmail.mockResolvedValue(null)

    await expect(ensureAppReviewDemoData(reviewer)).rejects.toThrow('app-review-demo-friends.sql')
    expect(mocks.createExpense).not.toHaveBeenCalled()
  })
})
