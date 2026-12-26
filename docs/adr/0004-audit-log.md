# ADR 0004: Auditoría de solo inserción escrita en la misma transacción que el cambio

- **Estado:** aceptada
- **Fase:** 4 (hallazgo S6)

## Contexto

No había registro de quién creó, modificó o eliminó usuarios, cajas, servicios, contratos o pagos, ni de los inicios
de sesión. Las operaciones con bloqueo se hacen con procedimientos almacenados, que EF no ve.

## Decisión

1. **Tabla `auditlog`** con un trigger `INSTEAD OF UPDATE, DELETE` que hace fallar cualquier modificación o borrado.
2. **Captura automática en `AppDbContext.SaveChangesAsync`:**
   - Registra create, update y delete de las entidades administrativas y financieras. El borrado lógico cuenta
     como delete.
   - Usa dos escrituras, porque la segunda necesita las claves generadas, dentro de la transacción del llamador o
     de una propia. Si la auditoría falla, el cambio se deshace (prueba negativa en
     `docs/evidence/phase4/s6-audit.txt`).
3. **Eventos explícitos** donde EF no ve el cambio: procedimientos almacenados y autenticación.
4. **Datos sensibles:** `Password` y `TokenHash` se registran como `"***"` y `RowVersion` se ignora. Los cambios de
   contabilidad de login (intentos, último acceso) no generan `update`, porque ya los cubren los eventos `auth.*`.
5. **Contexto** mediante el puerto `IAuditActor`: usuario, IP (después de `ForwardedHeaders`) e id de correlación.
6. **Consulta** en `GET /api/audit`, solo para administradores, paginada según D-5.

## Alternativas descartadas

- **Interceptor de EF (`SaveChangesInterceptor`):** obtiene el mismo resultado con más indirección. La lógica de
  guardado ya estaba en `AppDbContext`.
- **Temporal tables de SQL Server:** guardan versiones, pero no quién hizo el cambio ni los eventos que no son
  cambios de fila (login, procedimientos almacenados).
- **Escritura asíncrona (cola):** si la aplicación cae entre el cambio y la auditoría, el cambio queda sin
  registrar.

## Consecuencias

- Las operaciones auditadas hacen un `INSERT` más en la misma transacción. En las cargas masivas es un registro por
  fila; la fase 5 lo medirá antes de decidir si se agrupa.
- Un usuario de base de datos con permisos de DDL puede desactivar el trigger. La separación de permisos es parte
  del despliegue (fase 10).
- Sin política de retención por ahora.
