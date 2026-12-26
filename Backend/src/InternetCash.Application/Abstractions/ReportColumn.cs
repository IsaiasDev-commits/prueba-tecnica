namespace InternetCash.Application.Abstractions;

public sealed record ReportColumn(string Header, ReportColumnKind Kind = ReportColumnKind.Text, int Width = 14);
