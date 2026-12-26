using InternetCash.Application.Abstractions;
using InternetCash.Infrastructure.Imports;
using Microsoft.Extensions.Options;

namespace InternetCash.Tests;

/// <summary>El almacén de importaciones solo crea y abre archivos con nombre generado dentro de su carpeta.</summary>
public sealed class ImportFileStoreTests : IDisposable
{
    private readonly string _directory = Path.Combine(Path.GetTempPath(), $"ic-store-test-{Guid.NewGuid():N}");
    private readonly string _outside;
    private readonly ImportFileStore _store;

    public ImportFileStoreTests()
    {
        _store = new ImportFileStore(Options.Create(new ImportOptions { StoragePath = _directory }));
        _outside = Path.GetFullPath(Path.Combine(_directory, "..", $"ic-escape-{Guid.NewGuid():N}"));
    }

    public void Dispose()
    {
        Directory.Delete(_directory, recursive: true);
        if (File.Exists(_outside)) File.Delete(_outside);
    }

    [Theory]
    [InlineData(".csv")]
    [InlineData(".xlsx")]
    public async Task Saves_with_a_generated_name_inside_the_folder(string extension)
    {
        using var content = new MemoryStream([1, 2, 3]);

        var stored = await _store.SaveAsync(content, extension, CancellationToken.None);

        Assert.Matches("^[0-9a-f]{32}\\.(csv|xlsx)$", stored.StoredFileName);
        Assert.True(File.Exists(Path.Combine(_directory, stored.StoredFileName)));
        Assert.Equal(3, stored.Bytes);
    }

    [Fact]
    public async Task An_extension_with_a_path_cannot_write_outside_the_folder()
    {
        using var content = new MemoryStream([1, 2, 3]);
        var escape = $"/../{Path.GetFileName(_outside)}";

        await Assert.ThrowsAsync<ArgumentException>(() => _store.SaveAsync(content, escape, CancellationToken.None));
        Assert.False(File.Exists(_outside));
        Assert.Empty(Directory.EnumerateFileSystemEntries(_directory));
    }

    [Theory]
    [InlineData("../secreto.csv")]
    [InlineData("C:\\Windows\\win.ini")]
    [InlineData("/etc/passwd")]
    public void Only_generated_names_can_be_opened(string name) =>
        Assert.Throws<ArgumentException>(() => _store.Open(name));
}
