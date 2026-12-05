import { test, expect } from '@playwright/test';

test('the first contract sidebar links to the Rust build guide', async ({ page }) => {
  await page.goto('/developers/intelligent-contracts/first-contract');
  const sidebar = page.getByRole('complementary');
  await sidebar.getByRole('link', { name: 'Your First Rust Contract', exact: true }).click();

  await expect(page).toHaveURL(/\/developers\/intelligent-contracts\/first-rust-contract$/);
  const main = page.locator('main');
  await expect(main.getByRole('heading', { name: 'Write Your First Rust Contract' })).toBeVisible();
  await expect(main.locator('pre').filter({ hasText: 'contract_main!(HelloContract)' })).toBeVisible();
  await expect(main.locator('pre').filter({ hasText: 'cargo build --release --target wasm32-wasip1' }))
    .toBeVisible();
});
