import { expect, test } from '@playwright/test';

const demo = '/codex-dm/demo/ashes-of-veyra/';
test('Studio opens the exact clue from a signed-out demo', async ({ page }) => {
  await page.goto(demo);
  await expect(page).toHaveURL(/ashes-of-veyra\/overview$/);
  await page.reload();
  await expect(
    page.getByText('Next Session', { exact: true }).first(),
  ).toBeVisible();
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.type('Strange Symbol');
  await page.keyboard.press('Enter');
  const record = page.getByTestId('secret-row-secret-clue-strange-symbol');
  await expect(record).toBeFocused();
  await expect(record).toContainText('Strange Symbol');
  await page.goBack();
  await expect(dialog.getByRole('combobox')).toHaveValue('Strange Symbol');
  await expect(dialog.getByRole('option', { selected: true })).toContainText(
    'Strange Symbol',
  );
  await page.keyboard.press('Enter');
  await expect(record).toBeFocused();
  await page.reload();
  await expect(record).toBeFocused();
});

test('Studio closes DM discovery surfaces in Player View', async ({ page }) => {
  await page.goto(demo + 'npcs/npc-captain-serin');
  await page.getByRole('button', { name: 'Preview what players see' }).click();
  await expect(
    page.getByRole('region', { name: 'Player view preview notice' }),
  ).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+n');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /Quick capture|Campaign settings/i }),
  ).toHaveCount(0);
  await expect(page.getByText(/Strange Symbol on Crate/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Exit player view preview' }).click();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toBeVisible();
});
