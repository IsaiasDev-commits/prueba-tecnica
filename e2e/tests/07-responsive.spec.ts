import { ADMIN, PASS, type World, loadWorld } from '../support/env';
import { App, expect, test } from '../support/app';

let world: World;
test.beforeAll(() => { world = loadWorld(); });

const VIEWPORTS = [[1920, 1080], [1366, 768], [1024, 768], [768, 1024], [390, 844]] as const;

/**
 * Todas las pantallas del menú de cada rol en cinco anchos, sin desplazamiento horizontal ni errores. Una sesión por
 * rol: se cambia el tamaño de la ventana y se vuelve a cargar cada pantalla.
 */
for (const role of ['admin', 'manager', 'cashier'] as const) {
  test(`${role}: sus pantallas en ${VIEWPORTS.length} anchos sin desplazamiento horizontal`, async ({ browser }) => {
    const a = await App.open(browser);
    try {
      const [user, pass] = role === 'admin' ? [ADMIN.username, ADMIN.password]
        : role === 'manager' ? [world.manager, PASS] : [world.cashier1, PASS];
      await a.login(user, pass);
      const routes = (await a.menuRoutes()) as string[];
      const overflowing: string[] = [];
      for (const [width, height] of VIEWPORTS) {
        await a.page.setViewportSize({ width, height });
        for (const route of routes) {
          // Navegación interna del router (sin recargar la aplicación ni renovar la sesión en cada pantalla).
          await a.page.evaluate(r => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, route);
          await a.page.waitForURL(u => u.pathname === route);
          await a.page.waitForLoadState('networkidle');
          await expect(a.page.locator('h1')).toBeVisible();
          const { scroll, inner } = await a.page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
          if (scroll > inner + 1) overflowing.push(`${width}×${height} ${route} (${scroll}px)`);
        }
      }
      test.info().annotations.push({ type: 'comprobaciones', description: `${routes.length} pantallas × ${VIEWPORTS.length} anchos` });
      expect(overflowing).toEqual([]);
      expect(a.jsErrors).toEqual([]);
      expect(a.unexpectedHttp()).toEqual([]);
    } finally {
      await a.page.context().close();
    }
  });
}
