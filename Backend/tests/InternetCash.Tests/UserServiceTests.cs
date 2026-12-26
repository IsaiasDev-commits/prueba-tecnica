using InternetCash.Application.Dtos.Users;
using InternetCash.Application.Services;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Tests;

public class UserServiceTests
{
    private static UserAppService Service(TestContext t) => new(t.Db, t.Current, t.Hasher, t.Clock, t.Sessions);

    [Fact]
    public async Task Admin_creates_active_user()
    {
        using var t = new TestContext();
        var user = await Service(t).CreateAsync(new CreateUserRequest("cajero2030", "Cajero Nuevo", "c30@test.local", "Clave2030X", Roles.CashierId));
        Assert.Equal(UserStatuses.Active, user.StatusId);
        Assert.Equal(t.Admin.UserId, user.UserApproval);
    }

    [Fact]
    public async Task Manager_creates_pending_user_that_admin_approves()
    {
        using var t = new TestContext();
        t.Act(t.Manager, Roles.Manager);
        var user = await Service(t).CreateAsync(new CreateUserRequest("gestor2030", "Gestor Nuevo", "g30@test.local", "Clave2030X", Roles.ManagerId));
        Assert.Equal(UserStatuses.Pending, user.StatusId);
        Assert.Single(await Service(t).PendingAsync());

        t.Act(t.Admin, Roles.Admin);
        var approved = await Service(t).ApproveAsync(user.UserId);
        Assert.Equal(UserStatuses.Active, approved.StatusId);
        Assert.Equal(t.Admin.UserId, approved.UserApproval);
    }

    [Fact]
    public async Task Duplicate_username_is_rejected()
    {
        using var t = new TestContext();
        var ex = await Assert.ThrowsAsync<ValidationException>(() =>
            Service(t).CreateAsync(new CreateUserRequest("cajero2025", "Dup", "dup@test.local", "Clave2030X", Roles.CashierId)));
        Assert.Contains("username", ex.Errors.Keys);
    }

    [Fact]
    public async Task Cannot_create_admin_users()
    {
        using var t = new TestContext();
        var ex = await Assert.ThrowsAsync<ValidationException>(() =>
            Service(t).CreateAsync(new CreateUserRequest("admin2030", "Otro admin", "a30@test.local", "Clave2030X", Roles.AdminId)));
        Assert.Contains("rolId", ex.Errors.Keys);
    }

    [Fact]
    public async Task Logical_delete_hides_user_and_releases_cash()
    {
        using var t = new TestContext();
        t.Db.Cashes.Add(new Cash { CashId = 1, CashDescription = "Caja", Active = true });
        t.Db.UserCashes.Add(new UserCash { CashId = 1, UserId = t.Cashier.UserId, AssignedBy = t.Admin.UserId });
        await t.Db.SaveChangesAsync();

        await Service(t).DeleteAsync(t.Cashier.UserId);

        Assert.False(await t.Db.Users.AnyAsync(u => u.UserId == t.Cashier.UserId));
        Assert.True(await t.Db.Users.IgnoreQueryFilters().AnyAsync(u => u.UserId == t.Cashier.UserId && u.IsDeleted));
        Assert.False(await t.Db.UserCashes.AnyAsync());
    }
}
