## [Unreleased]

- 2027-01-01 · New accounts can sign in again with Google, Apple or an email code. Since December 14, a first sign-in failed with a "row-level security policy" error.

## [1.0.34] - 2026-12-27

### Highlights

- Settle up inside a group in the currency each balance is owed in, with one row per currency.
- Groups shows a separate total for each currency and never adds them together.
- Paying someone from a group works even when the two of you also have a balance elsewhere.
- Typing a decimal comma, such as 12,50, gives the right amount.
- Opening an invite link before signing in takes you to sign in or sign up, and you can delete your account once you're settled up.

### Upgrade notes

- Applied to production by the release: group payment and access rules, and account deletion and per-currency group balances migrations.
- Apps on 1.0.33 keep working once these migrations are applied, and group payments that used to fail there start working.
- Deploy `send-invitation`, `send-push-notification`, `process-recurring-expenses`, and `feedback-worker` to production.

### Changes

- 2026-12-27 · Record on a group's Balances tab now settles that balance in that group. Before, it could open a payment in another currency, or say you couldn't pay when the two of you were even overall.
- 2026-12-25 · Settling up in a group now uses the currency each balance is owed in, and lists a person once per currency. Before, a balance in pounds couldn't be settled there if your own currency was dollars.
- 2026-12-25 · Groups keeps each currency separate, in the total at the top and on every group. Before, dollars, pounds and rupees were added together and shown in your own currency.
- 2026-12-25 · You can delete your account once you're settled up. Before, a deleted expense or a payment that cleared several balances at once could block it for good.
- 2026-12-25 · On phones that use a decimal comma, typing 12,50 now means 12.50 for expenses, splits and payments.
- 2026-12-25 · Opening an invite link before signing in now asks you to sign in or create an account, instead of saying the link is invalid.
- 2026-12-25 · Fixed a crash when an expense or payment opened on top of an edit screen, and a blank group page after viewing one of its recurring expenses.
- 2026-12-25 · Paying someone from a group now works when the two of you also have a balance outside that group. Before, it always said the balance had changed.
- 2026-12-25 · Only a group's members can see it, admins can add only their own friends, and an invitation can no longer be changed to look like it came from someone else.
- 2026-12-25 · A recurring expense that fails to load its details while you're offline now says you're offline, and expenses created by a schedule say "Created automatically" on their page as well as in Activity.

[Full changelog](https://github.com/avipansara/vasuli/compare/v1.0.33...v1.0.34)

## [1.0.33] - 2026-12-14

### Highlights

- Settle balances in British pounds and Indian rupees, one currency at a time, with a Settle button for each currency on a friend's page.
- Friends owed in more than one currency stay in your Friends list, and the total at the top keeps each currency separate.
- Adding or editing an expense saves the expense and its split together, so a split can't be lost or half-saved.
- Invite links and QR codes carry a private code, and profiles are visible only to people you share expenses with.

### Upgrade notes

- Applied to production by the release: identity and privilege hardening, GBP and INR settlement, per-currency friend totals, and atomic expense writes migrations.
- Apps on 1.0.32 can't accept an invite link, QR code, or emailed invite once these migrations are applied (they wrote accepted friendships directly). Everything else keeps working. Raise the iOS minimum version to 1.0.33 once it is approved.
- Deploy `send-invitation`, `send-push-notification`, `delete-account`, and `verify-test-otp` to production, and delete `send-otp`.
- Run `supabase/fixtures/app-review-demo-friends.sql` on production so the App Review account has demo friends.

### Changes

- 2026-12-14 · A friend you owe, or who owes you, in more than one currency no longer drops into "Settled Up" on the Friends tab. The total at the top no longer adds pounds or rupees into dollars: it shows your main currency and lists the others beneath it. After settling one currency in full, the receipt says what's still open in the others instead of "You're all square".
- 2026-12-14 · Adding or editing an expense now saves the expense and its split together, so a dropped connection can no longer leave an expense with a missing or half-saved split, and the server refuses a split that doesn't add up to the total. "Split evenly" on exact amounts now always adds up, even for tiny totals shared by many people, and save errors explain what went wrong. If you added an expense you aren't part of, you can still rename, re-date or delete it, but only the people in it can change the amount or who's in it.
- 2026-12-14 · You can settle balances in British pounds and Indian rupees, not only US dollars. Each currency is settled separately: when you and a friend owe each other in more than one, their page lists each currency with its own Settle button. Friends list cards show each balance in its own currency, and non-group debts in two currencies no longer go missing from a friend's totals.
- 2026-12-13 · Reminding a friend now tells you when they haven't turned on notifications, and edited or deleted expense notifications show the expense's currency instead of always using $. Sign-in emails a code to every address, including review and test accounts, and moves on to the code step if a code was requested moments ago.
- 2026-12-13 · Your invite link and QR code now carry a private code: opening them connects right away, while an older link without the code sends you a friend request to accept instead. Profiles are visible only to your friends, groups, and the people you split expenses with. The group "Remind all" button is hidden until it can actually send reminders, and signing out clears everything the app cached for that account.

[Full changelog](https://github.com/avipansara/vasuli/compare/v1.0.32...v1.0.33)

## [1.0.32] - 2026-12-10

### Highlights

- Send feedback from Profile with a subject and up to three pictures, and see exactly what is sent before you tap Send.
- Balances, Settle Up, and group stats keep each currency separate, and deleting an expense or payment updates every screen right away.
- Profile is reorganized, and Appearance (System, Light, or Dark) is remembered across launches.
- Activity, group, and friend pages share one card that shows what each expense means for you: you lent, you owe, or no balance, with the total, who paid, and the split.
- Add Expense opens straight to the amount, already set to the people you last split with, and lets you pick the expense's currency.
- Built on Expo SDK 58, React Native 0.88, and React 19.3.

### Upgrade notes

- New native build required: runtime version 1.0.32. 1.0.31 binaries cannot load these updates.
- Applied to production by the release: group balance guards, legacy payment conversion, scope transfer removal (step 1 of 2), and feedback details migrations. Apps on 1.0.31 keep working; the scope transfer compatibility functions and table are dropped in a later release.
- `feedback` and `feedback-worker` are deployed to production for the first time, and the feedback retry job is scheduled.
- Second 1.0.32 build: applies the activity expense details migration (new `get_activity_expense_details` read function) to production. Edits saved before it show "Updated by <name>" without the old amount.
- Third 1.0.32 build: applies the activity participant IDs migration (`get_activity_expense_details` also returns participant IDs) and the friend activity changes migration (`get_friend_detail_read_model` returns what an edit changed) to production.
- Fourth 1.0.32 build: app changes only (amount-first Add Expense, currency picker, and Android layout fixes); no migrations.

### Changes

- 2026-12-11 · On Android, the Profile tab's "Account" heading no longer sits under the status bar clock.
- 2026-12-11 · On Android, switching bottom tabs no longer flashes a dark gray pill behind the icon; the selected tab now shows a soft green pill in light and dark mode.
- 2026-12-10 · On Activity, group, and friend page cards, the group or friend name moves down to the date line ("Weekend trip · Dec 10"), so the line above shows only who paid or what changed.
- 2026-12-10 · Add Expense opens straight to the amount, already set to the group or friends you last added an expense with. Switch in one tap from the Recent chips, or tap "Splitting with" to search all your groups and friends in one list.
- 2026-12-10 · Choose the currency of a new expense (USD, GBP, or INR) from the pill under the amount, instead of always using your default currency.
- 2026-12-10 · On Android, the close (X) button in full-screen sheets such as Customize split sits below the status bar again, so it can be tapped.
- 2026-12-10 · In Add Expense, the Repeat label under More options has space above it instead of touching the More options row.
- 2026-12-10 · On Android, the cursor in an empty Amount field sits before the 0.00 placeholder instead of in the middle of it.
- 2026-12-10 · Activity cards show who an item is with as a small badge on the icon (a friend's initial in their own color, or the group mark) instead of a grey pill, with the group or friend's name in the matching color so it reads apart from the title, and friends who share a first name are told apart: "Jitendra S." and "Jitendra P.", or their email handle when that is not enough. Edits and deletions read as a sentence ("You edited Luigi's dinner", "Priya deleted Cab") with the change underneath: the old and new amount, the old name, who pays now, or "Removed from balances". Friend pages show the same detail for edits.
- 2026-12-10 · Swiping an expense or member on a group page now gives VoiceOver and TalkBack a named Edit, Delete, or Remove button (for example "Delete Groceries"), matching the friend page. The group page and friend expense list share one swipe button component, and 23 unused group page styles were removed.
- 2026-12-10 · Group and friend pages share one expense row, and group members use shared row and Balances card components, so the group screen file dropped from about 2,000 to 1,270 lines. The group page is then split further: its data and actions live in `useGroupDetailData` and `useGroupDetailActions`, its summary card, tabs, Members, Balances, and Activity header are separate components, and the action rules (who can remove a member, when a group can be deleted, counts and empty states) are tested in `utils/group-detail-view.ts`. The screen file is now about 240 lines and uses only theme colours. Expanded rows on the Balances tab now collapse when you switch tabs, the Clear search button has a larger touch area, and the Balances "All settled" badge reads as one item for VoiceOver and TalkBack. Visible differences: the friend page's "Paid by" and date text is 12pt instead of 11pt, and the group expense card and its swipe buttons now have the same 8pt gap. For VoiceOver and TalkBack, each member row reads out the name, Admin, and balance, "Add friend" is a labelled button (disabled once a request is pending), and a Balances card is a single button that reports whether it is expanded instead of containing a separate chevron button.
- 2026-12-10 · The group page's Activity and Expenses lists now use the same cards as the Activity tab, grouped under month headings. Each expense shows what it means for you ("you lent $40.00", "you owe $15.00", "no balance", or "not involved") with the total underneath, who paid and how many ways it was split, a short date, and receipt, notes, and Auto (recurring) markers. Payments show "received" or "you paid" with the amount, deleted payments and clearings are dimmed with a Deleted badge and a struck-through amount, and Balance details opens inside the card from a "Details" link next to the date (VoiceOver and TalkBack also offer it, and Delete, as actions on the card). Swipe to edit or delete is unchanged.
- 2026-12-10 · The friend page's activity list now uses the same cards. Each expense shows the balance between you and this friend ("you lent", "you owe", or "no balance"; for a group expense only what passed between the two of you), who paid, a group chip for group expenses, a short date, and receipt, notes, and Auto markers. Payments use the same payment card as the group page, with "received" or "you paid", and Balance details opens inside the card. Edited and deleted expenses show an Updated or Deleted badge, "Updated by Priya" or "Deleted by you", and a struck-through amount once deleted. The old settlement card component was removed.
- 2026-12-10 · Activity cards show what each expense means for you: "you lent" or "you owe" with your share, the total underneath, who paid, how many ways it was split, the group (or "with Priya" for a friend expense), a relative time, and receipt or notes indicators. Edited expenses show who changed them and the old and new amount, deleted ones show who deleted them, and payments show whether you paid or received. Requires the `activity_expense_details` migration (new `get_activity_expense_details` read function); edits saved before this release show "Updated by <name>" without the old amount. Expense edit and delete activity metadata is now stored as a JSON object instead of a JSON-encoded string, so the friend page's participant lookup also finds them.
- 2026-12-10 · The startup animation plays once when you open the app signed in, instead of restarting partway through.
- 2026-12-10 · Deleting an expense from a friend's page now also removes it from Activity, group pages, the groups list, and recurring history right away. Reopening Edit right after saving an expense shows the saved values instead of the previous ones.
- 2026-12-10 · Lint now covers the whole repository, not only `app/` and `components/`, and the production tag build runs the app typecheck like CI does.
- 2026-12-10 · Profile is reorganized into Friends, Preferences, Support, and About sections, and the balance summary moved off it (Friends already shows it). Appearance is now System, Light, or Dark and is remembered across launches. Currency opens a picker showing the current choice. Notifications explains when they are turned off in Settings. Logout is now Sign Out, and Delete Account sits at the bottom of the page.
- 2026-12-09 · Send feedback from a new sheet in Profile: choose Problem, Idea, Question, or Other, add a subject and up to three pictures, and see exactly what is sent before you tap Send. Adding an email lets the team reply directly. Requires the feedback details migration and a redeploy of the `feedback` and `feedback-worker` functions; adds `expo-image-manipulator`, so bump the app version and ship a new native build before publishing an update (runtime versions follow the app version, so 1.0.31 binaries would otherwise receive JavaScript they cannot run).
- 2026-12-09 · Deleting an expense from a group's page now also removes it from Activity, friend pages, and the groups list right away, instead of after the next refresh.
- 2026-12-09 · The app switches between light and dark when the device appearance changes, instead of only at launch. The Dark Mode switch in Profile still overrides it until the app restarts.
- 2026-12-09 · Editing a recurring expense uses the same amount, description, and split controls as adding one, and keeps you in the split. Saving a share-based split no longer drops people with zero shares, and the end date can no longer be set before the next due date. Editing an expense uses the same fields and works in dark mode.
- 2026-12-09 · Retire scope transfers: balances, settlement history, and reversal no longer read or write them. Requires the scope transfer removal migration; a later release drops the compatibility functions and table once older app versions age out.
- 2026-12-09 · Delete older payments the same way as newer ones. Requires the legacy payment conversion migration.
- 2026-12-09 · Group stats no longer add expenses in different currencies together. Total spent, per person, and top payers use one currency and note any expenses left out.
- 2026-12-09 · Deleting a group or removing a member is faster and the outstanding-balance rule is now enforced by the server, so it can no longer be bypassed. Requires the group balance guards migration.
- 2026-12-09 · Open friend details faster: the screen no longer downloads every shared group's full history to compute balances it already gets from the server.
- 2026-12-09 · Group balances, the settled badge, and group stats show each currency separately instead of adding different currencies together, and update live when other members add expenses or payments.
- 2026-12-09 · Group Settle Up shows only what each member owes you directly in the group, instead of their overall group balance when you have no shared expenses, and opens instantly from the group page.
- 2026-12-09 · Removing a friend checks the full balance, including group balances, adjustments, and every currency, and explains which balance blocks removal.
- 2026-12-06 · Load group details and render long group and friend activity histories faster.
- Upgrade to Expo SDK 58, React Native 0.88, and React 19.3. Rebuild development clients and ship a new native binary before publishing updates; SDK 57 binaries cannot load this runtime.
- Preserve input focus and friend-detail return navigation, and keep browser controls clear of device safe areas.
- Remove routine production logs containing user and notification details.
- Correct setup, security, testing, and release guidance for contributors.

[Full changelog](https://github.com/avipansara/vasuli/compare/v1.0.31...v1.0.32)

## [1.0.31] - 2026-11-23

### Highlights

- Preview who owes what before adding an expense. Open the split to choose a payer, select who shares a group expense, or enter a custom allocation.
- Edit an expense with its saved participants and split. Description and date corrections preserve the original allocation.
- Choose a split in a compact iPhone sheet that expands for custom allocations.
- See how many people share a group expense and search for members when changing the split.

### Upgrade notes

No breaking changes or migration required.

[Full changelog](https://github.com/avipansara/vasuli/compare/v1.0.30...v1.0.31)

## 2026-11-14

- Remove the leftover segmented indicator behind the friend activity filter pills and configure the Android splash screen icon and handoff to match iOS.
- Link existing friend profiles reliably when signing in with Apple using a shared email address.
- Allow old and new app versions to receive expense notifications during rollout. Deploy both push functions, configure the worker, and enable server delivery before releasing the new app.

## 2026-11-13

- Update help guidance for expenses, invitations, account deletion, and data privacy.

- Send feedback in the app with an optional screenshot and reply address; maintainers receive the message by email. Apply the feedback migration, deploy both feedback functions, configure the retry scheduler and rebuild native apps to enable it.

- Make it easier to report a problem, suggest an idea, or ask for help by email, with a visible support address if the email app cannot open.
- Correct the support email address in sign-in messages. Deploy the send-otp function to update those emails.

- Prevent the animated startup intro from replaying when navigation remounts the app layout.
- Secure recurring-expense scheduling and track recurring notification delivery. Apply the recurring scheduler migration, deploy the worker, and update its scheduled job.
- Send queued expense and payment notifications promptly while keeping scheduled retries. Configure the immediate wake-up URL when deploying the push worker.

## 2026-11-12

- Notify the other person when a settlement is deleted, and retry expense and payment notifications from the server. Apply the outbox migration, deploy the worker, and enable server delivery before the app release.
- Notify the other person when a friend or group payment is recorded.
- Improve push notification diagnostics and remove invalid device tokens. Apply the receipt migration, deploy both push functions, and schedule the receipt worker to enable the checks.
- Prevent a spurious “Group not found” alert while deleting a group.
- Make the group and friend “Settle Up” buttons available to screen readers.
- Make settlement deletion easier to reveal with a swipe.

## [1.0.29] - 2026-11-07

### Highlights

- Sign in or create an account with Apple on iOS, including with Hide My Email. Apple relay addresses stay hidden in friend and group screens.
- Invite people who haven't joined Vasuli by sharing a link. Vasuli no longer sends referral emails to those addresses from the app.

### Upgrade notes

This release requires a new iOS binary and the Apple sign-in capability on the production provisioning profile. The Apple provider must be enabled in Supabase. See the [setup guide](docs/sign-in-with-apple.md). No database migration is needed for these changes.

[Full changelog](https://github.com/avipansara/vasuli/compare/v1.0.28...v1.0.29)

## [1.0.28] - 2026-10-01

### Highlights

- Add weekly and monthly recurring expenses, with schedule review, future edits, pause/resume, stop, and missed-date management (#44).
- Show stamped receipts after friend and group settlements, including remaining balances for partial payments and reduced-motion support (#45).
- Improve friend QR scanning with duplicate-scan protection, camera permission recovery, clearer QR borders, and direct navigation for existing friends (#46).
- Apply preferred-currency changes immediately across balances, expenses, and settlement flows.
- Preserve expense calendar dates across time zones and improve settlement cancellation amount handling.

### Upgrade notes

A new native binary is required for the Expo SDK 57 dependency updates and iOS 27 scene support.

Recurring expenses require applying the seven recurring-expense database migrations, deploying `process-recurring-expenses`, and configuring the trusted Cron/Vault scheduler separately in production. The tag workflow only promotes `supabase/pending_migrations`; it does not apply the recurring migrations already stored in `supabase/migrations` or deploy the scheduler. See [scheduler setup](https://github.com/avipansara/vasuli/blob/v1.0.28/docs/recurring-expense-scheduler.md).

The production workflow builds and auto-submits Android to the internal track and iOS to App Store Connect. It requires GitHub Actions secrets `EXPO_TOKEN`, `SUPABASE_ACCESS_TOKEN`, and `SUPABASE_PROD_PROJECT_ID`.

[Full changelog](https://github.com/avipansara/vasuli/compare/v1.0.27...v1.0.28)

## Earlier changes

- Added friend and group expense tracking, including expenses paid by another participant, flexible splits, and searchable activity.
- Added direct and group settlement flows with partial payments, settlement history, and reversals.
- Added shareable friend invite links and QR codes, plus friend requests and notifications.
- Added CSV export for group expenses and in-app prompts for store updates.
- Preserved expense and group history after deletion, and improved balance consistency across screens.
- Added privacy controls for product analytics and server-side analytics deletion when an account is removed.

Detailed development notes before this cleanup are available in [Git history](https://github.com/avipansara/vasuli/blob/fbd5788/CHANGELOG.md).
