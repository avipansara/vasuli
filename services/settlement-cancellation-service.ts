import { supabase } from '@/lib/supabase';
import type { SettlementCancellation } from '@/types/database';

type CancellationRpcRow = {
  id: string;
  operation_id: string;
  group_id: string;
  amount: number;
  signed_group_balance_delta: number;
  currency: string;
  note: string | null;
  is_reversal: boolean;
  created_at: string;
  actor_user_id: string;
  friend_user_id: string;
};

function mapCancellation(row: CancellationRpcRow): SettlementCancellation {
  return {
    id: row.id,
    operationId: row.operation_id,
    groupId: row.group_id,
    amount: row.amount,
    signedGroupBalanceDelta: row.signed_group_balance_delta,
    currency: row.currency,
    note: row.note || undefined,
    isReversal: row.is_reversal,
    createdAt: new Date(row.created_at).getTime(),
    actorUserId: row.actor_user_id,
    friendUserId: row.friend_user_id,
  };
}

export const settlementCancellationService = {
  async getByFriend(friendId: string): Promise<SettlementCancellation[]> {
    const { data, error } = await supabase.rpc('get_friend_cancellations', {
      p_friend_id: friendId,
    });
    if (error) throw error;
    return ((data ?? []) as CancellationRpcRow[]).map(mapCancellation);
  },

  async getByGroup(groupId: string): Promise<SettlementCancellation[]> {
    const { data, error } = await supabase.rpc('get_group_cancellations', {
      p_group_id: groupId,
    });
    if (error) throw error;
    return ((data ?? []) as CancellationRpcRow[]).map(mapCancellation);
  },
};
