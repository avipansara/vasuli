import { test } from '@e2e-dev/mobile';
import { expect } from 'e2e';
import { fixtures, groupCard, openSignedInApp, openTab, replaceText } from './helpers';

test('a group can be created, renamed from the list, and deleted from its detail screen', async ({ app, screen, device }) => {
  const runId = process.env.E2E_RUN_ID;
  if (!runId) throw new Error('Run this mutating flow through the TesterArmy wrapper so its group can be cleaned up.');

  await openSignedInApp(app, screen, device);
  await openTab(screen, 'Groups');

  const groupName = `Detox Group ${runId} TesterArmy ${Date.now()}`;
  await screen.getByLabel('Create Group').tap();
  await screen.getByTestId('create-group-name-input').tap();
  await screen.getByTestId('create-group-name-input').pressSequentially(groupName);
  await screen.getByTestId('create-group-submit-button').tap();

  const group = groupCard(screen, groupName);
  await expect(group).toBeVisible({ timeout: 15_000 });
  // The card is visible before the create-screen transition finishes accepting swipes.
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const box = await group.boundingBox();
  if (box) {
    await screen.swipe({
      from: { x: box.x + box.width * 0.25, y: box.y + box.height / 2 },
      to: { x: box.x + box.width - 20, y: box.y + box.height / 2 },
    });
  } else {
    await group.swipe({ direction: 'left', momentum: 'slow' });
  }
  await screen.getByLabel(`Edit ${groupName}`).tap();

  const renamed = `${groupName} Updated`;
  await expect(screen.getByTestId('edit-group-name-input')).toBeVisible();
  await replaceText(screen.getByTestId('edit-group-name-input'), groupName.length, renamed);
  await screen.getByTestId('edit-group-save-button').tap();
  await expect(groupCard(screen, renamed)).toBeVisible({ timeout: 15_000 });
  // The list also appears before the edit-screen transition accepts taps.
  await new Promise((resolve) => setTimeout(resolve, 3000));
  await groupCard(screen, renamed).tap();

  await screen.getByTestId('delete-group-button').tap();
  await expect(screen.getByText('Delete Group')).toBeVisible();
  await screen.getByRole('button', /^delete$/i).tap();
  await expect(screen.getByLabel(`Restore ${renamed}`)).toBeVisible({ timeout: 15_000 });
});

test('a group with an outstanding balance cannot be deleted', async ({ app, screen, device }) => {
  const testKey = 'tester-army-group-delete-blocked';
  const fixture = await fixtures.seedOutstandingGroup({ testKey });
  try {
    await openSignedInApp(app, screen, device);
    await openTab(screen, 'Groups');
    await groupCard(screen, fixture.groupName!).tap();
    await expect(screen.getByLabel(new RegExp(fixture.friendName!)).first()).toBeVisible();

    // Delete waits for the server pair totals; until they load it shows a
    // "Checking Balances" alert instead, so retry until the real answer.
    const deleteButton = screen.getByTestId('delete-group-button');
    await expect.poll(async () => {
      await deleteButton.tap();
      if (await screen.getByText('Settle Group First').isVisible()) return 'blocked';
      if (await screen.getByText('Delete Group').isVisible()) return 'confirm';
      const ok = screen.getByRole('button', 'OK');
      if (await ok.isVisible()) await ok.tap();
      return 'loading';
    }, { timeout: 20_000 }).toBe('blocked');

    await screen.getByRole('button', 'OK').tap();
    await expect(deleteButton).toBeVisible();
    await expect(screen.getByText(fixture.groupName!).first()).toBeVisible();
  } finally {
    await fixtures.purgeFixtureRun({ testKey });
  }
});
