using System.Text;
using System.Text.Json.Serialization;
using InternetCash.Api.Infrastructure;
using InternetCash.Application;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Services;
using InternetCash.Infrastructure;
using InternetCash.Infrastructure.Persistence;
using InternetCash.Infrastructure.Services.Security;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi;

var builder = WebApplication.CreateBuilder(args);

// Logs estructurados: JSON con ámbitos (CorrelationId) fuera de Development; texto legible en Development.
if (!builder.Environment.IsDevelopment())
{
    builder.Logging.ClearProviders();
    builder.Logging.AddJsonConsole(o =>
    {
        o.IncludeScopes = true;
        o.UseUtcTimestamp = true;
        o.TimestampFormat = "yyyy-MM-ddTHH:mm:ss.fffZ ";
    });
}

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUser, CurrentUser>();
builder.Services.AddScoped<IAuditActor, HttpAuditActor>();

builder.Services.AddControllers(o =>
        // Las reglas de negocio (mensajes en español) se validan en la capa de aplicación.
        o.SuppressImplicitRequiredAttributeForNonNullableReferenceTypes = true)
    .AddJsonOptions(o => o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never)
    .ConfigureApiBehaviorOptions(o => o.InvalidModelStateResponseFactory = context =>
    {
        var errors = context.ModelState.Where(e => e.Value?.Errors.Count > 0)
            .ToDictionary(e => e.Key, e => e.Value!.Errors.Select(x => string.IsNullOrEmpty(x.ErrorMessage)
                ? "Valor inválido." : x.ErrorMessage).ToArray());
        // La fábrica aplica CustomizeProblemDetails (título, código, correlationId), igual que en el resto de errores.
        var problem = context.HttpContext.RequestServices.GetRequiredService<Microsoft.AspNetCore.Mvc.Infrastructure.ProblemDetailsFactory>()
            .CreateProblemDetails(context.HttpContext, StatusCodes.Status400BadRequest, detail: "La solicitud contiene datos inválidos.");
        problem.Extensions["errors"] = errors;
        return new Microsoft.AspNetCore.Mvc.BadRequestObjectResult(problem) { ContentTypes = { "application/problem+json" } };
    });

// ---------- Errores: Problem Details (RFC 9457) ----------
builder.Services.AddProblemDetails(o => o.CustomizeProblemDetails = ctx =>
{
    var http = ctx.HttpContext;
    ctx.ProblemDetails.Instance ??= $"{http.Request.Method} {http.Request.Path}";
    var status = ctx.ProblemDetails.Status ?? http.Response.StatusCode;
    ctx.ProblemDetails.Title = ErrorCodes.TitleFor(status);
    ctx.ProblemDetails.Extensions.TryAdd("code", ErrorCodes.ForStatus(status));
    ctx.ProblemDetails.Extensions["correlationId"] = CorrelationId.Get(http);
    // Nunca se exponen excepciones ni trazas (el ProblemDetailsService por defecto las añade en Development).
    ctx.ProblemDetails.Extensions.Remove("exception");
});
builder.Services.AddExceptionHandler<AppExceptionHandler>();

// ---------- Autenticación JWT ----------
var jwt = builder.Configuration.GetSection(JwtOptions.Section).Get<JwtOptions>() ?? new JwtOptions();
if (string.IsNullOrWhiteSpace(jwt.Key) || Encoding.UTF8.GetByteCount(jwt.Key) < 32)
    throw new InvalidOperationException("Configure 'Jwt:Key' con al menos 32 caracteres (variable Jwt__Key).");
DevelopmentCredentials.EnsureNotUsedOutsideDevelopment(builder.Environment, builder.Configuration);

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwt.Issuer,
            ValidateAudience = true,
            ValidAudience = jwt.Audience,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
            ClockSkew = TimeSpan.FromSeconds(30),
            NameClaimType = AppClaims.Username,
            RoleClaimType = AppClaims.Role
        };
        options.Events = new JwtBearerEvents
        {
            // La sesión debe seguir activa en BD (logout real, bloqueo o desactivación inmediata).
            OnTokenValidated = async context =>
            {
                var principal = context.Principal!;
                var valid = Guid.TryParse(principal.FindFirst(AppClaims.SessionId)?.Value, out var sessionId)
                            & int.TryParse(principal.FindFirst(AppClaims.UserId)?.Value, out var userId);
                var auth = context.HttpContext.RequestServices.GetRequiredService<AuthAppService>();
                if (!valid || !await auth.ValidateSessionAsync(sessionId, userId, context.HttpContext.RequestAborted))
                    context.Fail("La sesión ha finalizado.");
            }
        };
    });
builder.Services.AddAuthorization();

// ---------- CORS ----------
var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? new[] { "http://localhost:4200" };
builder.Services.AddSingleton(new AllowedOrigins(origins.Select(o => o.TrimEnd('/')).ToArray()));
builder.Services.Configure<RefreshCookieOptions>(builder.Configuration.GetSection(RefreshCookieOptions.Section));
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod()));

// ---------- Swagger ----------
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "InternetCash API",
        Version = "v1",
        Description = "API REST para la gestión de caja de un proveedor de servicios de internet."
    });
    c.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
        Description = "Token JWT obtenido en POST /api/auth/login"
    });
    c.AddSecurityRequirement(document => new OpenApiSecurityRequirement
    {
        [new OpenApiSecuritySchemeReference("Bearer", document)] = []
    });
});

builder.Services.AddHealthChecks().AddCheck<DatabaseHealthCheck>(DatabaseHealthCheck.Name, tags: [HealthEndpoints.ReadyTag]);
builder.Services.AddTrustedForwardedHeaders(builder.Configuration);
builder.Services.AddAppRateLimiting(builder.Configuration);

var app = builder.Build();

app.UseForwardedHeaders();
app.UseCorrelationId();
app.UseExceptionHandler();
// 401/403 del pipeline de autenticación y 404 de rutas inexistentes también responden con Problem Details.
app.UseStatusCodePages();
// La documentación interactiva solo se publica en Development.
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI(c =>
    {
        c.SwaggerEndpoint("/swagger/v1/swagger.json", "InternetCash API v1");
        c.DocumentTitle = "InternetCash API";
    });
}
app.UseCors();
app.UseAuthentication();
app.UseRateLimiter(); // después de autenticar: las cargas masivas se limitan por usuario
app.UseAuthorization();
app.MapControllers();
app.MapAppHealthChecks();

// Migraciones y administrador inicial. En producción las aplica una tarea aparte con un login con permisos de DDL
// (`dotnet InternetCash.Api.dll --migrate`, servicio migrate de compose.prod.yml) y la API arranca con
// Database:MigrateOnStartup=false y un login sin DDL, que no puede desactivar el trigger de auditoría (ADR 0010).
var migrateOnly = args.Contains("--migrate");
if (migrateOnly || app.Configuration.GetValue("Database:MigrateOnStartup", true))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<DbInitializer>().InitializeAsync();
}
if (migrateOnly)
{
    app.Logger.LogInformation("Migraciones aplicadas (--migrate): la API no se inicia.");
    return;
}

app.Run();

public partial class Program;
