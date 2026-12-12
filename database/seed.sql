USE AnCuDemo;
GO
SET XACT_ABORT ON;
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ARITHABORT ON;
GO
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.DemoSeed', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DemoSeed (seededAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
    DECLARE @today date = CONVERT(date, SYSDATETIMEOFFSET() AT TIME ZONE 'SE Asia Standard Time');
    DECLARE @month date = DATEFROMPARTS(YEAR(@today), MONTH(@today), 1);
    DECLARE @old date = DATEADD(month, -5, @month);
    INSERT dbo.Rooms (code,zone,area,rent,maintenance,note) VALUES
    (N'A.101',N'Dãy A',24,2800000,0,N'Có cửa sổ, tầng trệt'),(N'A.102',N'Dãy A',26,3000000,0,N''),
    (N'A.103',N'Dãy A',22,2600000,0,N''),(N'A.104',N'Dãy A',28,3200000,0,N'Có ban công'),
    (N'A.201',N'Dãy A',30,3500000,0,N''),(N'A.202',N'Dãy A',26,3100000,0,N''),
    (N'B.101',N'Dãy B',22,2500000,0,N''),(N'B.102',N'Dãy B',24,2700000,0,N''),
    (N'B.103',N'Dãy B',24,2700000,0,N''),(N'B.104',N'Dãy B',26,2900000,0,N''),
    (N'B.201',N'Dãy B',32,3600000,0,N''),(N'B.202',N'Dãy B',30,3400000,1,N'Đang sơn lại phòng');
    DECLARE @demoTenants TABLE (
        rn int PRIMARY KEY,
        name nvarchar(100) NOT NULL,
        phone varchar(20) NOT NULL,
        email nvarchar(150) NOT NULL UNIQUE
    );
    INSERT @demoTenants (rn,name,phone,email) VALUES
    (1,N'Nguyễn Minh Anh','0325550101','minhanh@example.test'),
    (2,N'Trần Hoàng Nam','0345550123','hoangnam@example.test'),
    (3,N'Lê Thảo Vy','0375550146','thaovy@example.test'),
    (4,N'Phạm Quốc Huy','0525550162','quochuy@example.test'),
    (5,N'Võ Ngọc Linh','0705550184','ngoclinh@example.test'),
    (6,N'Đặng Gia Bảo','0815550135','giabao@example.test'),
    (7,N'Bùi Thanh Hà','0865550178','thanhha@example.test'),
    (8,N'Đỗ Tuấn Kiệt','0935550197','tuankiet@example.test');
    INSERT dbo.Tenants (name,phone,email)
    SELECT name,phone,email FROM @demoTenants;
    WITH DemoRooms AS (
        SELECT id, rent, ROW_NUMBER() OVER (ORDER BY code) rn FROM dbo.Rooms
        WHERE code IN (N'A.101',N'A.102',N'A.103',N'A.104',N'A.201',N'B.101',N'B.102',N'B.201')
    ), DemoTenants AS (
        SELECT t.id, d.rn FROM dbo.Tenants t JOIN @demoTenants d ON d.phone=t.phone
    )
    INSERT dbo.Leases (roomId,tenantId,startDate,endDate,rent,deposit)
    SELECT r.id,t.id,@old,DATEADD(day,CASE r.rn WHEN 1 THEN 24 WHEN 3 THEN 8 ELSE 120 + 8*r.rn END,@today),r.rent,r.rent
    FROM DemoRooms r JOIN DemoTenants t ON r.rn=t.rn;
    WITH DemoLeases AS (
        SELECT l.id,l.rent,d.rn
        FROM dbo.Leases l JOIN dbo.Tenants t ON t.id=l.tenantId JOIN @demoTenants d ON d.phone=t.phone
    )
    INSERT dbo.Bills (leaseId,period,dueDate,rent,electric,water,extra,paidOn)
    SELECT l.id,DATEADD(month,m.n,@month),DATEADD(day, IIF(m.n=0 AND l.rn=7,3,14), DATEADD(month,m.n,@month)),
           l.rent, 30 + 5*l.rn + (m.n+5)*2, 3 + (l.rn % 5), 100000,
           CASE WHEN l.rn <= m.collected
                THEN IIF(m.n = 0 AND DAY(@today) < 3, @today, DATEADD(day,2,DATEADD(month,m.n,@month))) END
    FROM DemoLeases l CROSS JOIN (VALUES (-5,4),(-4,6),(-3,5),(-2,7),(-1,8),(0,6)) m(n,collected)
    WHERE l.rn <= CASE m.n WHEN -5 THEN 5 WHEN -4 THEN 6 WHEN -3 THEN 7 ELSE 8 END;
    INSERT dbo.DemoSeed DEFAULT VALUES;
END;
COMMIT;
GO
