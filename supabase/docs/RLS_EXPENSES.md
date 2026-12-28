# Expenses RLS (Supabase)

## Current model

Expenses still reference app-domain users through `public.users.id` (`paid_by`,
`expense_splits.user_id`, settlement participants, group members). Supabase Auth
sessions identify callers through `auth.uid()`. Migration
`009_bridge_auth_rls_policies.sql` connects those worlds through:

```sql
public.users.auth_user_id -> auth.users.id
```

Migration `009_bridge_auth_rls_policies.sql` dropped the older broad public
policies and added authenticated policies that resolve the caller to their app
user ID before checking expense, split, settlement, friendship, group, and
activity rows. Migration `011_remove_anon_transition_policies.sql` removed the
temporary anon policies, and `012_revoke_anon_app_table_grants.sql` revoked anon
table grants, so database access now requires a Supabase Auth JWT.
Migration `013_allow_email_matched_auth_bridge.sql` keeps strict JWT-backed
access but allows legacy public user rows with the same normalized email as the
Supabase Auth user.

Migration `20261213100000_identity_and_privilege_hardening.sql`
narrows that bridge. It compares against the verified JWT email only, never the
editable `public.users.email`, and only for rows no auth user has claimed. End
users cannot change their profile email to anything but their sign-in email or
relink a profile (`guard_user_identity_columns`).

Later migrations refined the expense policies:
`015_direct_expense_select_policy.sql`, `016_fix_expense_select_split_scope.sql`,
`019_expense_creator_and_payer.sql`, `20260815140000_allow_expense_creator_select.sql`,
and `20260816160000_fix_expense_participant_rls_recursion.sql`, which holds the
current `expenses` SELECT policy.

## Policy summary

| Table | Authenticated access |
| --- | --- |
| `expenses` | Visible to the creator, payer, split participants, or members of the expense group. The creator inserts; the creator or payer can update or delete, subject to the policy checks. |
| `expense_splits` | Visible to the payer, split participants, or members of the expense group; a creator who is none of these cannot see them. The expense creator or payer can write splits, and only for the payer, the creator, their accepted friends, or members of the expense's group (`private.can_split_with`). |
| `settlements` | Visible to participants and group members. Not writable by clients: every payment goes through the settlement RPCs. |
| `groups` | Readable by members, and by the creator (`created_by`, set by a trigger) until the group has its first member, so group creation can return the inserted row. Updates/deletes require group admin. |
| `group_members` | Visible to group members. Admins add only their accepted friends; the creator adds themselves to a group with no members. Only `role` can be updated. |
| `users` | Visible to yourself and to people you share a friendship (any status), group, expense, settlement, or invitation with (`private.can_view_user`). Exact-email lookup goes through `find_user_by_email`, and invite previews through `get_invite_profile`; both return display fields only. |
| `friendships` | Clients insert only `pending` requests. Only the recipient can accept or decline; the requester can reopen a declined request. Invite links and QR codes are accepted through `accept_friend_invite`, which requires the inviter's private code (`get_my_friend_invite_code`), an email invitation to the caller, or the inviter's own pending request; otherwise it sends a request. |

Settlement writes from the app go through security-definer RPCs
(`commit_settlement_operation`, `reverse_settlement_operation`) rather than the
table policies above, and expense deletion goes through `soft_delete_expense`.
The `settlement_operations` and `settlement_cancellations` tables are reached
through those RPCs; check their migrations for current access.
`settlement_scope_transfers` is retired: empty, read-only for every API role,
and dropped in a later release.

Postgres requires a matching `SELECT` policy for `UPDATE ... RETURNING` and
PostgREST `.select()` calls after writes, so insert-returning flows are covered
explicitly.

## Expense writes

Migration `20261214100000_atomic_expense_writes.sql` adds
`create_expense(p_expense, p_splits)` and
`update_expense(p_expense_id, p_changes, p_splits)`. Each writes the expense
and its splits in one transaction and requires the splits to add up to the
amount, to the cent, or raises `EXPENSE_SPLIT_SUM_MISMATCH`. Errors are raised
with the code as the message (`EXPENSE_*`), and a rejected call writes nothing.

- Both are `SECURITY INVOKER`, so the policies above still decide who may
  write: the caller must be the creator (on create) or the creator or payer
  (on update), and `private.can_split_with` still guards every split. An
  expense the caller cannot edit, or one that is deleted, is
  `EXPENSE_NOT_FOUND`.
- `update_expense` checks the sum only when `amount` or the splits change.
  Expenses saved before the check whose splits are off by a few cents stay
  editable for description, notes, category and date.
- The direct table grants remain for older app builds, which still insert the
  expense and splits as separate requests.
- If the creator is neither the payer nor in the split (a direct expense they
  recorded for two friends), `expense_splits` hides the splits from them, so
  replacing the splits or changing the amount fails with
  `EXPENSE_SPLIT_SUM_MISMATCH` rather than leaving the old splits next to the
  new ones.

`supabase/tests/atomic_expense_writes_regressions.sql` covers these rules.

## Operational requirements

- Every active app user needs `public.users.auth_user_id` linked to their
  `auth.users.id`.
- Existing data must continue using the linked `public.users.id`; do not create
  a new public user row when an email already exists.
- Legacy public user rows that no auth user has claimed are authorized by
  matching their normalized email to the verified Supabase Auth JWT email.
- App Review/demo accounts must be real Supabase Auth users, because anon writes
  are no longer allowed.
- The App Review account's demo friends are seeded server-side with
  `supabase/fixtures/app-review-demo-friends.sql`.
- `supabase/tests/identity_privilege_hardening_regressions.sql` reproduces the
  attacks these rules block, and fails CI if any SECURITY DEFINER function in
  `public` becomes executable by `anon`.

## References

- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
