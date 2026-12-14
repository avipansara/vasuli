# AGENTS.md

Vasuli is an Expo Router app for iOS and Android (the web tab layout is for
development) backed by Supabase auth, data, and Edge Functions.

## Checks

`npm run precommit` is what CI runs: lint, the app and Edge Function
typechecks, and Vitest. Its failure messages say what to change.

Balance and settlement rules live in Postgres, and Vitest only sees a mocked
Supabase client. After changing SQL, RPCs, or RLS, also run `npm run test:db`
against a fresh local stack (`npx supabase start`); CI runs it before any
migration reaches Dev.

`npm run start:prod` points a development build at production data.

## What the checks can't judge

- Put split, balance, settlement, and query logic in `services/` or `utils/`
  with tests; route files compose the screen and handle navigation.
- Light and dark appearance both ship. For a visible change, check each
  changed screen in both on a simulator (`xcrun simctl ui booted appearance
  dark|light`, `xcrun simctl io booted screenshot <file>.png`), and list the
  routes and states you checked and those you could not.
- Give interactive controls 44pt touch targets, accessibility roles, labels,
  and state, and handle loading, empty, offline, and error states.
- Add Expo and React Native packages with `npx expo install`; native
  dependency changes need a rebuilt development client.

## Git and releases

- Do not commit, tag, push, or submit builds unless asked.
- Every push and pull request runs CI validation; a push to `master` then also
  applies pending migrations to the Dev Supabase project. Run the Staging Build
  workflow manually for EAS preview builds. Pushing a `v*` tag triggers
  Production Build.
- Note user-visible changes in `CHANGELOG.md` under `## [Unreleased]`, as a
  bullet that starts with today's date (`- YYYY-MM-DD · `).
