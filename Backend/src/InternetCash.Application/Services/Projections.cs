using InternetCash.Application.Abstractions;
using InternetCash.Application.Dtos.Attentions;
using InternetCash.Application.Dtos.Clients;
using InternetCash.Application.Dtos.Contracts;
using InternetCash.Application.Dtos.InternetServices;
using InternetCash.Application.Dtos.Payments;
using InternetCash.Application.Dtos.Turns;
using InternetCash.Application.Dtos.Users;
using InternetCash.Domain.Entities;

namespace InternetCash.Application.Services;

/// <summary>Proyecciones LINQ reutilizables (traducidas a SQL por EF Core).</summary>
internal static class Projections
{
    public static IQueryable<UserDto> ToDto(this IQueryable<User> query, IAppDbContext db) =>
        query.Select(u => new UserDto(
            u.UserId, u.Username, u.FullName, u.Email,
            u.RolId, u.Rol!.RolName, u.StatusId, u.Status!.Description,
            u.CreationDate, u.UserCreate,
            db.Users.Where(c => c.UserId == u.UserCreate).Select(c => c.Username).FirstOrDefault(),
            u.UserApproval, u.DateApproval, u.LastLogin, u.FailedAttempts));

    public static IQueryable<ClientDto> ToDto(this IQueryable<Client> query) =>
        query.Select(c => new ClientDto(
            c.ClientId, c.Name, c.LastName, c.Identification, c.Email,
            c.PhoneNumber, c.Address, c.ReferenceAddress, c.Active, c.CreationDate));

    public static IQueryable<TurnDto> ToDto(this IQueryable<Turn> query) =>
        query.Select(t => new TurnDto(
            t.TurnId, t.Description, t.Date, t.TurnDate,
            t.CashId, t.Cash!.CashDescription, t.UserGestorId, t.UserGestor!.Username,
            t.AttentionTypeId, t.AttentionType!.Description, t.StatusId, t.Status!.Description,
            t.UserCashierId, t.UserCashier != null ? t.UserCashier.Username : null,
            t.CalledAt, t.AttendedAt));

    public static IQueryable<ContractDto> ToDto(this IQueryable<Contract> query) =>
        query.Select(c => new ContractDto(
            c.ContractId, c.StartDate, c.EndDate,
            c.ServiceId, c.Service!.ServiceName, c.Service.SpeedMbps, c.Service.Price,
            c.StatusId, c.Status!.Description,
            c.ClientId, c.Client!.Name + " " + c.Client.LastName, c.Client.Identification,
            c.MethodPaymentId, c.MethodPayment!.Description,
            c.PreviousContractId, c.CreationDate));

    public static IQueryable<PaymentDto> ToDto(this IQueryable<Payment> query) =>
        query.Select(p => new PaymentDto(
            p.PaymentId, p.PaymentDate, p.ClientId, p.Client!.Name + " " + p.Client.LastName, p.ContractId,
            p.Amount, p.MethodPaymentId, p.MethodPayment!.Description, p.UserCashierId, p.Reference,
            p.VoidedAt, p.VoidedBy, p.VoidReason));

    public static IQueryable<AttentionDto> ToDto(this IQueryable<Attention> query) =>
        query.Select(a => new AttentionDto(
            a.AttentionId, a.TurnId, a.Turn!.Description, a.ClientId, a.Client!.Name + " " + a.Client.LastName,
            a.AttentionTypeId, a.AttentionType!.Description, a.AttentionStatusId,
            a.UserCashierId, a.UserCashier!.Username, a.AttentionDate, a.Detail));

    public static IQueryable<ServiceDto> ToDto(this IQueryable<Service> query) =>
        query.Select(s => new ServiceDto(
            s.ServiceId, s.ServiceName, s.ServiceDescription, s.SpeedMbps, s.Price, s.Active,
            s.Devices.OrderBy(d => d.DeviceName).Select(d => new DeviceDto(d.DeviceId, d.DeviceName)).ToList()));
}
