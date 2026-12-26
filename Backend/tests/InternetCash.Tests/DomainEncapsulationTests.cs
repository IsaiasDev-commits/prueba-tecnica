using InternetCash.Application.Abstractions;
using InternetCash.Domain.Entities;
using Mono.Cecil;
using Mono.Cecil.Cil;

namespace InternetCash.Tests;

/// <summary>
/// Las máquinas de estado de turno, usuario y contrato solo se modifican con los métodos de la entidad
/// (Call/Finish/Cancel…, Approve/Reject/RegisterFailedLogin…, Open/Cancel/ChangePaymentMethod).
/// Se inspecciona el IL de Application: ningún método puede llamar al setter de esas propiedades.
/// Los setters siguen siendo públicos para EF Core, la siembra y las pruebas (ver docs/REFACTOR_PLAN.md, fase 3).
/// </summary>
public class DomainEncapsulationTests
{
    private static readonly Dictionary<Type, string[]> Guarded = new()
    {
        [typeof(Turn)] = [nameof(Turn.StatusId), nameof(Turn.UserCashierId), nameof(Turn.CalledAt), nameof(Turn.AttendedAt), nameof(Turn.CashId)],
        [typeof(User)] = [nameof(User.StatusId), nameof(User.FailedAttempts), nameof(User.UserApproval), nameof(User.DateApproval), nameof(User.LastLogin)],
        [typeof(Contract)] = [nameof(Contract.StatusId), nameof(Contract.EndDate), nameof(Contract.MethodPaymentId)],
    };

    internal static IReadOnlyList<string> FindStateSetterCalls(string assemblyPath)
    {
        var guardedSetters = Guarded.SelectMany(g => g.Value.Select(p => $"{g.Key.FullName}::set_{p}")).ToHashSet();
        using var module = ModuleDefinition.ReadModule(assemblyPath);
        return module.GetTypes()
            .SelectMany(t => t.Methods.Where(m => m.HasBody).Select(m => (Type: t, Method: m)))
            .SelectMany(x => x.Method.Body.Instructions
                .Where(i => (i.OpCode == OpCodes.Call || i.OpCode == OpCodes.Callvirt) && i.Operand is MethodReference)
                .Select(i => (MethodReference)i.Operand)
                .Where(r => guardedSetters.Contains($"{r.DeclaringType.FullName}::{r.Name}"))
                .Select(r => $"{x.Type.FullName}.{x.Method.Name} → {r.DeclaringType.Name}.{r.Name}"))
            .Distinct()
            .ToList();
    }

    [Fact]
    public void Application_changes_entity_state_only_through_domain_methods()
    {
        var offenders = FindStateSetterCalls(typeof(IAppDbContext).Assembly.Location);
        Assert.True(offenders.Count == 0, "Asignación directa de estado fuera del dominio: " + string.Join("; ", offenders));
    }

    [Fact]
    public void The_rule_detects_direct_assignments()
    {
        // Control negativo: este mismo ensamblado de pruebas sí asigna estados directamente (en sus datos de prueba).
        var offenders = FindStateSetterCalls(typeof(DomainEncapsulationTests).Assembly.Location);
        Assert.Contains(offenders, o => o.Contains("User.set_StatusId"));
    }
}
