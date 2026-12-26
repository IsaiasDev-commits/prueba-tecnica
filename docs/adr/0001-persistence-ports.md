# ADR 0001 — Application usa EF Core, pero no su proveedor ni sus transacciones

- **Estado:** aceptada (decisión D-1 de `docs/REFACTOR_PLAN.md`)
- **Fase:** 3

## Contexto

`IAppDbContext` exponía `DatabaseFacade` y los servicios abrían transacciones con
`_db.Database.BeginTransactionAsync`; `CashOperation` guardaba un `IDbContextTransaction`. Las violaciones de índice
único se detectaban buscando «UNIQUE» o «duplicate» en el texto del mensaje del proveedor (hallazgo E8), que depende
del idioma y la versión de SQL Server.

## Opciones

1. **Mantener `DbSet` en Application y sacar a puertos solo lo que es del proveedor** (transacciones y errores).
2. Repositorios por agregado y especificaciones, sin EF en Application.

## Decisión

Opción 1.

- `IAppDbContext.BeginTransactionAsync()` devuelve un `IAppTransaction` propio (adaptador `EfTransaction` en
  Infrastructure).
- `AppDbContext.SaveChangesAsync` traduce `SqlException` 2601/2627 a `UniqueConstraintViolationException`, definida en
  `Application/Abstractions`; `SaveUniqueAsync` la convierte en `ConflictException` (409). Los números viven en
  `SqlServerErrors`, compartido con `StoredProcedures`.
- Application deja de referenciar `Microsoft.EntityFrameworkCore.Relational`.
- `ArchitectureTests` impide volver atrás: Application no puede depender de `Microsoft.Data.SqlClient`,
  `Microsoft.EntityFrameworkCore.SqlServer`, `…Storage` ni `…Infrastructure` (prueba negativa en
  `docs/evidence/phase3/architecture-negative-test.txt`).

## Consecuencias

- `DbSet<T>` ya es repositorio y unidad de trabajo; envolverlo en repositorios genéricos duplicaría la API de LINQ sin
  aportar aislamiento real (las consultas seguirían siendo de EF) y obligaría a reescribir las 76 pruebas existentes.
- Application sigue acoplada a EF Core como librería de consultas. Cambiar de ORM exigiría tocar los servicios; cambiar
  de proveedor de base de datos, solo Infrastructure.
- La ruta 409 por unicidad no la ejercita EF InMemory: se cubrirá con SQL Server real en Testcontainers (D-7).
