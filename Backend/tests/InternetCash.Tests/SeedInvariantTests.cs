using InternetCash.Domain;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Tests;

/// <summary>Las constantes del dominio que referencian datos semilla deben coincidir con lo sembrado (hallazgo A6).</summary>
public class SeedInvariantTests
{
    [Fact]
    public async Task Role_ids_match_the_seeded_roles()
    {
        using var t = new TestContext();
        var roles = await t.Db.Roles.AsNoTracking().ToDictionaryAsync(r => r.RolId, r => r.RolName);
        Assert.Equal(Roles.Admin, roles[Roles.AdminId]);
        Assert.Equal(Roles.Manager, roles[Roles.ManagerId]);
        Assert.Equal(Roles.Cashier, roles[Roles.CashierId]);
    }

    [Fact]
    public async Task Status_constants_exist_in_the_seeded_catalogs()
    {
        using var t = new TestContext();
        var userStatuses = await t.Db.UserStatuses.Select(s => s.StatusId).ToListAsync();
        Assert.Superset(userStatuses.ToHashSet(), new[] { UserStatuses.Active, UserStatuses.Pending, UserStatuses.Inactive, UserStatuses.Blocked }.ToHashSet());
        var turnStatuses = await t.Db.AttentionStatuses.Select(s => s.StatusId).ToListAsync();
        Assert.Superset(turnStatuses.ToHashSet(), new[] { TurnStatuses.Pending, TurnStatuses.InAttention, TurnStatuses.Attended, TurnStatuses.Cancelled }.ToHashSet());
        var contractStatuses = await t.Db.StatusContracts.Select(s => s.StatusId).ToListAsync();
        Assert.Superset(contractStatuses.ToHashSet(), new[] { ContractStatuses.Current, ContractStatuses.Renewal, ContractStatuses.Replaced, ContractStatuses.Cancelled }.ToHashSet());
    }
}
