import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Ticket 09: server transfer-orientation agreement. Transfer rows are
// from-user oriented; the server side is proven by
// supabase/tests/settlement_transfer_orientation_regressions.sql. These
// checks keep the client types and the migration anchored to that shape.

describe('transfer orientation agreement (ticket 09)', () => {
  it('documents the shared from-user orientation in the transfer type and settlement service', () => {
    const transferType = readFileSync(
      new URL('../types/database.ts', import.meta.url),
      'utf8',
    );
    const settlementService = readFileSync(
      new URL('./settlement-service.ts', import.meta.url),
      'utf8',
    );

    for (const source of [transferType, settlementService]) {
      expect(source).toContain('signedGroupBalanceDelta is the change to the transfer');
      expect(source).not.toContain("change to the transfer actor's group");
      expect(source).not.toContain('Change to the current user');
      expect(source).not.toContain('change to the current user');
    }
  });

  it('repairs the home/groups readers to the shared orientation with backfill exclusion', () => {
    const migration = readFileSync(
      new URL(
        '../supabase/migrations/20260906030000_fix_transfer_orientation_and_backfill_exclusion.sql',
        import.meta.url,
      ),
      'utf8',
    );

    // Participant-based application (reverts the 19010000 actor regression).
    // The operation.actor_user_id phrasing remains for pair attribution and
    // in quoted anchors; the delta orientation is what changes.
    expect(migration).toContain('transfer.from_user_id = app_user_id');
    expect(migration).toContain('THEN transfer.signed_group_balance_delta');
    expect(migration).toContain('ELSE -transfer.signed_group_balance_delta');
    // Converted transfers are excludable by readers (marker-aware, operation
    // granularity so reversal rows of converted operations stay excluded too).
    expect(migration).toContain('backfilled_transfer_id');
    expect(migration).toContain('NOT converted_transfer.is_reversal');
    // Touched readers: friend home, groups home, pair totals, commit
    // validation terms, scope-transfer read RPCs, validator priors.
    expect(migration).toContain("p.proname = 'get_friend_home_relationships'");
    expect(migration).toContain("p.proname = 'get_groups_home_summaries'");
    expect(migration).toContain("p.proname = 'get_group_pair_totals'");
    expect(migration).toContain("p.proname = 'commit_settlement_operation'");
    expect(migration).toContain("p.proname = 'validate_settlement_scope_transfer'");
    expect(migration).toContain('get_friend_scope_transfers');
    expect(migration).toContain('get_group_scope_transfers');
    // Additive only: anchored DO-blocks fail loudly, no grant broadening,
    // no signature/auth changes, no history rewrites.
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS');
    expect(migration).toContain('CREATE INDEX IF NOT EXISTS');
    expect(migration).toContain('was not found');
    expect(migration).not.toContain('DROP TABLE');
    expect(migration).not.toContain('DROP FUNCTION');
    expect(migration).not.toContain('GRANT EXECUTE');
    expect(migration).not.toContain('UPDATE public.settlement_scope_transfers');
    expect(migration).not.toContain('DELETE FROM public.settlement_scope_transfers');
  });
});
