using InternetCash.Application.Services;
using Microsoft.Extensions.DependencyInjection;

namespace InternetCash.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddScoped<AuthAppService>();
        services.AddScoped<UserAppService>();
        services.AddScoped<ClientAppService>();
        services.AddScoped<CashAppService>();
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
        return services;
    }
}
