import { supabase } from '@/lib/supabase';
import type { Group, GroupMember, GroupWithMembers } from '@/types/database';
import { logGroupDetailDiagnostic } from '@/lib/group-detail-diagnostics';
import { mapGroupMemberRow, mapGroupRow } from './database-row-mappers';
import { devLog } from '@/lib/dev-log';

type GroupHomeRow = {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  created_at: string;
  updated_at: string;
  your_balance: number;
};

// Stable messages raised by the group balance guard triggers
// (supabase/pending_migrations/20261209120000_group_balance_guards.sql).
const GROUP_OUTSTANDING_BALANCES_CODE = 'GROUP_HAS_OUTSTANDING_BALANCES';
const MEMBER_OUTSTANDING_BALANCES_CODE = 'GROUP_MEMBER_HAS_OUTSTANDING_BALANCES';

function mapGroupBalanceGuardError(error: { message?: string }): unknown {
  if (error.message === GROUP_OUTSTANDING_BALANCES_CODE) {
    return new Error('Group cannot be deleted until all balances are settled.');
  }
  if (error.message === MEMBER_OUTSTANDING_BALANCES_CODE) {
    return new Error('This member cannot be removed until their group balance is settled.');
  }
  return error;
}

function mapGroupHomeRow(row: GroupHomeRow): GroupWithMembers {
  return {
    id: row.id,
    name: row.name,
    description: row.description || undefined,
    imageUrl: row.image_url || undefined,
    createdAt: new Date(row.created_at).getTime(),
    updatedAt: new Date(row.updated_at).getTime(),
    deletedAt: undefined,
    yourBalance: row.your_balance,
  };
}

export const groupService = {
  async getHomeSummaries(): Promise<GroupWithMembers[]> {
    const { data, error } = await supabase.rpc('get_groups_home_summaries');

    if (error) throw error;
    if (__DEV__) {
      devLog('[GroupsHome] loaded summaries', {
        project: (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/^https:\/\//, '').replace(/\.supabase\.co\/?$/, ''),
        count: data?.length ?? 0,
        balances: ((data ?? []) as GroupHomeRow[]).map(row => ({ groupId: row.id, balance: row.your_balance })),
      });
    }
    return ((data || []) as GroupHomeRow[]).map(mapGroupHomeRow);
  },

  async create(group: Omit<Group, 'id' | 'createdAt' | 'updatedAt'>): Promise<Group> {
    const now = new Date().toISOString();

    const insertData: any = {
      name: group.name,
      description: group.description || null,
      created_at: now,
      updated_at: now,
    };

    // Only include image_url if provided (column may not exist yet)
    if (group.imageUrl) {
      insertData.image_url = group.imageUrl;
    }

    const { data, error } = await supabase
      .from('groups')
      .insert(insertData)
      .select()
      .single();

    if (error) throw error;

    return mapGroupRow(data);
  },

  async getById(id: string, traceId?: string): Promise<Group | null> {
    const { data, error } = await supabase
      .from('groups')
      .select('*')
      .eq('id', id)
      .is('deleted_at', null)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        logGroupDetailDiagnostic('supabase-no-row', {
          traceId,
          groupId: id,
          errorCode: error.code,
          errorMessage: error.message,
          errorDetails: error.details,
          errorHint: error.hint,
        }, 'warn');
        return null;
      }
      logGroupDetailDiagnostic('supabase-error', {
        traceId,
        groupId: id,
        errorCode: error.code,
        errorMessage: error.message,
        errorDetails: error.details,
        errorHint: error.hint,
      }, 'error');
      throw error;
    }

    return mapGroupRow(data);
  },

  async getUserGroups(userId: string): Promise<Group[]> {
    // Get groups where user is a member
    const { data: memberData, error: memberError } = await supabase
      .from('group_members')
      .select('group_id')
      .eq('user_id', userId);

    if (memberError) throw memberError;
    if (!memberData || memberData.length === 0) return [];

    const groupIds = memberData.map(m => m.group_id);

    // Fetch full group details
    const { data, error } = await supabase
      .from('groups')
      .select('*')
      .in('id', groupIds)
      .is('deleted_at', null)
      .order('updated_at', { ascending: false });

    if (error) throw error;

    return (data || []).map(mapGroupRow);
  },

  async getDeletedGroups(userId: string): Promise<Group[]> {
    const { data: memberData, error: memberError } = await supabase
      .from('group_members')
      .select('group_id')
      .eq('user_id', userId);
    if (memberError) throw memberError;
    const groupIds = (memberData ?? []).map(member => member.group_id);
    if (groupIds.length === 0) return [];

    const { data, error } = await supabase
      .from('groups')
      .select('*')
      .in('id', groupIds)
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map(mapGroupRow);
  },

  async update(id: string, updates: Partial<Omit<Group, 'id' | 'createdAt' | 'updatedAt'>>): Promise<void> {
    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (updates.name !== undefined) updateData.name = updates.name;
    if (updates.description !== undefined) updateData.description = updates.description;
    if (updates.imageUrl !== undefined) updateData.image_url = updates.imageUrl;

    const { error } = await supabase
      .from('groups')
      .update(updateData)
      .eq('id', id);

    if (error) throw error;
  },

  async delete(id: string, currentUserId: string): Promise<void> {
    // The outstanding-balance rule is enforced by a database trigger.
    const { error } = await supabase
      .from('groups')
      .update({ deleted_at: new Date().toISOString(), deleted_by: currentUserId })
      .eq('id', id)
      .is('deleted_at', null);

    if (error) throw mapGroupBalanceGuardError(error);
  },

  async restore(id: string): Promise<void> {
    const { error } = await supabase
      .from('groups')
      .update({ deleted_at: null, deleted_by: null, updated_at: new Date().toISOString() })
      .eq('id', id);

    if (error) throw error;
  },

  async addMember(groupId: string, userId: string, role: 'admin' | 'member' = 'member'): Promise<GroupMember> {
    const joinedAt = new Date().toISOString();

    const { data, error } = await supabase
      .from('group_members')
      .insert({
        group_id: groupId,
        user_id: userId,
        role,
        joined_at: joinedAt,
      })
      .select()
      .single();

    if (error) throw error;

    return mapGroupMemberRow(data);
  },

  async getMembers(groupId: string): Promise<GroupMember[]> {
    const { data, error } = await supabase
      .from('group_members')
      .select('*')
      .eq('group_id', groupId);

    if (error) throw error;

    return (data || []).map(mapGroupMemberRow);
  },

  async removeMember(groupId: string, userId: string): Promise<void> {
    // The outstanding-balance rule is enforced by a database trigger.
    const { error } = await supabase
      .from('group_members')
      .delete()
      .eq('group_id', groupId)
      .eq('user_id', userId);

    if (error) throw mapGroupBalanceGuardError(error);
  },
};
