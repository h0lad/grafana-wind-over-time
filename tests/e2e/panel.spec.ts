import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

for (const theme of ['dark', 'light']) {
  test(`${theme}: all four views render with readable controls and non-overlapping labels`, async ({ page }) => {
    const failures: string[] = [];
    page.on('pageerror', (error) => failures.push(error.message));
    await page.setViewportSize({ width: 1920, height: 1300 });
    await page.goto(`/d/wind-over-time-example?orgId=1&kiosk&theme=${theme}`);
    await expect(page.getByTestId('wind-history-plot')).toHaveCount(4);
    for (const panel of await page.getByTestId('wind-history-panel').all()) {
      await panel.scrollIntoViewIfNeeded();
      const selector = panel.getByLabel('Wind history view');
      const control = await selector.boundingBox();
      expect(control!.height).toBeGreaterThanOrEqual(28);
      await expect(selector.locator('option')).toHaveCount(4);
      const faults = await panel.getByTestId('wind-history-plot').evaluate((svg) => {
        const box = svg.getBoundingClientRect();
        const texts = [...svg.querySelectorAll('text')].map((e) => ({
          box: e.getBoundingClientRect(),
          text: e.textContent,
        }));
        const errors: string[] = [];
        for (let i = 0; i < texts.length; i++) {
          const a = texts[i];
          if (
            a.box.left < box.left - 0.5 ||
            a.box.right > box.right + 0.5 ||
            a.box.top < box.top - 0.5 ||
            a.box.bottom > box.bottom + 0.5
          ) {
            errors.push(`Outside plot: ${a.text}`);
          }
          for (const b of texts.slice(i + 1)) {
            if (
              Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 0.5 &&
              Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 0.5
            ) {
              errors.push(`Overlap: ${a.text} / ${b.text}`);
            }
          }
        }
        if (/NaN|Infinity/.test(svg.innerHTML)) {
          errors.push('Invalid coordinates');
        }
        return errors;
      });
      expect(faults).toEqual([]);
    }
    expect(failures).toEqual([]);
  });
}

test('switches all views within one plugin instance', async ({ page }) => {
  await page.goto('/d-solo/wind-over-time-example?orgId=1&panelId=1');
  const panel = page.getByTestId('wind-history-panel');
  await expect(panel.getByTestId('wind-history-plot')).toHaveAttribute('data-view', 'colour');
  for (const view of ['aligned', 'sectors', 'barbs', 'colour']) {
    await panel.getByLabel('Wind history view').selectOption(view);
    await expect(panel.getByTestId('wind-history-plot')).toHaveAttribute('data-view', view);
  }
});

test('exports descriptive window statistics including undefined mean direction', async ({ page }) => {
  await page.goto('/d/wind-over-time-example?orgId=1&kiosk');
  const panel = page.getByTestId('wind-history-panel').first();
  const event = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download window statistics as CSV' }).click();
  const download = await event;
  const csv = await readFile((await download.path())!, 'utf8');
  expect(csv).toContain('circular_sd_deg');
  expect(csv).toContain('undefined');
  expect(csv).toContain('missing');
  expect(csv).not.toContain('NaN');
});

test('exports vector graphics with scientific metadata and no explanatory bottom text', async ({ page }) => {
  await page.goto('/d/wind-over-time-example?orgId=1&kiosk');
  const panel = page.getByTestId('wind-history-panel').first();
  const event = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download chart as SVG' }).click();
  const download = await event;
  const svg = await readFile((await download.path())!, 'utf8');
  expect(svg).toContain('duration-weighted');
  expect(svg).not.toContain('Hatched: insufficient coverage');
  expect(svg).not.toContain('required support ≥');
});

test('keeps required axis labels legible at a smaller dashboard width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.goto('/d/wind-over-time-example?orgId=1&kiosk');
  const panel = page.getByTestId('wind-history-panel').first();
  await expect(panel.getByTestId('wind-history-plot')).toBeVisible();
  await expect(panel.getByTestId('wind-history-plot')).toContainText('Direction from true north');
  await expect(panel).not.toContainText('Enlarge');
});

test('preserves numerical statistics when the dashboard is resized', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/d/wind-over-time-example?orgId=1&kiosk');
  const panel = page.getByTestId('wind-history-panel').first();
  const before = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download window statistics as CSV' }).click();
  const first = await readFile((await (await before).path())!, 'utf8');
  await page.setViewportSize({ width: 3840, height: 2160 });
  const after = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download window statistics as CSV' }).click();
  const second = await readFile((await (await after).path())!, 'utf8');
  expect(second).toBe(first);
});

test('DWD reported means render without fabricated raw-data spread or a distribution', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 2000 });
  await page.goto('/d/wind-over-time-dwd?orgId=1&kiosk');
  const panels = page.getByTestId('wind-history-panel');
  await expect(panels).toHaveCount(4);
  await expect(panels.nth(0).getByTestId('wind-history-plot')).toContainText('Reported direction');
  await expect(panels.nth(1).getByTestId('wind-history-plot')).toContainText('Reported speed');
  await expect(panels.nth(2)).toContainText('cannot be recovered');
  await expect(panels.nth(3).getByTestId('wind-history-plot')).toHaveAttribute('data-view', 'barbs');
  const event = page.waitForEvent('download');
  await panels.nth(0).getByRole('button', { name: 'Download window statistics as CSV' }).click();
  const content = await readFile((await (await event).path())!, 'utf8');
  expect(content.trim().split('\n')).toHaveLength(1009);
  expect(content).toContain('2024-01-01T00:00:00.000Z');
});

test('selects scientific colour scales and converts speed consistently in labels, tooltips and CSV', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1300 });
  await page.goto('/d/wind-over-time-example?orgId=1&kiosk');
  const panel = page.getByTestId('wind-history-panel').first();
  const chart = panel.getByTestId('wind-history-plot');
  const palette = panel.getByLabel('Speed color scale');
  const unit = panel.getByLabel('Display speed unit');
  await expect(palette.locator('option')).toHaveCount(5);
  const beforeEvent = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download window statistics as CSV' }).click();
  const before = (await readFile((await (await beforeEvent).path())!, 'utf8')).trim().split('\n');
  for (const name of ['viridis', 'magma', 'inferno', 'cividis']) {
    await palette.selectOption(name);
    await expect(chart.locator('desc')).toContainText(`Speed color scale: ${name}`);
    await expect(chart.locator('linearGradient stop')).toHaveCount(256);
  }
  const points = await chart
    .locator('circle')
    .evaluateAll((nodes) =>
      nodes.map((e) => ({ x: e.getAttribute('cx'), y: e.getAttribute('cy'), fill: e.getAttribute('fill') }))
    );
  await unit.selectOption('km/h');
  await expect(chart).toContainText('Speed (km/h)');
  expect(
    await chart
      .locator('circle')
      .evaluateAll((nodes) =>
        nodes.map((e) => ({ x: e.getAttribute('cx'), y: e.getAttribute('cy'), fill: e.getAttribute('fill') }))
      )
  ).toEqual(points);
  expect(await chart.locator('circle title').first().textContent()).toContain('km/h');
  const afterEvent = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download window statistics as CSV' }).click();
  const after = (await readFile((await (await afterEvent).path())!, 'utf8')).trim().split('\n');
  expect(after[0]).toContain('scalar_speed_km/h');
  for (let i = 1; i < before.length; i++) {
    const a = before[i].split(',');
    const b = after[i].split(',');
    if (a[3]) {
      expect(Number(b[3])).toBeCloseTo(Number(a[3]) * 3.6, 10);
    }
    expect([...b.slice(0, 3), ...b.slice(4)]).toEqual([...a.slice(0, 3), ...a.slice(4)]);
  }
});
