import { groupService } from '@/services/group-service';
import { queryKeys } from '@/services/query-keys';
import { userService } from '@/services/user-service';
import { useQuery } from '@tanstack/react-query';

/** A group's members with their profiles. Every expense form caches this shape under `formMembers`. */
export async function loadGroupFormMembers(groupId: string) {
  const members = await groupService.getMembers(groupId);
  const memberIds = members.map(member => member.userId);
  const memberUsers = await userService.getByIds(memberIds);
  return { memberIds, memberUsers };
}

export function useGroupFormMembers(groupId: string) {
  return useQuery({
    queryKey: queryKeys.expenses.formMembers(groupId),
    enabled: !!groupId,
    queryFn: () => loadGroupFormMembers(groupId),
  });
}
