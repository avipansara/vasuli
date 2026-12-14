# Vasuli

Vasuli is a shared tab for friends: record shared expenses, see who owes whom,
and settle balances without turning a friendly exchange into accounting work.
It is an [Expo Router](https://docs.expo.dev/router/introduction) app for iOS
and Android backed by Supabase (Auth, Postgres, and Edge Functions).

## Get started

To start the app, in your terminal run:

```bash
npm run start
```

### Supabase environment variables

For iOS Simulator Fast Refresh against the production database, put the production
public URL and key in `.env`, then run:

```bash
npm run start:prod -- --ios
```

This requires an installed development build. The command prints the selected
Supabase host and uses `localhost:8085`. It loads public variables only from `.env`
and excludes env files from Metro's module graph for this run to prevent the
development environment from being reloaded by Fast Refresh. Normal `npm start`
behavior is unchanged.
Actions taken in this mode affect production data. Restart this command after
editing `.env`; source-code changes still use Fast Refresh.

Outside development mode (`expo start --no-dev`, `expo export`, local release
builds) Expo skips `.env.development.local` and falls back to `.env`. When
`.env.development.local` exists, Metro refuses to start in that case rather
than bundle against production data. To run a production-mode bundle on Dev
data, load the Dev file into the shell first:

```bash
set -a; . ./.env.development.local; set +a; npx expo start --dev-client --no-dev
```

Set `VASULI_ALLOW_PRODUCTION_DATA=1` only when production data is intended.

The app needs your Supabase **project URL** and **anon (public) API key** at startup (see [`lib/supabase.ts`](./lib/supabase.ts)).

1. Open the [Supabase Dashboard](https://supabase.com/dashboard), select your project.
2. Go to **Project Settings** (gear) → **API**.
3. Under **Project URL**, copy the URL → set `EXPO_PUBLIC_SUPABASE_URL` in a `.env` file in the repo root.
4. Under **Project API keys**, copy the **`anon` `public`** key → set `EXPO_PUBLIC_SUPABASE_KEY`.

Do **not** use the `service_role` key in the app; it bypasses RLS and must stay server-side only.

**Database access:** Supabase Auth sessions identify callers with `auth.uid()`;
app-domain users are linked through `public.users.auth_user_id`. Current access
rules are described in the [invitations](./supabase/docs/RLS_INVITATIONS.md) and
[expenses](./supabase/docs/RLS_EXPENSES.md) guides. Apply migrations in order;
the early RLS migrations do not describe the current policy on their own.

```bash
cp .env.example .env
# Edit .env, then restart the dev server (Expo reads EXPO_PUBLIC_* on startup).
```

This app targets **Expo SDK 58**, React Native 0.88, and React 19.3. Use Node.js 22.13+, 24.3+, or 26+ on an even-numbered release line. Rebuild the development client after upgrading; an SDK 57 client cannot load this app. See the [SDK 58 release notes](https://expo.dev/changelog/sdk-58) for Expo Go availability.

For **custom native code** or modules Expo Go does not include, use a **development build** and the dev-client bundler:

```bash
npx expo start --dev-client
```

Then open the **Vasuli** app installed from your last **EAS development** build. If you see *“Unable to open … exp+vasuli … build and install a compatible Development Build”*, install a **new** iOS development build that matches the current SDK:

```bash
eas build --profile development --platform ios
```

A terminal line like `[redirect middleware]: Unable to determine redirect location for runtime 'custom' and platform 'ios'` usually means the CLI could not open a matching dev client — fixing the install fixes the flow.

#### Development build troubleshooting

If `npx expo start --dev-client` reports `No development build (...) for this project is installed`, install a development build first. The dev-client server connects to an existing native app; it does not create that native app by itself.

For iOS simulator builds, `xcodebuild` error code `70` with `Unable to find a destination matching the provided destination specifier` usually means Expo/Xcode is holding a stale simulator UDID. Pick a currently available simulator or build against the generic simulator destination:

```bash
xcrun simctl list devices available
npx expo run:ios --device generic --no-bundler
```

Also keep the bundle identifier aligned between [`app.json`](./app.json) and the native iOS project. A mismatch can make Expo look for a different installed dev client than the one Xcode built.

In the dev server output, you'll find options to open the app in:

- [a development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [an Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [an iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go)

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

### Invitations

The Add people screen sends friend requests to existing users and offers a
share link for people who have not joined. The invitation service also retains
an email path for invitation records. That path invokes the `send-invitation`
Edge Function, which requires `RESEND_API_KEY` and a verified sender domain.
The client sends only the invitation id with the signed-in user's JWT
(`verify_jwt = true` in [`supabase/config.toml`](./supabase/config.toml)). The
function checks that the caller created the invitation, reads the recipient and
names from the database, HTML-escapes them, and limits each person to 20
invitation emails an hour and one resend of an invitation every five minutes.
The hourly count uses `invitations.created_at`, and the per-invitation limit is
held in memory per function instance, so both are best effort. Check Resend
logs when an email sent through that path does not arrive.

### Push notifications

Notices the app sends itself (expense edits and deletions, reminders, group
member and friend request notices) go through `send-push-notification` with
the signed-in user's JWT. The request names recipients by user id:

```json
{ "recipientUserIds": ["<public.users id>"], "type": "expense_reminder", "title": "…", "body": "…", "data": {} }
```

The function only notifies people the sender has a pending or accepted
friendship with or shares a live group with, reads push tokens on the server,
and answers `{ "sent": <devices Expo accepted> }`. At most 50 recipients, a
100-character title, and a 300-character body are accepted. New-expense and
settlement notices are queued in the database instead; see
[`docs/push-notification-diagnostics.md`](./docs/push-notification-diagnostics.md).

### Store review and E2E test accounts

`verify-test-otp` lets the App Store reviewer and the E2E account sign in with a
fixed code. It runs before sign-in, so its gateway JWT check is off. The app
sends the normal email code first and then asks the function to verify; only a
correct code reveals that the email is a test account. Codes are compared in
constant time and five wrong codes per email and IP lock that pair out for 15
minutes (in memory, per function instance). Set these secrets in each Supabase
project; an account whose password is unset cannot sign in:

| Secret | Purpose |
| --- | --- |
| `APP_REVIEWER_EMAIL`, `APP_REVIEWER_OTP`, `APP_REVIEWER_PASSWORD` | App Store reviewer account |
| `TEST_ACCOUNT_EMAIL`, `TEST_ACCOUNT_2_EMAIL`, `TEST_ACCOUNT_OTP`, `TEST_ACCOUNT_PASSWORD` | E2E accounts |

Each password is the Supabase Auth password of that user and should differ from
the code.

### AI agent expense drafts

Connected AI agents (Codex, Claude, and others) can draft expenses through the
`mcp-expenses` Edge Function; the user reviews and saves each draft in the app
under **Profile → Settings → Connected AI agents**. Setup, OAuth, environment variables,
and the login bridge (`scripts/serve-mcp-login.mjs`) are documented in
[`docs/mcp-expense-drafts.md`](./docs/mcp-expense-drafts.md).

### Tests

[Vitest](https://vitest.dev/) runs in Node and covers:

- **Edge Functions** — `supabase/functions/**/*.test.ts` (e.g. `send-invitation` authorization and email escaping)
- **App helpers** — `lib/**/*.test.ts`, `utils/**/*.test.ts` (validation, invite deep links)
- **Services** — `services/**/*.test.ts` (mocked Supabase client for invitations, friendships, users)
- **Components and hooks** — `components/**/*.test.tsx` and `hooks/**/*.test.*`
- **Scripts** — `scripts/**/*.test.ts` (build and config tooling)

```bash
npm test
npm run test:watch
```

### E2E testing with TesterArmy

TesterArmy runs the native user-flow tests in [`tester-e2e/`](./tester-e2e/).
CI and the commands below use the configured **iPhone 17 Pro** iOS simulator;
`npm run e2e:build:android` and `npm run e2e:android` run the same suite on an
Android emulator. The scenarios cover sign-in and static routes, Friends,
direct friend expenses, Groups (create, rename, delete, native links), group
expenses with each split method, the expense edit/delete lifecycle, recurring
expenses, group and friend settlements, and the Activity feed with balance
verification.

The [TesterArmy coverage matrix](./docs/tester-army-e2e.md) lists verified
journeys and gaps. The default full suite runs the focused journeys; the smoke
journey remains a separate development command.

#### Prerequisites

- macOS with Xcode and an available iOS simulator matching the configured
  device. Check available devices with `xcrun simctl list devices available`.
- Node dependencies installed with `npm install`.
- The iOS native project generated and its Pods installed. If needed, run
  `npx expo prebuild --clean` and `npx pod-install` before building.
- A development Supabase project. E2E cleanup refuses to run against a
  non-development Supabase host.

#### Configure local E2E credentials

Create or update `.env.development.local` in the repository root. This file is
ignored by Git and must not be committed:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://your-development-project.supabase.co
EXPO_PUBLIC_SUPABASE_KEY=your-development-anon-key
EXPO_PUBLIC_TEST_ACCOUNT_EMAIL=your-development-e2e-account@example.test
EXPO_PUBLIC_TEST_ACCOUNT_OTP=your-development-e2e-otp
EXPO_PUBLIC_TEST_ACCOUNT_PASSWORD=your-development-e2e-password
```

The E2E account must already exist as a Supabase Auth password user and have a
matching row in `public.users`. The device flow types the OTP, which
`verify-test-otp` checks against `TEST_ACCOUNT_OTP`; fixtures and cleanup sign
in directly with `EXPO_PUBLIC_TEST_ACCOUNT_PASSWORD` (they fall back to the OTP
value for older setups where both were the same). Do not use production credentials or a
`service_role` key.

#### Prepare the development database

Before the settlement scenarios, open
[`supabase/fixtures/e2e-development-friend.sql`](./supabase/fixtures/e2e-development-friend.sql),
replace its two placeholders with the development reviewer and E2E-friend
emails, and run the resulting SQL in the **development** Supabase SQL Editor.
Keep the populated SQL out of Git. The fixture creates an accepted friendship
and is safe to rerun.

Run
[`supabase/fixtures/e2e-run-scoped-fixtures.sql`](./supabase/fixtures/e2e-run-scoped-fixtures.sql)
before
[`supabase/fixtures/e2e-purge-groups.sql`](./supabase/fixtures/e2e-purge-groups.sql)
in the **development** SQL Editor. The second file installs a guarded
`purge_e2e_groups` function that reuses the development setting and allowlisted
E2E actor from the first file. It deletes only prefixed Groups where that actor
is a member. Reapplying it removes the retired broad history-cleanup RPC from
older development installs. The fixtures contain no secrets and are safe to
rerun.

For seeded, run-scoped journeys, after installing the run-scoped fixture above,
replace the email placeholder in
[`supabase/fixtures/e2e-run-scoped-fixtures.setup.sql`](./supabase/fixtures/e2e-run-scoped-fixtures.setup.sql)
and run that setup file. It enables the development-only authenticated
boundary and allowlists the E2E account. The `seed_e2e_outstanding_group` and
`purge_e2e_fixture_run` RPCs accept the runner's run ID, worker ID, and test
key, and never use a service-role key. An unconfigured project or account is
rejected.

#### Build and run

From the repository root:

```bash
npm run e2e:build:ios
npm run e2e:ios
```

For a smoke run of the account and static routes, reuse the release binary:

```bash
npm run e2e:ios:smoke
```

The runner loads the development Supabase and test-account values from
`.env.development.local`, checks the approved host, and cleans run-scoped
fixtures before and after the suite. It does not build the app. Build again
after native dependencies or app configuration change. Run a focused flow with:

```bash
npm run e2e:ios -- tester-e2e/group-management.e2e.ts
```

See [TesterArmy coverage](docs/tester-army-e2e.md) for verified flows and
fixture requirements.

To preview cleanup without deleting anything:

```bash
npm run e2e:cleanup
```

To apply cleanup manually, use the explicit confirmation guard:

```bash
E2E_CLEANUP_CONFIRM=delete npm run e2e:cleanup -- --apply
```

Runner cleanup is run-scoped when `E2E_FIXTURE_MODE=1` and `E2E_RUN_ID` are
present. To remove one interrupted run after it is at least one hour old,
select it explicitly:

```bash
E2E_RUN_ID=stale-cleanup \
E2E_FIXTURE_MODE=1 \
E2E_STALE_RUN_ID=run-20260823-1234 \
E2E_STALE_BEFORE=2026-08-23T10:00:00Z \
E2E_CLEANUP_CONFIRM=delete npm run e2e:cleanup -- --apply
```

Never run the fixture or cleanup against production. For a specific simulator, set `E2E_IOS_DEVICE` to its UDID. Do not commit
account credentials.

## Workflows

### iOS E2E

The TesterArmy suite runs locally on a Mac against the development Supabase
project; no GitHub Actions workflow runs it. Hosted macOS runners were slow
and their simulators flaky, and the shared Dev project pauses when idle.
Before merging a change that affects the app, build the release app once
and run the suite against it:

```bash
npm run e2e:build:ios
npm run e2e:ios
npm run e2e:ios -- tester-e2e/group-management.e2e.ts
```

`.env.development.local` supplies the Dev URL, anon key, and E2E account.
The development project needs the guarded SQL files in
[`supabase/fixtures/`](./supabase/fixtures/): the run-scoped fixture, its
account setup, and `e2e-purge-groups.sql`. Reinstall a fixture there after
changing it. Never point the fixtures or cleanup at production.

This project is configured to use [EAS Workflows](https://docs.expo.dev/eas/workflows/get-started/) to automate some development and release processes. These commands are set up in [`package.json`](./package.json) and can be run using NPM scripts in your terminal.

The default Git branch is **`master`**. Pushes to `master` trigger the preview
workflow; production releases run on `v*` tags.

### Previews

Run `npm run draft` to [publish a preview update](https://docs.expo.dev/eas/workflows/examples/publish-preview-update/) of your project. Preview updates are published to the current Git branch; preview builds use the `master` channel, so updates intended for the shared preview build should be published from `master`.

EAS Update publishes JavaScript, styling, and asset changes without requiring a new native build. A preview or production build downloads an applicable update when it starts and applies it after restarting the app. The update channel and runtime version must match the installed build.

### Development Builds

Run `npm run development-builds` to [create a development build](https://docs.expo.dev/eas/workflows/examples/create-development-builds/). Note - you'll need to follow the [Prerequisites](https://docs.expo.dev/eas/workflows/examples/create-development-builds/#prerequisites) to ensure you have the correct emulator setup on your machine.

### Production Builds

Build Android and iOS production binaries together:

```bash
npx eas-cli@latest build --platform all --profile production
```

To build one platform only:

```bash
npx eas-cli@latest build --platform android --profile production
npx eas-cli@latest build --platform ios --profile production
```

Production builds use the `production` update channel. EAS Build may increment Android and iOS build numbers using the remote version source. Building does not submit the binaries to Google Play or the App Store; use EAS Submit or the production workflow for store submission.

The Android build requires the local [`google-services.json`](./google-services.json) referenced by [`app.json`](./app.json). Keep this file out of Git because it contains project-specific configuration, but make sure it is available locally when starting an Android build.

Clearing Metro is only needed for a stale local development server. `npx expo start --clear` is not required before every EAS build.

### Production Deployments

Tag releases ship through GitHub Actions (`.github/workflows/production-build.yml` on `v*` tags): the tag sets `expo.version` in `app.json`, then production binaries build and auto-submit. `npm run deploy` remains as a manual-only EAS fallback that builds or reuses matching production binaries and publishes production updates. Follow the [Prerequisites](https://docs.expo.dev/eas/workflows/examples/deploy-to-production/#prerequisites) to submit to the Apple and Google stores.

## Hosting

Expo offers hosting for websites and API functions via EAS Hosting. See the [Getting Started](https://docs.expo.dev/eas/hosting/get-started/) guide to learn more.


## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
