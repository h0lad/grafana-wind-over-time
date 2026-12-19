import { expect, test } from '@playwright/test';

test('Grafana is ready', async ({ request }) => {
  await expect
    .poll(
      async () => {
        try {
          const response = await request.get('/api/health', { timeout: 2000 });
          return response.ok() && (await response.json()).database === 'ok';
        } catch {
          return false;
        }
      },
      { timeout: 60000, intervals: [250, 500, 1000], message: 'Waiting for Grafana and its database' }
    )
    .toBe(true);
});
