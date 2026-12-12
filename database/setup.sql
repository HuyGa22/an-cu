-- Mở trong SSMS và chạy toàn bộ tập lệnh. Có thể chạy lại an toàn.
IF DB_ID(N'AnCuDemo') IS NULL EXEC(N'CREATE DATABASE AnCuDemo');
GO
USE AnCuDemo;
GO
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET QUOTED_IDENTIFIER ON;
SET NUMERIC_ROUNDABORT OFF;
GO
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.Rooms', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Rooms (
        id int IDENTITY PRIMARY KEY,
        code nvarchar(20) NOT NULL UNIQUE,
        zone nvarchar(40) NOT NULL,
        area decimal(6,1) NOT NULL CHECK (area > 0),
        rent int NOT NULL CHECK (rent > 0),
        maintenance bit NOT NULL DEFAULT 0,
        note nvarchar(300) NOT NULL DEFAULT N''
    );
    CREATE TABLE dbo.Tenants (
        id int IDENTITY PRIMARY KEY,
        name nvarchar(100) NOT NULL,
        phone varchar(20) NOT NULL UNIQUE,
        email nvarchar(150) NOT NULL DEFAULT N'',
        note nvarchar(300) NOT NULL DEFAULT N''
    );
    CREATE TABLE dbo.Leases (
        id int IDENTITY PRIMARY KEY,
        roomId int NOT NULL REFERENCES dbo.Rooms(id),
        tenantId int NOT NULL REFERENCES dbo.Tenants(id),
        startDate date NOT NULL,
        endDate date NOT NULL,
        rent int NOT NULL CHECK (rent > 0),
        deposit int NOT NULL CHECK (deposit >= 0),
        closedOn date NULL,
        CHECK (endDate >= startDate), CHECK (closedOn >= startDate)
    );
    CREATE UNIQUE INDEX UX_Leases_ActiveRoom ON dbo.Leases(roomId) WHERE closedOn IS NULL;
    CREATE UNIQUE INDEX UX_Leases_ActiveTenant ON dbo.Leases(tenantId) WHERE closedOn IS NULL;
    CREATE INDEX IX_Leases_Tenant ON dbo.Leases(tenantId);
    CREATE TABLE dbo.Bills (
        id int IDENTITY PRIMARY KEY,
        leaseId int NOT NULL REFERENCES dbo.Leases(id),
        period date NOT NULL CHECK (DAY(period) = 1),
        dueDate date NOT NULL,
        rent int NOT NULL CHECK (rent > 0),
        electric int NOT NULL CHECK (electric BETWEEN 0 AND 1000000),
        water int NOT NULL CHECK (water BETWEEN 0 AND 1000000),
        extra int NOT NULL CHECK (extra >= 0),
        total AS (CONVERT(bigint, rent) + CONVERT(bigint, electric) * 3500 + CONVERT(bigint, water) * 15000 + extra) PERSISTED,
        paidOn date NULL,
        CHECK (dueDate >= period),
        CONSTRAINT UQ_Bills_LeasePeriod UNIQUE (leaseId, period)
    );
    CREATE INDEX IX_Bills_Period ON dbo.Bills(period);
END;
IF OBJECT_ID(N'dbo.CK_Tenants_Phone', N'C') IS NULL
BEGIN
    ALTER TABLE dbo.Tenants WITH CHECK ADD CONSTRAINT CK_Tenants_Phone CHECK (
        DATALENGTH(phone) = 10
        AND phone COLLATE Latin1_General_100_BIN2 LIKE '0[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
        AND phone <> '0000000000'
    );
END;
COMMIT;
GO


