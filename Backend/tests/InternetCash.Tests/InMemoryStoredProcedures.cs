using InternetCash.Application.Abstractions;
using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace InternetCash.Tests;

/// <summary>
/// Doble de los stored procedures para el proveedor InMemory: replica la lógica de los SP
/// (la versión real se ejecuta en SQL Server y se valida con Postman/Newman).
/// </summary>
public class InMemoryStoredProcedures : IStoredProcedures
{
    private readonly AppDbContext _db;

    public InMemoryStoredProcedures(AppDbContext db) => _db = db;

    public async Task AssignUserToCashAsync(int cashId, int userId, int assignedBy, CancellationToken ct = default)
    {
        if (await _db.UserCashes.CountAsync(u => u.CashId == cashId, ct) >= SecurityPolicy.MaxUsersPerCash)
            throw new Domain.Exceptions.ConflictException("La caja ya tiene asignado el máximo de 2 cajeros.");
        _db.UserCashes.Add(new UserCash { CashId = cashId, UserId = userId, AssignedBy = assignedBy, AssignDate = DateTime.UtcNow });
        await _db.SaveChangesAsync(ct);
    }

    public async Task<int> OpenCashSessionAsync(int cashId, int userId, int staleMinutes, CancellationToken ct = default)
    {
        var open = await _db.CashSessions.FirstOrDefaultAsync(s => s.CashId == cashId && s.EndDate == null, ct);
        if (open is not null && open.UserId != userId)
            throw new Domain.Exceptions.ConflictException("La caja está siendo operada por otro usuario.");
        if (open is not null) return open.CashSessionId;
        var session = new CashSession { CashId = cashId, UserId = userId, StartDate = DateTime.UtcNow, LastActivity = DateTime.UtcNow };
        _db.CashSessions.Add(session);
        await _db.SaveChangesAsync(ct);
        return session.CashSessionId;
    }

    public async Task<int> CreateTurnAsync(int cashId, string attentionTypeId, int gestorId, DateOnly turnDate, DateTime createdAt,
        CancellationToken ct = default)
    {
        var count = await _db.Turns.IgnoreQueryFilters().CountAsync(t => t.TurnDate == turnDate && t.AttentionTypeId == attentionTypeId, ct);
        var turn = new Turn
        {
            Description = Domain.ValueObjects.TurnCode.Create(attentionTypeId, count + 1).ToString(),
            Date = createdAt,
            TurnDate = turnDate,
            CashId = cashId,
            UserGestorId = gestorId,
            AttentionTypeId = attentionTypeId,
            StatusId = TurnStatuses.Pending
        };
        _db.Turns.Add(turn);
        await _db.SaveChangesAsync(ct);
        return turn.TurnId;
    }

    public async Task<int> ChangeContractServiceAsync(int contractId, int newServiceId, int userId, DateTime changeDate,
        CancellationToken ct = default)
    {
        var old = await _db.Contracts.FirstAsync(c => c.ContractId == contractId, ct);
        old.StatusId = ContractStatuses.Replaced;
        var renewed = new Contract
        {
            StartDate = changeDate,
            EndDate = old.EndDate,
            ServiceId = newServiceId,
            StatusId = ContractStatuses.Renewal,
            ClientId = old.ClientId,
            MethodPaymentId = old.MethodPaymentId,
            PreviousContractId = old.ContractId,
            UserCreate = userId,
            CreationDate = changeDate
        };
        _db.Contracts.Add(renewed);
        await _db.SaveChangesAsync(ct);
        return renewed.ContractId;
    }

    public async Task<int?> LockCashSessionAsync(int cashId, int userId, DateTime now, CancellationToken ct = default)
    {
        var session = await _db.CashSessions.FirstOrDefaultAsync(s => s.CashId == cashId && s.UserId == userId && s.EndDate == null, ct);
        if (session is null) return null;
        session.LastActivity = now;
        await _db.SaveChangesAsync(ct);
        return session.CashSessionId;
    }

    /// <summary>InMemory no tiene bloqueos de fila: el bloqueo real se verifica contra SQL Server (audit/endpoint-audit.mjs).</summary>
    public Task LockUserAsync(int userId, CancellationToken ct = default) => Task.CompletedTask;

    public Task<int> TurnsAttendedAsync(int userId, string roleName, DateTime fromUtc, DateTime toUtc, CancellationToken ct = default) =>
        _db.Turns.CountAsync(t => t.StatusId == TurnStatuses.Attended && t.AttendedAt >= fromUtc && t.AttendedAt < toUtc &&
                                  (roleName == Roles.Admin || (roleName == Roles.Manager && t.UserGestorId == userId) ||
                                   (roleName == Roles.Cashier && t.UserCashierId == userId)), ct);
}
