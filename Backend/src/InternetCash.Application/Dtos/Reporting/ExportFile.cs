namespace InternetCash.Application.Dtos.Reporting;

/// <summary>Archivo generado. <c>Content</c> queda posicionado al inicio y quien lo recibe debe liberarlo.</summary>
public sealed record ExportFile(Stream Content, string ContentType, string FileName) : IAsyncDisposable
{
    public ValueTask DisposeAsync() => Content.DisposeAsync();
}
