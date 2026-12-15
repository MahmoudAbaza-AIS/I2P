using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Platform.I2P.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddTenantIdToUsersAndDeadLetters : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_OutboxDeadLetters_Status_FailedAtUtc",
                table: "OutboxDeadLetters");

            migrationBuilder.AddColumn<string>(
                name: "TenantId",
                table: "Users",
                type: "nvarchar(100)",
                maxLength: 100,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "TenantId",
                table: "OutboxDeadLetters",
                type: "nvarchar(100)",
                maxLength: 100,
                nullable: false,
                defaultValue: "");

            // Backfill pre-existing rows so they remain operable after tenant scoping.
            migrationBuilder.Sql(
                """
                UPDATE Users SET TenantId = 'tenant-unscoped' WHERE TenantId = '';
                UPDATE OutboxDeadLetters SET TenantId = 'tenant-unscoped' WHERE TenantId = '';
                """);

            migrationBuilder.CreateIndex(
                name: "IX_Users_TenantId",
                table: "Users",
                column: "TenantId");

            migrationBuilder.CreateIndex(
                name: "IX_OutboxDeadLetters_TenantId_Status_FailedAtUtc",
                table: "OutboxDeadLetters",
                columns: new[] { "TenantId", "Status", "FailedAtUtc" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Users_TenantId",
                table: "Users");

            migrationBuilder.DropIndex(
                name: "IX_OutboxDeadLetters_TenantId_Status_FailedAtUtc",
                table: "OutboxDeadLetters");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "TenantId",
                table: "OutboxDeadLetters");

            migrationBuilder.CreateIndex(
                name: "IX_OutboxDeadLetters_Status_FailedAtUtc",
                table: "OutboxDeadLetters",
                columns: new[] { "Status", "FailedAtUtc" });
        }
    }
}
