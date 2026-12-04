using System.Text;
using System.Text.Json.Serialization;
using InternetCash.Api.Infrastructure;
using InternetCash.Application;
using InternetCash.Application.Abstractions;
using InternetCash.Application.Services;
using InternetCash.Infrastructure;
using InternetCash.Infrastructure.Persistence;
using InternetCash.Infrastructure.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUser, CurrentUser>();

builder.Services.AddControllers(o =>
        // Las reglas de negocio (mensajes en español) se validan en la capa de aplicación.
        o.SuppressImplicitRequiredAttributeForNonNullableReferenceTypes = true)
    .AddJsonOptions(o => o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never)
    .ConfigureApiBehaviorOptions(o => o.InvalidModelStateResponseFactory = context =>
    {
        var errors = context.ModelState.Where(e => e.Value?.Errors.Count > 0)
            .ToDictionary(e => e.Key, e => e.Value!.Errors.Select(x => string.IsNullOrEmpty(x.ErrorMessage)
                ? "Valor inválido." : x.ErrorMessage).ToArray());
        return new Microsoft.AspNetCore.Mvc.BadRequestObjectResult(
            new ApiError(StatusCodes.Status400BadRequest, "La solicitud contiene datos inválidos.", errors));
    });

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

builder.Services.AddHealthChecks();

var app = builder.Build();

app.UseMiddleware<ExceptionHandlingMiddleware>();
app.UseSwagger();
app.UseSwaggerUI(c =>
{
    c.SwaggerEndpoint("/swagger/v1/swagger.json", "InternetCash API v1");
    c.DocumentTitle = "InternetCash API";
});
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapHealthChecks("/health");

using (var scope = app.Services.CreateScope())
{
    await scope.ServiceProvider.GetRequiredService<DbInitializer>().InitializeAsync();
}

app.Run();

public partial class Program;
