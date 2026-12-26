using InternetCash.Application.Abstractions;
using InternetCash.Infrastructure.Imports;
using InternetCash.Infrastructure.Persistence;
using InternetCash.Infrastructure.Services.Documents;
using InternetCash.Infrastructure.Services.Email;
using InternetCash.Infrastructure.Services.Files;
using InternetCash.Infrastructure.Services.Security;
using InternetCash.Infrastructure.Services.Time;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("Default")
                               ?? throw new InvalidOperationException("Falta la cadena de conexión 'Default'.");

        services.AddDbContext<AppDbContext>(options =>
            options.UseSqlServer(connectionString, sql => sql.MigrationsAssembly(typeof(AppDbContext).Assembly.FullName))
                // Las relaciones requeridas hacia entidades con borrado lógico son intencionales (histórico).
                .ConfigureWarnings(w => w.Ignore(CoreEventId.PossibleIncorrectRequiredNavigationWithQueryFilterInteractionWarning)));
        services.AddScoped<IAppDbContext>(sp => sp.GetRequiredService<AppDbContext>());

        services.Configure<JwtOptions>(configuration.GetSection(JwtOptions.Section));
        services.Configure<SmtpOptions>(configuration.GetSection(SmtpOptions.Section));
        services.Configure<AppOptions>(configuration.GetSection(AppOptions.Section));
        services.Configure<SeedOptions>(configuration.GetSection(SeedOptions.Section));

        services.AddScoped<IStoredProcedures, StoredProcedures>();
        services.AddSingleton<IClock, BusinessClock>();
        services.AddSingleton<IPasswordHasher, BCryptPasswordHasher>();
        services.AddSingleton<ITokenService, JwtTokenService>();
        services.AddSingleton<ISpreadsheetReader, SpreadsheetReader>();
        services.AddSingleton<IReceiptRenderer, PdfReceiptRenderer>();
        services.AddSingleton<ITabularWriter, CsvTabularWriter>();
        services.AddSingleton<ITabularWriter, XlsxTabularWriter>();

        // Cargas masivas en segundo plano (ADR 0006)
        services.Configure<ImportOptions>(configuration.GetSection(ImportOptions.Section));
        services.AddSingleton<IImportFileStore, ImportFileStore>();
        services.AddSingleton<ImportSignals>();
        services.AddScoped<IImportJobQueue, ImportJobQueue>();
        services.AddHostedService<ImportJobProcessor>();
        services.AddHostedService<InvitationDispatcher>();
        services.AddSingleton<EmailQueue>();
        services.AddSingleton<IEmailSender>(sp => sp.GetRequiredService<EmailQueue>());
        services.AddSingleton<IEmailTransport, SmtpEmailTransport>();
        services.AddHostedService<EmailDispatcher>();
        services.AddSingleton<PasswordResetQueue>();
        services.AddSingleton<IPasswordResetQueue>(sp => sp.GetRequiredService<PasswordResetQueue>());
        services.AddHostedService<PasswordResetProcessor>();
        services.AddScoped<ExpiredTokenPurger>();
        services.AddHostedService<ExpiredTokenCleanupService>();
        services.AddScoped<DbInitializer>();
        return services;
    }
}
