using System.Text.RegularExpressions;

namespace InternetCash.Tests;

/// <summary>
/// Observación de la evaluación (fase 2): un tipo por archivo (entidades, DTO, controladores, clases auxiliares).
/// La fase 11 encontró 21 archivos que habían vuelto a agrupar tipos en las fases 4–10; esta prueba lo impide.
/// Los tipos anidados no cuentan: solo las declaraciones de primer nivel (sin sangría) en espacios de nombres de archivo.
/// </summary>
public partial class SourceLayoutTests
{
    [GeneratedRegex(@"^(public|internal|file) (sealed |static |abstract |partial |readonly )*(class|record struct|record class|record|interface|enum|struct) (\w+)", RegexOptions.Multiline)]
    private static partial Regex TopLevelType();

    [Fact]
    public void Each_source_file_declares_a_single_top_level_type_named_like_the_file()
    {
        var src = FindSourceRoot();
        var offenders = Directory.EnumerateFiles(src, "*.cs", SearchOption.AllDirectories)
            .Where(f => !f.Contains($"{Path.DirectorySeparatorChar}Migrations{Path.DirectorySeparatorChar}")
                        && !f.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}")
                        && !f.Contains($"{Path.DirectorySeparatorChar}bin{Path.DirectorySeparatorChar}"))
            .Select(f => (File: Path.GetRelativePath(src, f), Types: TopLevelType().Matches(File.ReadAllText(f)).Select(m => m.Groups[4].Value).ToList()))
            .Where(x => x.Types.Count > 1 || (x.Types.Count == 1 && x.Types[0] != Path.GetFileNameWithoutExtension(x.File)
                                              && Path.GetFileName(x.File) != "Program.cs"))
            .Select(x => $"{x.File}: {string.Join(", ", x.Types)}")
            .ToList();

        Assert.True(offenders.Count == 0, "Archivos con más de un tipo o con un nombre distinto al de su tipo:\n" + string.Join("\n", offenders));
    }

    /// <summary>Sube desde el directorio de salida de las pruebas hasta encontrar Backend/src.</summary>
    private static string FindSourceRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var candidate = Path.Combine(dir.FullName, "src", "InternetCash.Domain");
            if (Directory.Exists(candidate)) return Path.Combine(dir.FullName, "src");
        }
        throw new DirectoryNotFoundException("No se encontró Backend/src desde " + AppContext.BaseDirectory);
    }
}
