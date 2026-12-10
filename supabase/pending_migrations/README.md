# Pending Migrations

This directory holds database migrations that are **under active development or pending deployment to Production**.

## Workflow

1. **Add new migration:** Place your `.sql` migration file in this directory:
   ```
   supabase/pending_migrations/YYYYMMDDHHMMSS_your_migration_name.sql
   ```
2. **Apply to Dev:**
   ```bash
   npm run db:migrate:dev
   ```
   This will apply the migration to the Dev database (configured via `SUPABASE_DEV_PROJECT_ID` and `SUPABASE_ACCESS_TOKEN`). The file stays in this directory so it is clear that it has not yet been deployed to Production. CI Validation also runs this step on every push, so running it locally is only needed to test before pushing.
3. **Deploy to Prod:**
   When a release tag (e.g. `v1.2.3`) is pushed to GitHub, CI automatically:
   - Applies all pending migrations to Production (configured via `SUPABASE_PROD_PROJECT_ID`).
   - Moves the `.sql` files to `supabase/migrations/`.
   - Regenerates `types/supabase.ts`.
   - Commits the changes back to `master`.

## Access token

`SUPABASE_ACCESS_TOKEN` is shared: the Dev migration job in CI Validation and
the Prod release in `production-build.yml` both use it. Create it as a scoped
personal access token that reaches **both** the Dev and Prod projects with
**Database: Read and write**. Migrations need write access, and the same
permission covers TypeScript type generation. No other permission is needed.

A `403` reading "Your account does not have the necessary privileges" means
the stored token cannot reach that project. Check the token's project access,
that `SUPABASE_DEV_PROJECT_ID` or `SUPABASE_PROD_PROJECT_ID` matches the ID in
the project's dashboard URL, and that the GitHub secret holds the token itself
with nothing else pasted around it.
