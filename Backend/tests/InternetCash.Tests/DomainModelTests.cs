using InternetCash.Domain;
using InternetCash.Domain.Entities;
using InternetCash.Domain.Exceptions;

namespace InternetCash.Tests;

/// <summary>Pruebas unitarias del comportamiento de las entidades (sin base de datos ni servicios).</summary>
public class DomainModelTests
{
    private static readonly DateTime Now = new(2026, 12, 12, 15, 0, 0, DateTimeKind.Utc);
    private const int CashierA = 10, CashierB = 11;

    private static Turn PendingTurn() => new() { Description = "AC0001", CashId = 1, StatusId = TurnStatuses.Pending };

    [Fact]
    public void Turn_goes_from_pending_to_attended_by_the_same_cashier()
    {
        var turn = PendingTurn();
        turn.Call(CashierA, Now);
        Assert.Equal((TurnStatuses.InAttention, CashierA, Now), (turn.StatusId, turn.UserCashierId!.Value, turn.CalledAt!.Value));
        turn.Finish(CashierA, Now.AddMinutes(5));
        Assert.Equal(TurnStatuses.Attended, turn.StatusId);
        Assert.Equal(Now.AddMinutes(5), turn.AttendedAt);
    }

    [Fact]
    public void Turn_cannot_be_called_twice_nor_finished_by_another_cashier()
    {
        var turn = PendingTurn();
        turn.Call(CashierA, Now);
        Assert.Throws<BusinessRuleException>(() => turn.Call(CashierB, Now));
        var ex = Assert.Throws<BusinessRuleException>(() => turn.Finish(CashierB, Now));
        Assert.Equal("El turno AC0001 no está siendo atendido por usted.", ex.Message);
        Assert.Equal(CashierA, turn.UserCashierId);
    }

    [Fact]
    public void Turn_cancellation_rules_depend_on_who_cancels()
    {
        var called = PendingTurn();
        called.Call(CashierA, Now);
        Assert.Throws<BusinessRuleException>(() => called.CancelBySupervisor());
        Assert.Throws<BusinessRuleException>(() => called.CancelByCashier(CashierB));
        called.CancelByCashier(CashierA);
        Assert.Equal(TurnStatuses.Cancelled, called.StatusId);
        Assert.Throws<BusinessRuleException>(() => called.CancelByCashier(CashierA)); // ya finalizado

        var pending = PendingTurn();
        pending.CancelByCashier(CashierB);
        Assert.Equal(CashierB, pending.UserCashierId); // queda registrado quién lo anuló
    }

    [Fact]
    public void Only_pending_turns_can_be_reassigned_or_deleted()
    {
        var turn = PendingTurn();
        turn.ReassignTo(2);
        Assert.Equal(2, turn.CashId);
        turn.Call(CashierA, Now);
        Assert.Throws<BusinessRuleException>(() => turn.ReassignTo(3));
        Assert.Throws<BusinessRuleException>(() => turn.Delete());

        var other = PendingTurn();
        other.Delete();
        Assert.True(other.IsDeleted);
        Assert.Equal(TurnStatuses.Cancelled, other.StatusId);
    }

    [Fact]
    public void Turn_in_attention_returns_to_queue_and_finished_turns_are_untouched()
    {
        var turn = PendingTurn();
        turn.Call(CashierA, Now);
        turn.ReturnToQueue();
        Assert.Equal((TurnStatuses.Pending, (int?)null, (DateTime?)null), (turn.StatusId, turn.UserCashierId, turn.CalledAt));

        turn.Call(CashierA, Now);
        turn.Finish(CashierA, Now);
        turn.ReturnToQueue();
        Assert.Equal(TurnStatuses.Attended, turn.StatusId);
    }

    [Fact]
    public void Active_user_is_blocked_at_the_third_failed_login_and_password_reset_unblocks()
    {
        var user = new User { StatusId = UserStatuses.Active };
        Assert.False(user.RegisterFailedLogin());
        Assert.False(user.RegisterFailedLogin());
        Assert.True(user.RegisterFailedLogin());
        Assert.True(user.IsBlocked);

        user.ResetPassword("hash");
        Assert.Equal((UserStatuses.Active, 0, "hash"), (user.StatusId, user.FailedAttempts, user.Password));
    }

    [Fact]
    public void Pending_user_exhausts_attempts_without_being_blocked()
    {
        var user = new User { StatusId = UserStatuses.Pending };
        for (var i = 0; i < SecurityPolicy.MaxFailedAttempts; i++) Assert.False(user.RegisterFailedLogin());
        Assert.True(user.HasExhaustedAttempts);
        Assert.Equal(UserStatuses.Pending, user.StatusId);
    }

    [Fact]
    public void Approval_and_rejection_only_apply_to_pending_users()
    {
        var approved = new User { StatusId = UserStatuses.Pending, FailedAttempts = 2 };
        approved.Approve(approverId: 1, Now);
        Assert.Equal((UserStatuses.Active, 0, (int?)1, (DateTime?)Now), (approved.StatusId, approved.FailedAttempts, approved.UserApproval, approved.DateApproval));
        Assert.Throws<BusinessRuleException>(() => approved.Reject(1, Now));

        var rejected = new User { StatusId = UserStatuses.Pending };
        rejected.Reject(approverId: 1, Now);
        Assert.True(rejected.IsDeleted);
        Assert.Equal(UserStatuses.Inactive, rejected.StatusId);
        Assert.Throws<BusinessRuleException>(() => new User { StatusId = UserStatuses.Pending }.ChangeStatus(UserStatuses.Active));
    }

    [Fact]
    public void Register_approves_automatically_only_when_created_by_an_admin()
    {
        var byAdmin = User.Register("gestor2025", "G", "g@x.com", "h", Roles.ManagerId, createdBy: 1, createdByAdmin: true, Now);
        var byManager = User.Register("cajero2025", "C", "c@x.com", "h", Roles.CashierId, createdBy: 2, createdByAdmin: false, Now);
        Assert.Equal((UserStatuses.Active, (int?)1), (byAdmin.StatusId, byAdmin.UserApproval));
        Assert.Equal((UserStatuses.Pending, (int?)null), (byManager.StatusId, byManager.UserApproval));
    }

    [Fact]
    public void Contract_opens_for_the_term_and_rejects_out_of_range_terms()
    {
        var contract = Contract.Open(clientId: 1, serviceId: 2, methodPaymentId: 3, termMonths: 12, createdBy: 5, Now);
        Assert.Equal((ContractStatuses.Current, Now.AddMonths(12)), (contract.StatusId, contract.EndDate));
        Assert.Throws<ValidationException>(() => Contract.Open(1, 2, 3, BusinessLimits.MaxContractTermMonths + 1, 5, Now));
        Assert.Throws<ValidationException>(() => Contract.Open(1, 2, 3, 0, 5, Now));
    }

    [Fact]
    public void Contract_payment_method_change_and_cancellation_require_an_active_contract()
    {
        var contract = Contract.Open(1, 2, methodPaymentId: 3, 12, 5, Now);
        Assert.Throws<BusinessRuleException>(() => contract.ChangePaymentMethod(3));
        contract.ChangePaymentMethod(4);
        Assert.Equal(4, contract.MethodPaymentId);

        contract.Cancel(Now.AddDays(1));
        Assert.Equal((ContractStatuses.Cancelled, Now.AddDays(1)), (contract.StatusId, contract.EndDate));
        Assert.Throws<BusinessRuleException>(() => contract.Cancel(Now));
        Assert.Throws<BusinessRuleException>(() => contract.ChangePaymentMethod(5));
    }
}
