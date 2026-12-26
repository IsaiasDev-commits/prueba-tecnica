using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using InternetCash.Domain;

namespace InternetCash.IntegrationTests;

/// <summary>Archivos de carga y consulta de trabajos para las pruebas de importación.</summary>
internal static class ImportTestSupport
{
    /// <summary>
    /// CSV de clientes. Fila del archivo = índice + 2. Cada 50 filas (índice % 50 == 25) un correo inválido y cada 100
    /// (índice % 100 == 99) la identificación de la fila anterior repetida.
    /// </summary>
    public static string ClientsCsv(int rows, int prefix, int start = 0)
    {
        var csv = new StringBuilder("nombres,apellidos,identificacion,correo,telefono,direccion,referencia\n");
        for (var i = start; i < start + rows; i++)
        {
            var k = i % 100 == 99 ? i - 1 : i;
            var id = $"1{prefix:D3}{k:D6}";
            var email = i % 50 == 25 ? $"cliente{id}sin-arroba" : $"cliente{id}@it.local";
            csv.Append($"Nombre{k},Apellido{k},{id},{email},09{k:D8},Av. de las Pruebas {k} y Calle 10,Frente al parque número {k}\n");
        }
        return csv.ToString();
    }

    public static (int Created, int Failed) ExpectedClients(int rows, int start = 0)
    {
        var failed = Enumerable.Range(start, rows).Count(i => i % 50 == 25 || (i % 100 == 99 && (i - 1) % 50 != 25));
        return (rows - failed, failed);
    }

    public static MultipartFormDataContent File(string content, string name) => File(Encoding.UTF8.GetBytes(content), name);

    public static MultipartFormDataContent File(byte[] content, string name) => new()
    {
        { new ByteArrayContent(content) { Headers = { ContentType = new MediaTypeHeaderValue(name.EndsWith(".csv") ? "text/csv" : "application/octet-stream") } }, "file", name },
    };

    /// <summary>Consulta el trabajo hasta que termina.</summary>
    public static async Task<JsonElement> WaitAsync(HttpClient client, string id, int seconds = 120)
    {
        for (var i = 0; i < seconds * 4; i++)
        {
            var job = await client.GetFromJsonAsync<JsonElement>($"/api/imports/{id}");
            if (job.GetProperty("status").GetString() is ImportJobStatuses.Completed or ImportJobStatuses.Failed) return job;
            await Task.Delay(250);
        }
        throw new TimeoutException($"La importación {id} no terminó en {seconds} s.");
    }

    public static async Task<string> UploadAsync(HttpClient client, string kind, MultipartFormDataContent file, HttpStatusCode expected = HttpStatusCode.Accepted)
    {
        var response = await client.PostAsync($"/api/{kind}/bulk", file);
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(expected == response.StatusCode, $"{(int)response.StatusCode}: {body}");
        return JsonDocument.Parse(body).RootElement.GetProperty("id").GetString()!;
    }
}
