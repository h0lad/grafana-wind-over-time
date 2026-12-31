import { expect, test } from '@playwright/test';

const sizes = [
  { name: 'tiny', width: 320, height: 240, ratio: 1 },
  { name: 'mobile', width: 390, height: 844, ratio: 2 },
  { name: 'compact', width: 768, height: 600, ratio: 1 },
  { name: 'laptop', width: 1280, height: 800, ratio: 1 },
  { name: 'desktop', width: 1920, height: 1080, ratio: 1 },
  { name: 'wide', width: 2560, height: 720, ratio: 1 },
  { name: 'tall', width: 1024, height: 2160, ratio: 1 },
  { name: '4K', width: 3840, height: 2160, ratio: 1 },
  { name: 'HiDPI', width: 1920, height: 1080, ratio: 2 },
];
const faults = [
  'baseline',
  'dropout',
  'nulls',
  'bad-directions',
  'high-wind',
  'reverse',
  'duplicates',
  'conflict',
  'clock-unit',
  'balanced',
  'calm',
  'bad-field',
] as const;
interface WireFrame {
  schema: { fields: Array<{ name: string; type: string }> };
  data: { values: Array<Array<number | null>> };
}

function inject(frame: WireFrame, fault: (typeof faults)[number]) {
  const t = frame.data.values[0];
  const s = frame.data.values[1];
  const d = frame.data.values[2];
  if (!t || !s || !d) {
    return;
  }
  if (fault === 'dropout') {
    frame.data.values = frame.data.values.map((v) => v.filter((_, i) => i % 200 > 80));
  }
  if (fault === 'nulls') {
    s.fill(null);
    d.fill(null);
  }
  if (fault === 'bad-directions') {
    d.fill(-999);
  }
  if (fault === 'high-wind') {
    for (let i = 100; i < 500; i++) {
      s[i] = 180;
    }
  }
  if (fault === 'reverse') {
    frame.data.values.forEach((v) => v.reverse());
  }
  if (fault === 'duplicates') {
    frame.data.values.forEach((v) => v.push(v[0]));
  }
  if (fault === 'conflict') {
    t[1] = t[0];
    s[1] = Number(s[0]) + 1;
  }
  if (fault === 'clock-unit') {
    frame.data.values[0] = t.map((v) => Number(v) / 1000);
  }
  if (fault === 'balanced') {
    frame.data.values[2] = d.map((_, i) => (i % 2 ? 180 : 0));
  }
  if (fault === 'calm') {
    s.fill(0);
  }
  if (fault === 'bad-field') {
    frame.schema.fields[2].type = 'string';
  }
}

test.describe.configure({ mode: 'parallel' });
for (const size of sizes) {
  test.describe(`scaling ${size.name} ${size.width}×${size.height} @${size.ratio}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.ratio });
    for (const theme of ['dark', 'light']) {
      for (const fault of faults) {
        test(`${theme} / ${fault} / all four views`, async ({ page }) => {
          const failures: string[] = [];
          page.on('pageerror', (e) => failures.push(e.message));
          await page.route('**/api/ds/query*', async (route) => {
            const response = await route.fetch();
            const body = (await response.json()) as { results: Record<string, { frames?: WireFrame[] }> };
            for (const result of Object.values(body.results)) {
              for (const frame of result.frames ?? []) {
                inject(frame, fault);
              }
            }
            await route.fulfill({ response, json: body });
          });
          for (let panelId = 1; panelId <= 4; panelId++) {
            await page.goto(`/d-solo/wind-over-time-example?orgId=1&panelId=${panelId}&theme=${theme}`);
            const panel = page.getByTestId('wind-history-panel');
            await expect(panel).toBeVisible();
            if (fault === 'conflict' || fault === 'bad-field') {
              await expect(panel).toHaveAttribute('role', 'alert');
              continue;
            }
            if (fault === 'nulls' || fault === 'clock-unit') {
              await expect(panel).toHaveAttribute('role', 'status');
              await expect(panel).toHaveText('No usable wind data in the selected time range.');
              continue;
            }
            const svg = panel.getByTestId('wind-history-plot');
            if ((await svg.count()) === 0) {
              await expect(panel).toContainText('Enlarge');
              continue;
            }
            const problems = await svg.evaluate((element) => {
              const root = element.getBoundingClientRect();
              const texts = [...element.querySelectorAll('text')].map((e) => ({
                label: e.textContent,
                rect: e.getBoundingClientRect(),
              }));
              const problems: string[] = [];
              for (let i = 0; i < texts.length; i++) {
                const a = texts[i];
                if (
                  a.rect.left < root.left - 0.5 ||
                  a.rect.right > root.right + 0.5 ||
                  a.rect.top < root.top - 0.5 ||
                  a.rect.bottom > root.bottom + 0.5
                ) {
                  problems.push(`Clipped: ${a.label}`);
                }
                for (const b of texts.slice(i + 1)) {
                  if (
                    Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left) > 0.5 &&
                    Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top) > 0.5
                  ) {
                    problems.push(`Overlap: ${a.label} / ${b.label}`);
                  }
                }
              }
              if (/NaN|Infinity/.test(element.innerHTML)) {
                problems.push('Non-finite SVG');
              }
              return problems;
            });
            expect(problems).toEqual([]);
            const selector = panel.getByLabel('Wind history view');
            expect((await selector.boundingBox())!.height).toBeGreaterThanOrEqual(28);
          }
          expect(failures).toEqual([]);
        });
      }
    }
  });
}

for (const size of sizes) {
  test.describe(`DWD scaling ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.ratio });
    for (const theme of ['dark', 'light']) {
      test(`${theme}: reported observations retain their meaning at every size`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        for (let panelId = 1; panelId <= 4; panelId++) {
          await page.goto(`/d-solo/wind-over-time-dwd?orgId=1&panelId=${panelId}&theme=${theme}`);
          const panel = page.getByTestId('wind-history-panel');
          await expect(panel).toBeVisible();
          const svg = panel.getByTestId('wind-history-plot');
          if (await svg.count()) {
            await expect(svg).not.toContainText('circular SD');
            const malformed = await svg.evaluate((e) => /NaN|Infinity/.test(e.innerHTML));
            expect(malformed).toBe(false);
          } else {
            await expect(panel).toContainText(/Enlarge|cannot be recovered/);
          }
        }
        expect(errors).toEqual([]);
      });
    }
  });
}
