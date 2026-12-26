using InternetCash.Application.Abstractions;
using InternetCash.Application.Imports;
using InternetCash.Application.Services;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddScoped<AuthAppService>();
        services.AddScoped<AuditAppService>();
        services.AddScoped<PasswordResetRequestService>();
        services.AddScoped<UserAppService>();
        services.AddScoped<ClientAppService>();
        services.AddScoped<ClientHistoryAppService>();
        services.AddScoped<ReportExportAppService>();
        services.AddScoped<CashAppService>();
        services.AddScoped<CashSessionAppService>();
        services.AddScoped<CashOperationGuard>();
        services.AddScoped<SessionTerminator>();
        services.AddScoped<TurnAppService>();
        services.AddScoped<ContractAppService>();
        services.AddScoped<PaymentAppService>();
        services.AddScoped<AttentionAppService>();
        services.AddScoped<InternetServiceAppService>();
        services.AddScoped<CatalogAppService>();
        services.AddScoped<MenuAppService>();
        services.AddScoped<HomeAppService>();
        services.AddScoped<DashboardAppService>();
        services.AddScoped<ReportAppService>();

        // Cargas masivas en segundo plano (ADR 0006)
        services.AddScoped<ActorOverride>();
        services.AddScoped<IImportHandler, ClientImportHandler>();
        services.AddScoped<IImportHandler, UserImportHandler>();
        services.AddScoped<ImportAppService>();
        services.AddScoped<ImportJobRunner>();
        services.AddScoped<InvitationService>();
        return services;
    }
}
