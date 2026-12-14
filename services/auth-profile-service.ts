import { supabase } from '@/lib/supabase';
import type { User } from '@/types/database';
import { getDisplayName, normalizeEmail } from '@/utils/validation';
import { mapUserRow } from './database-row-mappers';

type LinkAuthUserParams = {
  authUserId: string;
  email?: string;
  name?: string;
  allowMissingEmail?: boolean;
};

function isMissingRow(error: any): boolean {
  return error?.code === 'PGRST116';
}

async function findProfileByAuthUserId(authUserId: string) {
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('auth_user_id', authUserId)
    .single();

  if (error && !isMissingRow(error)) throw error;
  return data;
}

/** Escape LIKE wildcards so `ilike` is an exact, case-insensitive match. */
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, match => `\\${match}`);
}

/**
 * A legacy profile for this email that no auth user has claimed yet, or the
 * caller's own. A profile linked to a different auth user is never adopted.
 */
async function findClaimableProfileByEmail(email: string, authUserId: string) {
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .ilike('email', escapeLikePattern(email))
    .or(`auth_user_id.is.null,auth_user_id.eq.${authUserId}`)
    .order('created_at', { ascending: true, nullsFirst: false })
    .order('id', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error && !isMissingRow(error)) throw error;
  return data;
}

async function attachAuthUserId(profileRow: any, authUserId: string): Promise<User> {
  const { data, error } = await supabase
    .from('users')
    .update({ auth_user_id: authUserId })
    .eq('id', profileRow.id)
    .is('auth_user_id', null)
    .select()
    .maybeSingle();

  if (error) {
    // 23505: this sign-in is already linked to a newer profile. The older,
    // unclaimed profile for the same verified email keeps the history, and
    // RLS still lets this sign-in act as it, so keep using it.
    if (error.code === '23505') return mapUserRow(profileRow);
    throw error;
  }
  if (!data) {
    // Another sign-in claimed this profile first; never act as it.
    throw new Error('This profile is linked to a different sign-in.');
  }
  return mapUserRow(data);
}

async function createProfile(params: Required<Pick<LinkAuthUserParams, 'authUserId'>> & {
  email?: string;
  name: string;
}): Promise<User> {
  const { data, error } = await supabase
    .from('users')
    .insert({
      auth_user_id: params.authUserId,
      name: params.name,
      email: params.email || null,
      is_active: true,
    })
    .select()
    .single();

  if (error) throw error;
  return mapUserRow(data);
}

export type LinkAuthUserResult = {
  user: User;
  /** True only when a new application profile was inserted. */
  created: boolean;
};

export async function linkAuthUserToProfile(params: LinkAuthUserParams): Promise<LinkAuthUserResult> {
  const email = normalizeEmail(params.email);

  if (!email && !params.allowMissingEmail) {
    throw new Error('Email is required to link an auth user');
  }

  const existingProfile = email ? await findClaimableProfileByEmail(email, params.authUserId) : null;

  if (existingProfile) {
    if (existingProfile.auth_user_id === params.authUserId) {
      return { user: mapUserRow(existingProfile), created: false };
    }

    return { user: await attachAuthUserId(existingProfile, params.authUserId), created: false };
  }

  const existingByAuthUser = await findProfileByAuthUserId(params.authUserId);
  if (existingByAuthUser) {
    return { user: mapUserRow(existingByAuthUser), created: false };
  }

  return {
    user: await createProfile({
      authUserId: params.authUserId,
      email,
      name: getDisplayName(params.name, email),
    }),
    created: true,
  };
}
