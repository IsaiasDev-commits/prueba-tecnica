# ADR 0002 — Comportamiento en las entidades y objetos de valor sin conversores de EF

- **Estado:** aceptada
- **Fase:** 3 (hallazgos A2 y A3)

## Contexto

Las máquinas de estado de turno (`PEN → EAT → ATE/ANU`), usuario (`PEN → ACT/INA`, bloqueo por intentos) y contrato
(`VIG/REN → CAN`) estaban repartidas por los servicios, que asignaban `StatusId`, `FailedAttempts`, `EndDate`… a mano.
El dinero, el correo, la identificación y el código de turno eran `decimal`/`string` validados en varios sitios (el
precio de un servicio y el monto de un pago aplicaban el máximo de forma distinta).

## Decisión

1. **Transiciones como métodos de la entidad:** `Turn.Call/Finish/CancelByCashier/CancelBySupervisor/ReassignTo/
   Delete/ReturnToQueue`, `User.Register/RegisterFailedLogin/ResetPassword/ChangeStatus/Approve/Reject/Delete`,
   `Contract.Open/ChangePaymentMethod/Cancel`. Lanzan las mismas excepciones y mensajes que antes.
2. **Setters públicos, regla verificada:** los setters se mantienen públicos porque los usan EF Core, la siembra y los
   datos de prueba. En su lugar, `DomainEncapsulationTests` inspecciona el IL de Application y falla si un servicio
   asigna directamente esas propiedades de estado (prueba negativa en `docs/evidence/phase3/`).
3. **Objetos de valor** `Money`, `EmailAddress`, `Identification` y `TurnCode` (`readonly record struct`, creación
   validada, igualdad por valor). Las reglas existentes delegan en ellos.
4. **Sin conversores de EF:** las columnas siguen siendo primitivas.

## Alternativas descartadas

- **`private set` + fábricas en todas las entidades:** obliga a reescribir la siembra, las cargas masivas y unas 15
  inicializaciones de pruebas, sin ganancia funcional frente a la regla del punto 2.
- **Conversores de valor de EF:** las búsquedas usan `Identification.Contains(s)` y `Email.Contains(s)`, que EF no
  traduce sobre una propiedad convertida, y esas columnas tienen índices únicos. Los *complex types* de EF evitan lo
  primero, pero cambian el modelo y la instantánea de migraciones sin beneficio para el usuario.

## Consecuencias

- Los servicios quedan como coordinadores (cargar, bloquear, delegar en el dominio, guardar).
- La regla del IL cubre Application, no Infrastructure ni las pruebas (estas sí asignan estados para preparar datos;
  es el control negativo de la propia regla).
- `TurnCode.TryParse` rechaza la secuencia `0000`, que nunca se genera; antes la expresión regular la aceptaba.
- El precio de un servicio se valida ya redondeado, igual que el monto de un pago.
