using MassTransit;
using Microsoft.EntityFrameworkCore;
using Platform.I2P.Domain.Entities;

namespace Platform.I2P.Infrastructure.Persistence;

public sealed class I2PDbContext : DbContext
{
    public I2PDbContext(DbContextOptions<I2PDbContext> options) : base(options)
    {
    }

    public DbSet<IntegrationEndpoint> IntegrationEndpoints => Set<IntegrationEndpoint>();
    public DbSet<FieldMapping> FieldMappings => Set<FieldMapping>();
    public DbSet<SyncPolicy> SyncPolicies => Set<SyncPolicy>();
    public DbSet<ExchangeRecordEntity> ExchangeRecords => Set<ExchangeRecordEntity>();
    public DbSet<AuditRecord> AuditRecords => Set<AuditRecord>();
    public DbSet<DeadLetterOutboxEntry> DeadLetterOutboxEntries => Set<DeadLetterOutboxEntry>();

    // Role management (I2P-163)
    public DbSet<PlatformRole> Roles => Set<PlatformRole>();
    public DbSet<PlatformPermission> Permissions => Set<PlatformPermission>();
    public DbSet<RolePermission> RolePermissions => Set<RolePermission>();

    // User administration (I2P-175)
    public DbSet<PlatformUser> Users => Set<PlatformUser>();
    public DbSet<UserRole> UserRoles => Set<UserRole>();

    // Module registration (I2P-166)
    public DbSet<PlatformModule> Modules => Set<PlatformModule>();

    // Runnable HTTP API connector instances (catalog stays in Mongo)
    public DbSet<HttpApiConnectorInstance> HttpApiConnectorInstances => Set<HttpApiConnectorInstance>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<IntegrationEndpoint>(entity =>
        {
            entity.ToTable("IntegrationEndpoints");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.TenantId).HasMaxLength(100).IsRequired();
            entity.Property(x => x.Name).HasMaxLength(200).IsRequired();
            entity.Property(x => x.BaseAddress).HasMaxLength(1000).IsRequired();
            entity.Property(x => x.SecretReference).HasMaxLength(500);
            entity.Property(x => x.ConnectorType).HasConversion<string>().HasMaxLength(50);
            entity.HasIndex(x => new { x.TenantId, x.Name });
        });

        modelBuilder.Entity<FieldMapping>(entity =>
        {
            entity.ToTable("FieldMappings");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.TenantId).HasMaxLength(100).IsRequired();
            entity.Property(x => x.SourceField).HasMaxLength(200).IsRequired();
            entity.Property(x => x.TargetField).HasMaxLength(200).IsRequired();
            entity.Property(x => x.TransformExpression).HasMaxLength(200);
            entity.Property(x => x.ValidationState).HasConversion<string>().HasMaxLength(50);
            entity.Property(x => x.ValidationMessage).HasMaxLength(1000);
            entity.HasIndex(x => new { x.TenantId, x.EndpointId, x.SourceField, x.TargetField });
        });

        modelBuilder.Entity<SyncPolicy>(entity =>
        {
            entity.ToTable("SyncPolicies");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Mode).HasConversion<string>().HasMaxLength(50);
            entity.Property(x => x.CronExpression).HasMaxLength(100);
        });

        modelBuilder.Entity<ExchangeRecordEntity>(entity =>
        {
            entity.ToTable("ExchangeRecords");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.TenantId).HasMaxLength(100).IsRequired();
            entity.HasIndex(x => x.IdempotencyKey).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.ReceivedAtUtc });
            entity.Property(x => x.ExternalId).HasMaxLength(200).IsRequired();
            entity.Property(x => x.PayloadHash).HasMaxLength(128).IsRequired();
            entity.Property(x => x.IdempotencyKey).HasMaxLength(500).IsRequired();
            entity.Property(x => x.SourceSystem).HasMaxLength(100).IsRequired();
            entity.Property(x => x.QualityCode).HasMaxLength(50).IsRequired();
            entity.Property(x => x.TimestampOrigin).HasMaxLength(50).IsRequired();
            entity.HasIndex(x => new { x.EndpointId, x.ExternalId, x.ReceivedAtUtc });
        });

        modelBuilder.Entity<AuditRecord>(entity =>
        {
            entity.ToTable("AuditRecords");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Action).HasMaxLength(200).IsRequired();
            entity.Property(x => x.Actor).HasMaxLength(200).IsRequired();
            entity.Property(x => x.Target).HasMaxLength(500);
            entity.Property(x => x.Result).HasMaxLength(50).HasDefaultValue("Success");
            entity.Property(x => x.CorrelationId).HasMaxLength(128);
            entity.Property(x => x.OldValue).HasMaxLength(4000);
            entity.Property(x => x.NewValue).HasMaxLength(4000);
            entity.HasIndex(x => x.CreatedAtUtc);
        });

        modelBuilder.Entity<DeadLetterOutboxEntry>(entity =>
        {
            entity.ToTable("OutboxDeadLetters");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.TenantId).HasMaxLength(100).IsRequired();
            entity.Property(x => x.MessageType).HasMaxLength(500).IsRequired();
            entity.Property(x => x.PayloadJson).IsRequired();
            entity.Property(x => x.LastError).HasMaxLength(4000);
            entity.Property(x => x.Status).HasMaxLength(50).IsRequired();
            entity.HasIndex(x => new { x.TenantId, x.Status, x.FailedAtUtc });
        });

        // Role management (I2P-163)
        modelBuilder.Entity<PlatformRole>(entity =>
        {
            entity.ToTable("Roles");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Name).HasMaxLength(100).IsRequired();
            entity.Property(x => x.Description).HasMaxLength(500);
            entity.HasIndex(x => x.Name).IsUnique();
        });

        modelBuilder.Entity<PlatformPermission>(entity =>
        {
            entity.ToTable("Permissions");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Name).HasMaxLength(200).IsRequired();
            entity.Property(x => x.Description).HasMaxLength(500);
            entity.HasIndex(x => x.Name).IsUnique();
        });

        modelBuilder.Entity<RolePermission>(entity =>
        {
            entity.ToTable("RolePermissions");
            entity.HasKey(x => new { x.RoleId, x.PermissionId });
            entity.HasOne(x => x.Role)
                .WithMany(x => x.RolePermissions)
                .HasForeignKey(x => x.RoleId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(x => x.Permission)
                .WithMany(x => x.RolePermissions)
                .HasForeignKey(x => x.PermissionId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // User administration (I2P-175)
        modelBuilder.Entity<PlatformUser>(entity =>
        {
            entity.ToTable("Users");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.UserName).HasMaxLength(200).IsRequired();
            entity.Property(x => x.PasswordHash).HasMaxLength(500).IsRequired();
            entity.Property(x => x.DisplayName).HasMaxLength(200);
            entity.Property(x => x.TenantId).HasMaxLength(100).IsRequired();
            entity.Property(x => x.Email).HasMaxLength(256);
            entity.Property(x => x.ThemePreference).HasMaxLength(32);
            entity.Property(x => x.LanguagePreference).HasMaxLength(8);
            entity.Property(x => x.ConnectorViewPreference).HasMaxLength(16);
            entity.HasIndex(x => x.UserName).IsUnique();
            entity.HasIndex(x => x.TenantId);
        });

        modelBuilder.Entity<UserRole>(entity =>
        {
            entity.ToTable("UserRoles");
            entity.HasKey(x => new { x.UserId, x.RoleId });
            entity.HasOne(x => x.User)
                .WithMany(x => x.UserRoles)
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(x => x.Role)
                .WithMany()
                .HasForeignKey(x => x.RoleId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // Module registration (I2P-166)
        modelBuilder.Entity<PlatformModule>(entity =>
        {
            entity.ToTable("Modules");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.ClientId).HasMaxLength(200).IsRequired();
            entity.Property(x => x.ClientSecretHash).HasMaxLength(500).IsRequired();
            entity.Property(x => x.Name).HasMaxLength(200).IsRequired();
            entity.Property(x => x.Scopes).HasMaxLength(2000);
            entity.HasIndex(x => x.ClientId).IsUnique();
        });

        modelBuilder.Entity<HttpApiConnectorInstance>(entity =>
        {
            entity.ToTable("HttpApiConnectorInstances");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.TenantId).HasMaxLength(100).IsRequired();
            entity.Property(x => x.Name).HasMaxLength(200).IsRequired();
            entity.Property(x => x.Status).HasConversion<string>().HasMaxLength(50).IsRequired();
            entity.Property(x => x.SourceKind).HasConversion<string>().HasMaxLength(50).IsRequired();
            entity.Property(x => x.OperationMethod).HasMaxLength(16).IsRequired();
            entity.Property(x => x.OperationPath).HasMaxLength(2000).IsRequired();
            entity.Property(x => x.DestinationUrl).HasMaxLength(2000).IsRequired();
            entity.Property(x => x.HttpMethod).HasMaxLength(16).IsRequired();
            entity.Property(x => x.QueryParametersJson).IsRequired();
            entity.Property(x => x.AuthScheme).HasConversion<string>().HasMaxLength(50).IsRequired();
            entity.Property(x => x.CredentialSecretReference).HasMaxLength(500);
            entity.Property(x => x.ApiKeyHeaderName).HasMaxLength(200);
            entity.Property(x => x.TokenEndpointUrl).HasMaxLength(2000);
            entity.Property(x => x.NetworkPathKind).HasConversion<string>().HasMaxLength(50).IsRequired();
            entity.Property(x => x.ProvisionedRouteId).HasMaxLength(200);
            entity.Property(x => x.ApprovalFingerprint).HasMaxLength(128);
            entity.Property(x => x.ApprovedBy).HasMaxLength(200);
            entity.Property(x => x.LastTestContentType).HasMaxLength(200);
            entity.Property(x => x.LastTestMappingOutline).HasMaxLength(4000);
            entity.Property(x => x.CreatedBy).HasMaxLength(200).IsRequired();
            entity.HasIndex(x => new { x.TenantId, x.Name });
            entity.HasIndex(x => new { x.TenantId, x.Status });
        });

        // MassTransit EF transactional outbox + inbox (D1 option a)
        modelBuilder.AddInboxStateEntity();
        modelBuilder.AddOutboxMessageEntity();
        modelBuilder.AddOutboxStateEntity();
    }
}

/// <summary>Admin-visible dead-letter records when bus outbox delivery exhausts retries.</summary>
public sealed class DeadLetterOutboxEntry
{
    public Guid Id { get; set; }
    public Guid? OutboxMessageId { get; set; }
    public string TenantId { get; set; } = string.Empty;
    public string MessageType { get; set; } = string.Empty;
    public string PayloadJson { get; set; } = string.Empty;
    public string? LastError { get; set; }
    public int AttemptCount { get; set; }
    public DateTimeOffset FailedAtUtc { get; set; }
    public string Status { get; set; } = DeadLetterStatuses.DeadLettered;
    public DateTimeOffset? RequeuedAtUtc { get; set; }
}

public static class DeadLetterStatuses
{
    public const string DeadLettered = "DeadLettered";
    public const string Requeued = "Requeued";
}
