import { groupService } from './group-service';
import { areMemberGroupBalancesSettled, type MemberGroupBalance } from '@/utils/group-member-balance';
import { safelyInvalidate, type QueryCacheAdapter, type QueryCacheKey } from './query-cache-adapter';

export type GroupDetailGroupMutationDependencies = {
  deleteGroup: typeof groupService.delete;
};

const defaultDependencies: GroupDetailGroupMutationDependencies = {
  deleteGroup: groupService.delete,
};

export type DeleteGroupParams = {
  groupId: string;
  currentUserId: string;
  /** From `getMemberGroupBalances` over the server pair totals. */
  memberBalances: ReadonlyMap<string, MemberGroupBalance>;
  groupDetailKey: QueryCacheKey;
  groupListKey: QueryCacheKey;
  cache: Pick<QueryCacheAdapter, 'invalidate'>;
};

function canDeleteGroup(memberBalances: ReadonlyMap<string, MemberGroupBalance>): boolean {
  return areMemberGroupBalancesSettled(memberBalances);
}

export function createGroupDetailGroupMutation(
  dependencies: GroupDetailGroupMutationDependencies = defaultDependencies,
) {
  return {
    canDeleteGroup,

    async deleteGroup(params: DeleteGroupParams): Promise<{ status: 'deleted' | 'blocked' }> {
      if (!canDeleteGroup(params.memberBalances)) return { status: 'blocked' };

      await dependencies.deleteGroup(params.groupId, params.currentUserId);
      await Promise.all([
        safelyInvalidate(params.cache, params.groupDetailKey),
        safelyInvalidate(params.cache, params.groupListKey),
      ]);
      return { status: 'deleted' };
    },
  };
}

export const groupDetailGroupMutation = createGroupDetailGroupMutation();
