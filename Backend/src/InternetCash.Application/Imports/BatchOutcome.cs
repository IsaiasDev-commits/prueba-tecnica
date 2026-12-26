namespace InternetCash.Application.Imports;

/// <summary>Resultado de un lote. Las claves nuevas solo se recuerdan si el lote se confirma.</summary>
public sealed record BatchOutcome(int Created, IReadOnlyList<(int Row, string Message)> Errors, IReadOnlyList<(string KeyType, string Key)> NewKeys);
