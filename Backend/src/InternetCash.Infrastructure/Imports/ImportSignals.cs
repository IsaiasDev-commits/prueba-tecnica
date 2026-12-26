namespace InternetCash.Infrastructure.Imports;

/// <summary>Señales para despertar a los procesadores en cuanto hay trabajo, sin esperar al sondeo.</summary>
public sealed class ImportSignals
{
    public SemaphoreSlim Jobs { get; } = new(0);
    public SemaphoreSlim Invitations { get; } = new(0);
}
