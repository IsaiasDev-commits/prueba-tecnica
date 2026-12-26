# ADR 0003: Token de acceso en memoria y token de refresco rotatorio en cookie (D-2)

- **Estado:** aceptada (D-2 aprobada en la fase 1)
- **Fase:** 4 (hallazgo S1)

## Contexto

El JWT duraba 8 h y se guardaba en `localStorage`. Cualquier script inyectado (XSS) podía leerlo y usarlo desde otra
máquina durante toda su vida útil. La sesión ya se validaba en la base de datos en cada petición
(`UserSessions.Active`), así que el problema no era la revocación sino la exposición del token.

## Decisión

1. **Token de acceso de 15 min** (`Jwt:ExpirationMinutes`), solo en memoria del frontend.
2. **Token de refresco** de 256 bits en la cookie `ic_refresh` con los atributos `HttpOnly`, `Secure`,
   `SameSite=Strict` y `Path=/api/auth`. En la base de datos solo se guarda su SHA-256 (tabla `refreshtoken`, una
   fila por emisión, ligada a `usersession`).
3. **Rotación en cada uso** (`POST /api/auth/refresh`). El consumo es atómico porque `UsedAt` es token de
   concurrencia, igual que en la recuperación de contraseña. La rotación no extiende la sesión: el límite absoluto
   sigue siendo de 8 h desde el login.
4. **Detección de reutilización:** si se presenta un token ya consumido, se cierra la sesión, lo que deja sin
   servicio tanto el token legítimo como su copia, y se registra `auth.refresh_token_reused` en la auditoría.
5. **CSRF:** `SameSite=Strict` impide que otro sitio envíe la cookie. Como defensa adicional, la renovación exige que
   el `Origin`, si viene, figure en `Cors:Origins`. La cookie no viaja con el resto de la API (`Path`), y los demás
   endpoints se autentican con la cabecera `Authorization`, que un sitio ajeno no puede añadir.
6. **Frontend:**
   - Restaura la sesión al arrancar con `provideAppInitializer`.
   - Renueva antes de que el token caduque y reintenta una sola vez tras un 401.
   - Las peticiones simultáneas comparten una única renovación.
   - Las pestañas se serializan con Web Locks, así cada una presenta la cookie ya rotada por la anterior y no se
     dispara la detección de reutilización.

## Alternativas descartadas

- **Mantener `localStorage`:** no resuelve S1.
- **Sesión solo por cookie (sin JWT):** exige protección CSRF en todos los endpoints de escritura y cambiar la
  autenticación de la API, Postman y los scripts. Los clientes que no son navegadores perderían el `Bearer`.
- **Ventana de gracia para la reutilización** en lugar de Web Locks: deja abierta una ventana en la que el token
  robado sigue sirviendo.

## Consecuencias

- **Cambio incompatible:** un cliente que solo use `/login` tiene sesión durante 15 min. Postman guarda la cookie y
  puede llamar a `/refresh`.
- Un XSS todavía puede hacer peticiones mientras la página está abierta, pero ya no puede llevarse un token de
  larga duración.
- En HTTP fuera de `localhost` la cookie `Secure` no se guarda: hace falta HTTPS, o
  `Auth__RefreshCookie__Secure=false` (no recomendado).
- Los tokens consumidos y caducados se acumulan en `refreshtoken` (unas 32 filas por usuario y día). Su limpieza
  queda para el mantenimiento programado de la fase 10.
- Evidencia:
  - `RefreshTokenTests`: 8 pruebas, que cubren la cookie, la rotación, la reutilización, el logout, el origen ajeno
    y la concurrencia.
  - `auth-session.spec.ts`: 7 pruebas.
  - `docs/evidence/phase4/d2-browser/`: Chrome contra la API real, con una prueba negativa sin Web Locks.
