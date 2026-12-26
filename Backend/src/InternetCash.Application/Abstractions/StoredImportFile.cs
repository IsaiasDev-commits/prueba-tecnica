namespace InternetCash.Application.Abstractions;

public sealed record StoredImportFile(string StoredFileName, string Sha256, long Bytes);
