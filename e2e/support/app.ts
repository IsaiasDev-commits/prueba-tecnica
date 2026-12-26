import { test, expect, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { WEB } from './env';

/** Respuesta de la API capturada mientras se ejecuta una acción de la interfaz. */
export interface ApiResult<T = any> { status: number; body: T }

interface HttpProblem { status: number; method: string; url: string }

/**
 * Página de la aplicación con utilidades del recorrido y vigilancia de errores:
 * - fallan los errores de JavaScript, los mensajes de error de consola y las respuestas ≥ 400 no declaradas;
 * - la única respuesta de error esperada siempre es el 401 de `/api/auth/refresh` al cargar sin sesión;
 * - una prueba negativa declara lo que espera con `app.allowHttp(status, /ruta/)`.
 */
export class App {
  readonly jsErrors: string[] = [];
  readonly httpProblems: HttpProblem[] = [];
  private static readonly always = [{ status: 401, path: /\/api\/auth\/refresh$/ }];
  private allowed: { status: number; path: RegExp }[] = [...App.always];

  constructor(readonly page: Page) {
    page.on('pageerror', e => this.jsErrors.push(`pageerror: ${e.message}`));
    page.on('console', m => {
      // «Failed to load resource» no dice la URL: las respuestas de error se vigilan abajo, con su ruta.
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) this.jsErrors.push(m.text());
    });
    page.on('response', r => {
      if (r.status() >= 400) this.httpProblems.push({ status: r.status(), method: r.request().method(), url: new URL(r.url()).pathname });
    });
    // No debe aparecer ningún alert/confirm nativo (XSS): se descarta y se registra.
    page.on('dialog', d => { this.jsErrors.push(`diálogo nativo: ${d.message()}`); void d.dismiss(); });
  }

  allowHttp(status: number, path: RegExp): void { this.allowed.push({ status, path }); }

  /** Cada paso empieza sin errores acumulados ni excepciones declaradas. */
  resetStep(): void {
    this.jsErrors.length = 0;
    this.httpProblems.length = 0;
    this.allowed = [...App.always];
  }

  static async open(browser: Browser, viewport = { width: 1366, height: 768 }): Promise<App> {
    const context = await browser.newContext({ baseURL: WEB, locale: 'es-EC', viewport, acceptDownloads: true, reducedMotion: 'reduce' });
    return new App(await context.newPage());
  }

  unexpectedHttp(): HttpProblem[] {
    return this.httpProblems.filter(p => !this.allowed.some(a => a.status === p.status && a.path.test(p.url)));
  }

  /** Ejecuta la acción y devuelve la respuesta de la API que dispara (método y ruta). */
  async api<T = any>(method: string, path: RegExp, action: () => Promise<unknown>): Promise<ApiResult<T>> {
    const [res] = await Promise.all([
      this.page.waitForResponse(r => r.request().method() === method && path.test(new URL(r.url()).pathname), { timeout: 20_000 }),
      action(),
    ]);
    let body: any = null;
    try { body = await res.json(); } catch { /* sin cuerpo JSON */ }
    return { status: res.status(), body };
  }

  /**
   * Llamada directa a la API con la sesión del navegador. El token vive solo en memoria de la aplicación (D-2): se
   * obtiene renovando con la cookie HttpOnly bajo el mismo Web Lock que usa la aplicación, así no se dispara la
   * detección de reutilización del token de refresco.
   */
  async call<T = any>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
    return this.page.evaluate(async ([m, p, b]) => {
      const token = await navigator.locks.request('ic-auth-refresh', async () =>
        (await (await fetch('/api/auth/refresh', { method: 'POST' })).json()).token as string);
      const r = await fetch(p as string, {
        method: m as string, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: b ? JSON.stringify(b) : undefined,
      });
      const text = await r.text();
      return { status: r.status, body: text ? JSON.parse(text) : null };
    }, [method, path, body] as const);
  }

  async login(username: string, password: string): Promise<void> {
    // Siempre desde cero: la sesión vive en la cookie de refresco (D-2).
    await this.page.context().clearCookies();
    await this.page.goto('/auth/login');
    await this.page.fill('#username', username);
    await this.page.fill('#password', password);
    const r = await this.api('POST', /\/api\/auth\/login$/, () => this.page.click('form button[type=submit]'));
    expect(r.status, `login de ${username}: ${r.body?.message ?? ''}`).toBe(200);
    await this.page.waitForURL(/\/home$/);
    await this.page.locator('a.nav-item').first().waitFor({ state: 'attached' });
  }

  async logout(): Promise<void> {
    await this.page.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await this.page.waitForURL(/\/auth\/login/);
  }

  /** Navega con el menú lateral (como un usuario), no con la barra de direcciones. */
  async go(route: string): Promise<void> {
    await this.page.locator(`a.nav-item[href="${route}"]`).click();
    await this.page.waitForURL(u => u.pathname === route);
    await this.page.waitForLoadState('networkidle');
  }

  menuRoutes(): Promise<(string | null)[]> {
    return this.page.locator('a.nav-item').evaluateAll(els => els.map(e => e.getAttribute('href')));
  }

  menuTitles(): Promise<string[]> {
    return this.page.locator('a.nav-item .nav-label').evaluateAll(els => els.map(e => e.textContent!.trim()));
  }

  /** Elige la opción cuyo texto contiene `text` (Angular usa valores "n: id" con ngValue). */
  async selectByText(selector: string, text: string): Promise<void> {
    const option = this.page.locator(`${selector} option`, { hasText: text }).first();
    await option.waitFor({ state: 'attached' });
    await this.page.selectOption(selector, (await option.getAttribute('value'))!);
  }

  async confirm(button: string): Promise<void> {
    const dialog = this.page.locator('.confirm-dialog');
    await dialog.waitFor();
    await dialog.getByRole('button', { name: button }).click();
  }

  toast(text: string | RegExp) {
    return expect(this.page.locator('.app-toast', { hasText: text }).first()).toBeVisible();
  }

  /** Pulsa y devuelve el archivo descargado (nombre propuesto y contenido). */
  async download(action: () => Promise<unknown>): Promise<{ name: string; bytes: Buffer }> {
    const [dl] = await Promise.all([this.page.waitForEvent('download'), action()]);
    const path = await dl.path();
    return { name: dl.suggestedFilename(), bytes: readFileSync(path) };
  }
}

/**
 * Recorrido en serie con una sola sesión de navegador por archivo (el estado de un paso es el punto de partida del
 * siguiente). Tras cada paso falla si hubo errores de JavaScript o respuestas de error no declaradas, y si el paso
 * falló adjunta una captura. Devuelve el acceso a la `App` del recorrido.
 */
export function journey(): () => App {
  let app: App;
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ browser }) => { app = await App.open(browser); });
  test.beforeEach(() => app.resetStep());
  test.afterEach(async ({}, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach('pantalla', { body: await app.page.screenshot({ fullPage: true }), contentType: 'image/png' });
      return;
    }
    expect(app.jsErrors, 'errores de JavaScript o de consola').toEqual([]);
    expect(app.unexpectedHttp(), 'respuestas HTTP de error no esperadas').toEqual([]);
  });
  test.afterAll(async () => { await app?.page.context().close(); });
  return () => app;
}

export { test, expect };
