import { defineConfig, devices } from '@playwright/test';
import { BUSINESS_TZ, WEB, guardSharedEnvironment } from './support/env';

guardSharedEnvironment();

/**
 * Un recorrido integrado de los tres perfiles sobre una instalación limpia: cada proyecto depende del anterior porque
 * usa lo que este creó (usuarios, caja, servicios, turnos, pagos). Dentro de cada archivo los pasos van en serie.
 *
 *   docker compose -p icash-e2e --env-file audit/final.env up -d --build
 *   cd e2e && npm ci && npx playwright test
 */
const chain = ['auth', 'admin', 'manager', 'cashier', 'reports', 'account', 'responsive'] as const;

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  // Sin reintentos: un fallo intermitente es un hallazgo, no ruido que ocultar.
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/html', open: 'never' }],
    ['json', { outputFile: 'reports/results.json' }],
  ],
  use: {
    baseURL: WEB,
    channel: 'chrome',
    locale: 'es-EC',
    timezoneId: BUSINESS_TZ, // el navegador de CI está en UTC; los usuarios están en Ecuador
    viewport: { width: 1366, height: 768 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: chain.map((name, i) => ({
    name,
    testMatch: new RegExp(`\\d{2}-${name}\\.spec\\.ts$`),
    dependencies: i === 0 ? [] : [chain[i - 1]],
    use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1366, height: 768 }, timezoneId: BUSINESS_TZ },
  })),
});
