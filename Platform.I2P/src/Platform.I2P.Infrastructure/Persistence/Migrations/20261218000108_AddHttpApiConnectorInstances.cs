using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Platform.I2P.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddHttpApiConnectorInstances : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "HttpApiConnectorInstances",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TenantId = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    Status = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    SourceKind = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    ApiConnectorId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    OperationMethod = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    OperationPath = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    DestinationUrl = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    HttpMethod = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    QueryParametersJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    AuthScheme = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    CredentialSecretReference = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    ApiKeyHeaderName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    TokenEndpointUrl = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    NetworkPathKind = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    ProvisionedRouteId = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    ApprovalFingerprint = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: true),
                    ApprovedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    ApprovedBy = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    LastTestedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    LastTestStatusCode = table.Column<int>(type: "int", nullable: true),
                    LastTestContentType = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    LastTestMappingOutline = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: true),
                    LastTestSucceeded = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    CreatedBy = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    UpdatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HttpApiConnectorInstances", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_HttpApiConnectorInstances_TenantId_Name",
                table: "HttpApiConnectorInstances",
                columns: new[] { "TenantId", "Name" });

            migrationBuilder.CreateIndex(
                name: "IX_HttpApiConnectorInstances_TenantId_Status",
                table: "HttpApiConnectorInstances",
                columns: new[] { "TenantId", "Status" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "HttpApiConnectorInstances");
        }
    }
}
