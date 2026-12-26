# D-2 en un navegador real (2026-12-12)

`session.mjs` sirve el build de producción (`ng build`) en `http://localhost:4398` y reenvía `/api` a la API real
(.NET 10, perfil Production, SQL Server 2022 temporal). Navegador: Chrome con Playwright.

- `session-results.txt`: 12/12 OK con el código del commit.
- `session-results-without-weblocks.txt`: prueba negativa. Se compiló una variante con `navigator.locks`
  desactivado. Con tres recargas simultáneas de dos pestañas, ambas presentaron la misma cookie, la API detectó la
  reutilización y cerró la sesión (las dos pestañas acabaron en el login). Con Web Locks la sesión se mantiene.
  El código se restauró antes del commit.

Limitaciones:

- La cookie `Secure` funciona en `http://localhost` porque los navegadores lo tratan como contexto seguro. Fuera de
  localhost hace falta HTTPS, o `Auth__RefreshCookie__Secure=false` (no recomendado).
- Navegadores sin Web Locks (anteriores a Chrome 69, Firefox 96 o Safari 15.4) siguen funcionando, pero la recarga
  simultánea de varias pestañas puede cerrar la sesión.
- No se esperó a la caducidad real de 15 minutos en el navegador: la renovación previa y el reintento tras un 401
  están cubiertos por `auth-session.spec.ts`.
