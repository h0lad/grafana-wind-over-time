import { expect, test } from '@playwright/test';

for (const mapping of ['steps', 'gradient']) {
  test(`${mapping}: physical speed colors remain stable across units and selected ranges`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1300 });
    await page.route(/\/dashboards\/(?:uid\/)?wind-over-time-example(?:\/dto)?(?:[?].*)?$/, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const options = {
        colourScale: 'speedStops',
        speedColorInterpolation: mapping,
        speedColors: [
          { from: 0, color: '#000000' },
          { from: 10, color: '#ffffff' },
        ],
      };
      if (body.spec?.elements) {
        Object.values(body.spec.elements).forEach((element) => {
          const panel = element as { spec: { vizConfig: { spec: { options: object } } } };
          panel.spec.vizConfig.spec.options = { ...panel.spec.vizConfig.spec.options, ...options };
        });
      } else {
        (body.dashboard ?? body.spec).panels.forEach((panel: { options: object }) => {
          panel.options = { ...panel.options, ...options };
        });
      }
      await route.fulfill({ response, json: body });
    });
    await page.goto('/d/wind-over-time-example?kiosk');
    const panel = page.getByTestId('wind-history-panel').first();
    const chart = panel.getByTestId('wind-history-plot');
    await expect(chart).toBeVisible();
    await expect(chart.locator('desc')).toContainText(`Mapping: ${mapping}`);
    const points = () =>
      chart.locator('circle[fill]:not([fill="none"])').evaluateAll((nodes) =>
        nodes.map((node) => ({
          fill: node.getAttribute('fill'),
          x: node.getAttribute('cx'),
          y: node.getAttribute('cy'),
        }))
      );
    const before = await points();
    await panel.getByLabel('Display speed unit').selectOption('km/h');
    await expect(chart).toContainText('Speed (km/h)');
    expect(await points()).toEqual(before);
    const stops = await chart
      .locator('linearGradient stop')
      .evaluateAll((nodes) =>
        nodes.map((node) => ({ offset: node.getAttribute('offset'), color: node.getAttribute('stop-color') }))
      );
    expect(stops[0].color).toBe('#000000');
    expect(stops.at(-1)!.color).toBe('#ffffff');
    if (mapping === 'steps') {
      expect(stops).toHaveLength(4);
      expect(stops[1].offset).toBe(stops[2].offset);
      expect(new Set(before.map((point) => point.fill))).toEqual(new Set(['#000000', '#ffffff']));
    } else {
      expect(stops).toHaveLength(256);
      expect(new Set(before.map((point) => point.fill)).size).toBeGreaterThan(10);
    }
  });
}

test('edits the same speed-color presets and limits as Windrose', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1300 });
  await page.goto('/d/wind-over-time-example?kiosk');
  await page.getByTestId('wind-history-panel').first().getByLabel('Speed color scale').selectOption('speedStops');
  const url = new URL(page.url());
  url.searchParams.delete('kiosk');
  url.searchParams.set('editPanel', '1');
  await page.goto(url.toString());
  const group = page.getByRole('button', {
    name: /Expand Legend & colors category|Expand Legend &amp; colors category/,
  });
  if (await group.isVisible()) {
    await group.click();
  }
  const field = page.locator(
    '[data-testid="data-testid Legend & colors Colors field property editor"], [aria-label="Legend & colors Colors field property editor"]'
  );
  await field.getByRole('combobox').click();
  await page.getByText('Speed colors', { exact: true }).last().click();
  const control = page.getByTestId('speed-colors-editor');
  await expect(control.getByTestId('speed-color-stop')).toHaveCount(13);
  await control.getByLabel('Color limit unit').selectOption('bft');
  await expect(control.getByLabel('Lower speed limit 9')).toHaveValue('8');
  await control.getByLabel('Color limit unit').selectOption('km/h');
  await expect(control.getByLabel('Lower speed limit 9')).toHaveValue('61.92');
  await control.getByLabel('Color preset').selectOption('gale');
  await control.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(control.getByTestId('speed-color-stop')).toHaveCount(5);
  await control.getByLabel('Lower speed limit 3').fill('72');
  await expect(page.getByTestId('wind-history-plot').locator('desc')).toContainText('20:#f89838');
  await control.getByLabel('Color hex 3').fill('#123456');
  await expect(page.getByTestId('wind-history-plot').locator('desc')).toContainText('20:#123456');
  await control.getByLabel('Lower speed limit 3').fill('0');
  await expect(control.getByRole('alert')).toContainText('last valid palette');
  await expect(page.getByTestId('wind-history-plot').locator('desc')).toContainText('20:#123456');
  await page.getByRole('radio', { name: 'Gradient', exact: true }).check();
  await expect(page.getByTestId('wind-history-plot').locator('linearGradient stop')).toHaveCount(256);
});
