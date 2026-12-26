using InternetCash.Domain;

namespace InternetCash.Tests;

/// <summary>Catálogo de acciones de auditoría que usa el filtro de la pantalla de auditoría (fase 8).</summary>
public class AuditActionsTests
{
    [Fact]
    public void The_catalog_has_every_action_once_and_in_declaration_order()
    {
        Assert.Equal(AuditActions.All.Count, AuditActions.All.Distinct().Count());
        Assert.Equal([AuditActions.Create, AuditActions.Update, AuditActions.Delete], AuditActions.All.Take(3));
        Assert.Contains(AuditActions.ReceiptIssued, AuditActions.All);
        Assert.Equal(AuditActions.PasswordReset, AuditActions.All[^1]);
    }
}
