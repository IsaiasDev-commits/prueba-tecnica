# ADR 0008: Componentes standalone, fachadas por funcionalidad y un único patrón de estado en la interfaz

- **Estado:** aceptada (D-6 aprobada en la fase 1, opción b; el resto, dentro del alcance aprobado de la fase 7)
- **Fase:** 7 (hallazgos F1, F3, F4, F5, F7, F8 y F9)

## Contexto

Al cerrar la fase 6, el frontend seguía teniendo:

- 9 NgModules y 36 componentes `standalone: false`. `SharedModule` metía todos los componentes compartidos en el
  bundle inicial, aunque solo los use una pantalla (gráficos, carga masiva…).
- `cash-process.component.ts` con 346 líneas: sesión de caja, cola, cliente, seis formularios, refresco periódico y
  llamadas a ocho APIs en una sola clase.
- 52 `subscribe` directos:
  - las operaciones (guardar, eliminar, aprobar…) no tenían rama de error. RxJS 7 relanza ese error como no manejado
    después del aviso del interceptor;
  - algunas usaban señales `busy` que había que reiniciar a mano;
  - tres catálogos de turnos se quedaban vacíos sin avisar si fallaban.
- `valueChanges` e `interval` sin ligar al ciclo de vida del componente.
- `api.services.ts` con 13 clientes HTTP, y `core.services.ts` mezclando sesión, avisos y el indicador de carga.

## Decisión

1. **Standalone (D-6) con el schematic oficial** (`ng g @angular/core:standalone`), en commits separados:
   - componentes compartidos, cada funcionalidad y el layout;
   - después, `bootstrapApplication` y la sustitución manual de los módulos de funcionalidad por archivos
     `*.routes.ts` con `loadChildren`;
   - Prettier se desactivó durante la migración para que el diff solo contenga la migración: el código no seguía su
     formato (48 de 78 archivos).
2. **Fachadas con el ciclo de vida de la pantalla**, en lugar de servicios globales con estado:
   - `CashDeskFacade` se provee en `CashProcessComponent` y `CashOperationsFacade` en el bloque de operaciones;
   - cada visita tiene su estado y todas sus suscripciones terminan al salir;
   - la clave de idempotencia de un pago pendiente vive con el bloque de operaciones del cliente atendido, así que no
     pasa a otro cliente;
   - los componentes hijos solo presentan datos y validan formularios.
3. **Un patrón por tipo de flujo:**
   - **Cargas:** `Loadable` / `serverPage()`, con estados de carga, error con reintento y vacío.
   - **Operaciones:** `submission()`. Una a la vez, los botones se deshabilitan mientras dura y el error queda
     manejado (el interceptor muestra el aviso). Los errores de validación del servidor van a los campos con
     `applyServerErrors`.
   - **Flujos del formulario o temporizadores:** `takeUntilDestroyed` o `toSignal`.
4. **Una guarda automática** (`npm run check:arch`), que falla si:
   - un componente supera 250 líneas;
   - aparece un `any`;
   - vuelve un NgModule;
   - un `subscribe` no tiene rama de error ni `takeUntilDestroyed`.
5. **Archivos por responsabilidad:** `core/api/<recurso>.api.ts` y `core/services/{auth,toast,loading}.service.ts`.

## Alternativas descartadas

- **Migrar todo en un único commit o escribir los componentes standalone a mano:** contradice D-6 (migración
  incremental con el schematic) y hace imposible revisar el diff.
- **Un almacén global (NgRx, signal store):** el estado de caja es de una pantalla y una visita. Un almacén global
  añadiría dependencias y obligaría a limpiar el estado a mano al salir.
- **Mantener `SharedModule` como barril de componentes standalone:** seguiría cargando todo en el bundle inicial.
- **Una regla de ESLint para las suscripciones:** el proyecto no tiene ESLint. Añadirlo solo para esta regla es más
  coste que un script de 80 líneas, que se puede sustituir en la fase 10 si se adopta ESLint.

## Consecuencias

- El bundle inicial baja de 797,45 kB a 700,60 kB (de 160,59 a 140,76 kB transferidos). Cada fragmento diferido
  crece entre 0,2 y 7 kB, porque ahora incluye los componentes que usa (`docs/evidence/phase7/bundle-size.txt`).
- `SharedModule` y los módulos de funcionalidad desaparecen (cambio incompatible para quien los importara). Cada
  componente declara sus propias dependencias.
- La migración `standalone-bootstrap` borró la llamada `registerLocaleData(es-EC)` del módulo raíz, de la que
  dependen los pipes de moneda y fecha. Se restauró en `main.ts` y se comprobó en el navegador (`$492.986,00`).
- La guarda es heurística (expresiones regulares sobre el texto). Contra el código de la fase 6 detecta
  78 incumplimientos y contra el actual ninguno, pero no sustituye a una revisión.
