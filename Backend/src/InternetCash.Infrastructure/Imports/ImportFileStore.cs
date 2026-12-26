using System.Security.Cryptography;
using System.Text.RegularExpressions;
using InternetCash.Application.Abstractions;
using Microsoft.Extensions.Options;

namespace InternetCash.Infrastructure.Imports;

/// <summary>
/// Archivos de importación en disco, con nombres generados (nunca el nombre del usuario: sin rutas ni caracteres
/// peligrosos). Se borran cuando el trabajo termina o falla.
/// </summary>
public sealed partial class ImportFileStore : IImportFileStore
{
    private readonly string _directory;

    public ImportFileStore(IOptions<ImportOptions> options)
    {
        var configured = options.Value.StoragePath;
        _directory = string.IsNullOrWhiteSpace(configured) ? Path.Combine(Path.GetTempPath(), "internetcash-imports") : configured;
        Directory.CreateDirectory(_directory);
    }

    [GeneratedRegex("^[0-9a-f]{32}\\.(csv|xlsx)$")]
    private static partial Regex SafeName();

    public async Task<StoredImportFile> SaveAsync(Stream content, string extension, CancellationToken ct)
    {
        // El nombre lo genera el almacén: la extensión se comprueba aquí también (no solo en quien llama), igual que PathOf.
        var name = $"{Guid.NewGuid():N}{extension}";
        if (!SafeName().IsMatch(name)) throw new ArgumentException("Extensión de importación no válida.", nameof(extension));
        content.Position = 0;
        var path = Path.Combine(_directory, name);
        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[81920];
        long total = 0;
        try
        {
            await using var target = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, buffer.Length, useAsync: true);
            int read;
            while ((read = await content.ReadAsync(buffer, ct)) > 0)
            {
                sha.AppendData(buffer, 0, read);
                await target.WriteAsync(buffer.AsMemory(0, read), ct);
                total += read;
            }
        }
        catch
        {
            File.Delete(path);
            throw;
        }
        return new StoredImportFile(name, Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant(), total);
    }

    public Stream Open(string storedFileName) =>
        new FileStream(PathOf(storedFileName), FileMode.Open, FileAccess.Read, FileShare.Read, 81920, FileOptions.SequentialScan);

    public void Delete(string? storedFileName)
    {
        if (storedFileName is null) return;
        try { File.Delete(PathOf(storedFileName)); } catch (IOException) { /* lo retira la limpieza de huérfanos */ }
    }

    public IEnumerable<(string StoredFileName, DateTime LastWriteUtc)> List() =>
        Directory.EnumerateFiles(_directory)
            .Select(p => (Name: Path.GetFileName(p), p))
            .Where(f => SafeName().IsMatch(f.Name))
            .Select(f => (f.Name, File.GetLastWriteTimeUtc(f.p)));

    private string PathOf(string storedFileName) =>
        SafeName().IsMatch(storedFileName)
            ? Path.Combine(_directory, storedFileName)
            : throw new ArgumentException("Nombre de archivo de importación no válido.", nameof(storedFileName));
}
