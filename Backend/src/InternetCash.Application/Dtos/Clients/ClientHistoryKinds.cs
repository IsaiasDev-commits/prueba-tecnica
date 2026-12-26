namespace InternetCash.Application.Dtos.Clients;

public static class ClientHistoryKinds
{
    public const string ClientCreated = "client.created";
    public const string ContractCreated = "contract.created";
    public const string ContractCancelled = "contract.cancelled";
    public const string Payment = "payment";
    public const string PaymentVoided = "payment.voided";
    public const string Attention = "attention";
}
