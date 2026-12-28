import { supabase } from '@/lib/supabase';
import { useEffect, useRef } from 'react';

let nextRealtimeChannelId = 0;

type TableName = 'expenses' | 'expense_splits' | 'settlements' | 'settlement_cancellations' | 'groups' | 'group_members' | 'friendships' | 'invitations' | 'users' | 'recurring_expense_rules';

interface UseRealtimeOptions {
  table: TableName;
  filter?: string;
  onChange?: (payload: any) => void;
  enabled?: boolean;
}

export function useRealtime({
  table,
  filter,
  onChange,
  enabled = true,
}: UseRealtimeOptions) {
  const channelIdRef = useRef<number | null>(null);
  if (channelIdRef.current === null) {
    channelIdRef.current = ++nextRealtimeChannelId;
  }

  // Use a ref for the callback to prevent re-subscriptions when its reference changes
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!enabled) return;

    // Use stable channel name based on table and filter
    // Multiple screens can subscribe to the same table/filter while tabs stay
    // mounted. Supabase rejects adding callbacks to an already-subscribed
    // channel, so each hook instance needs its own topic.
    const channelName = `${table}-${filter || 'all'}-${channelIdRef.current}`;

    let channel = supabase.channel(channelName);

    const config: any = {
      event: '*',
      schema: 'public',
      table,
    };

    if (filter) {
      config.filter = filter;
    }

    channel = channel.on('postgres_changes', config, (payload) => {
      onChangeRef.current?.(payload);
    });

    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [table, filter, enabled]);
}

export function useGroupsHomeRealtime(
  userId: string | undefined,
  onGroupChange: () => void,
  enabled: boolean = true,
) {
  const isEnabled = enabled && !!userId;

  useRealtime({
    table: 'groups',
    onChange: onGroupChange,
    enabled: isEnabled,
  });

  useRealtime({
    table: 'group_members',
    filter: userId ? `user_id=eq.${userId}` : undefined,
    onChange: onGroupChange,
    enabled: isEnabled,
  });

  useRealtime({
    table: 'expenses',
    onChange: onGroupChange,
    enabled: isEnabled,
  });

  useRealtime({
    table: 'expense_splits',
    filter: userId ? `user_id=eq.${userId}` : undefined,
    onChange: onGroupChange,
    enabled: isEnabled,
  });

  useRealtime({
    table: 'settlements',
    onChange: onGroupChange,
    enabled: isEnabled,
  });


  useRealtime({
    table: 'settlement_cancellations',
    onChange: onGroupChange,
    enabled: isEnabled,
  });
}
