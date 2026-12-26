using InternetCash.Infrastructure.Persistence;

namespace InternetCash.Tests;

public class PersistenceErrorTests
{
    [Theory]
    [InlineData(2601, true)]  // índice único
    [InlineData(2627, true)]  // restricción PRIMARY KEY / UNIQUE
    [InlineData(547, false)]  // clave foránea
    [InlineData(1205, false)] // interbloqueo
    [InlineData(50013, false)] // error de negocio de un procedimiento
    public void Unique_violation_is_detected_by_error_number(int number, bool expected) =>
        Assert.Equal(expected, SqlServerErrors.IsUniqueViolation(number));

    [Fact]
    public void Exceptions_without_SqlException_are_not_unique_violations() =>
        Assert.False(SqlServerErrors.IsUniqueViolation(new InvalidOperationException("Violation of UNIQUE KEY constraint (texto engañoso)")));
}
