# Fase 12: auditoría de preparación para producción

| Archivo | Qué registra |
|---|---|
| `gitleaks-history.json` | `gitleaks git --redact` sobre los 138 commits de todas las ramas (2026-12-25). Valores ocultos; sin los campos de autor, que ya figuran en el historial |
| `lighthouse-login-before.json` | Lighthouse (rendimiento, mediana de 5) de `/auth/login` con `inlineCritical` activo y sin CSP |
| `lighthouse-login-after.json` | Lo mismo con `inlineCritical: false` y la CSP estricta |
| `test-all-output.txt`, `test-all-summary.json` | Ejecución completa final: 15/15 pasos |
| `legacy-reset-link-logs.txt` | Log de nginx con un enlace antiguo `?token=`, antes y después de `log_format auth_safe` |
| `rowversion-negative-control.txt` | Control negativo de `RowVersionConflictTests` |

## Recuento de commits

Los documentos citan dos cifras porque miden cosas distintas. «Commits sobre `v1.0-evaluacion`» cuenta los de la
rama `feat/internetcash-v2-mvp` posteriores a la etiqueta (`git rev-list --count v1.0-evaluacion..HEAD`). gitleaks
analiza todas las ramas, que suman además los 2 commits de la versión 1 en `main`. Al ejecutarlo había 136 + 2 = 138.
El informe final cuenta 143 + 2 = 145 tras el último commit.

## Coincidencias de gitleaks

Las 4 son de la regla `generic-api-key` y ninguna es un secreto real:

| Archivo | Commit | Qué es |
|---|---|---|
| `.env.example`, línea 5 | `6e8769d` | Clave JWT de ejemplo (`cambie-esta-clave…`). Está en `DevelopmentCredentials.JwtKeys`: la API no arranca con ella fuera de Development |
| `Backend/tests/.../UserImportTests.cs`, línea 95 | `ce0683b` | Contraseña que la prueba fija para un usuario invitado en una base efímera |
| `docs/evidence/phase4/openapi-check.txt` y `phase5/…`, línea 1 | `d0173d5`, `5e98500` | Encabezado del informe de comparación de OpenAPI: la regla confunde «v1.0-evaluacion» con una clave |

Ningún commit contiene un `.env` real, claves privadas ni certificados. No hay que rotar ningún secreto.

## Dependencias (2026-12-25)

- NuGet: `dotnet list package --vulnerable --include-transitive` sin paquetes vulnerables en los 4 proyectos ni en
  las pruebas.
- npm, dependencias de producción: 0 avisos en `Frontend/` y `e2e/`.
- npm, herramientas de desarrollo del frontend: 18 avisos (5 altos), todos de `@angular/build` y `@angular/cli`.
  `npm audit fix` sin `--force` no cambia nada: las correcciones exigen Angular 22. Riesgo aceptado en
  `docs/SECURITY.md`.
