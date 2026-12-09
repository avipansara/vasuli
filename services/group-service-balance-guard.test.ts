import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: { from: mocks.from },
}));

// The mocked Supabase boundary must be registered before importing the service.
// eslint-disable-next-line import/first
import { groupService } from '@/services/group-service';

function mockWrite(result: { error: unknown }) {
  const calls: Array<[string, ...unknown[]]> = [];
  const chain: Record<string, unknown> = {};
  const record = (name: string) => (...args: unknown[]) => {
    calls.push([name, ...args]);
    return chain;
  };
  for (const name of ['update', 'delete', 'eq', 'is']) chain[name] = record(name);
  // Thenable so awaiting the builder resolves to the PostgREST result.
  chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  mocks.from.mockReturnValue(chain);
  return calls;
}

describe('group delete and member removal', () => {
  beforeEach(() => {
    mocks.from.mockReset();
  });

  it('soft-deletes a group with a single write and no ledger reads', async () => {
    const calls = mockWrite({ error: null });

    await groupService.delete('group-1', 'user-1');

    expect(mocks.from).toHaveBeenCalledTimes(1);
    expect(mocks.from).toHaveBeenCalledWith('groups');
    expect(calls[0][0]).toBe('update');
    expect(calls[0][1]).toMatchObject({ deleted_by: 'user-1' });
    expect(calls).toContainEqual(['eq', 'id', 'group-1']);
    expect(calls).toContainEqual(['is', 'deleted_at', null]);
  });

  it('maps the server group guard to the user-facing delete message', async () => {
    mockWrite({ error: { message: 'GROUP_HAS_OUTSTANDING_BALANCES', code: 'P0001' } });

    await expect(groupService.delete('group-1', 'user-1')).rejects.toThrow(
      'Group cannot be deleted until all balances are settled.',
    );
  });

  it('removes a member with a single scoped delete and no ledger reads', async () => {
    const calls = mockWrite({ error: null });

    await groupService.removeMember('group-1', 'user-2');

    expect(mocks.from).toHaveBeenCalledTimes(1);
    expect(mocks.from).toHaveBeenCalledWith('group_members');
    expect(calls).toContainEqual(['delete']);
    expect(calls).toContainEqual(['eq', 'group_id', 'group-1']);
    expect(calls).toContainEqual(['eq', 'user_id', 'user-2']);
  });

  it('maps the server member guard to the user-facing removal message', async () => {
    mockWrite({ error: { message: 'GROUP_MEMBER_HAS_OUTSTANDING_BALANCES', code: 'P0001' } });

    await expect(groupService.removeMember('group-1', 'user-2')).rejects.toThrow(
      'This member cannot be removed until their group balance is settled.',
    );
  });

  it('rethrows unrelated database errors unchanged', async () => {
    const dbError = { message: 'permission denied', code: '42501' };
    mockWrite({ error: dbError });

    await expect(groupService.removeMember('group-1', 'user-2')).rejects.toBe(dbError);
    await expect(groupService.delete('group-1', 'user-1')).rejects.toBe(dbError);
  });
});
