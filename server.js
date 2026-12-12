const express = require('express');
const sql = require('mssql/msnodesqlv8');
const path = require('node:path');

const app = express();
const port = Number(process.env.PORT || 3000);
const server = process.env.SQL_SERVER || 'localhost';
const database = process.env.SQL_DATABASE || 'AnCuDemo';
const pool = new sql.ConnectionPool({ connectionString:
    `Driver={ODBC Driver 18 for SQL Server};Server={${server}};Database={${database}};Trusted_Connection=Yes;Encrypt=Yes;TrustServerCertificate=Yes;`
});
pool.on('error', error => console.error('SQL Server:', error.message));

const vietnamTime = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
});
const today = () => vietnamTime.format(new Date());
const dateColumn = (name) => `CONVERT(char(10), ${name}, 23) AS ${name.split('.').pop()}`;

class RequestError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}
const bad = (message, status) => { throw new RequestError(message, status); };
const str = (label, length, optional = false) => value => {
    const result = typeof value === 'string' ? value.trim() : '';
    if ((!result && !optional) || result.length > length) {
        bad(`${label} phải có ${optional ? 'tối đa' : 'từ 1 đến'} ${length} ký tự.`);
    }
    return [sql.NVarChar(length), result];
};
const num = (label, min = 0, max = 2147483647, decimal = false) => value => {
    const numericString = typeof value === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim());
    const result = typeof value === 'number' || numericString ? Number(value) : NaN;
    if (!Number.isFinite(result) || result < min || result > max
        || (decimal ? !Number.isInteger(result * 10) : !Number.isInteger(result))) {
        bad(`${label} phải là ${decimal ? 'số có tối đa một chữ số thập phân' : 'số nguyên'} từ ${min} đến ${max}.`);
    }
    return [decimal ? sql.Decimal(6, 1) : sql.Int, result];
};
const date = label => value => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) bad(`${label} không hợp lệ.`);
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value
        || value < '1900-01-01' || value > '9999-12-31') bad(`${label} không hợp lệ.`);
    return [sql.Date, parsed];
};
const fields = {
    rooms: {
        code: str('Mã phòng', 20), zone: str('Khu vực', 40), area: num('Diện tích', 0.1, 99999.9, true),
        rent: num('Giá thuê', 1),
        maintenance: value => {
            if (value !== undefined && ![true, false, 'true', 'false'].includes(value)) bad('Tình trạng bảo trì không hợp lệ.');
            return [sql.Bit, value === true || value === 'true'];
        },
        note: str('Ghi chú', 300, true)
    },
    tenants: {
        name: str('Họ và tên', 100),
        phone: value => {
            const phone = typeof value === 'string' ? value.trim() : '';
            if (!/^0[0-9]{9}$/.test(phone) || phone === '0000000000') {
                bad('Số điện thoại phải có đúng 10 chữ số, bắt đầu bằng 0 và khác 0000000000.');
            }
            return [sql.VarChar(20), phone];
        },
        email: value => {
            const input = str('Email', 150, true)(value);
            if (input[1] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input[1])) bad('Địa chỉ email không hợp lệ.');
            return input;
        },
        note: str('Ghi chú', 300, true)
    },
    leases: {
        roomId: num('Phòng', 1), tenantId: num('Khách thuê', 1), startDate: date('Ngày bắt đầu'),
        endDate: date('Ngày kết thúc'), deposit: num('Tiền cọc')
    },
    bills: {
        leaseId: num('Hợp đồng', 1), period: date('Kỳ hóa đơn'), dueDate: date('Hạn thanh toán'),
        electric: num('Số điện', 0, 1000000), water: num('Số nước', 0, 1000000), extra: num('Phí khác')
    }
};
const tables = { rooms: 'Rooms', tenants: 'Tenants', leases: 'Leases', bills: 'Bills' };
const parse = (definition, data) => Object.fromEntries(
    Object.entries(definition).map(([key, validate]) => [key, validate(data?.[key])])
);

async function query(connection, statement, params = {}) {
    const request = new sql.Request(connection);
    for (const [key, [type, value]] of Object.entries(params)) request.input(key, type, value);
    return (await request.query(statement)).recordset;
}
async function transaction(operation) {
    const tx = new sql.Transaction(pool);
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
        const result = await operation(tx);
        await tx.commit();
        return result;
    } catch (error) {
        await tx.rollback().catch(() => {});
        throw error;
    }
}

app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));
for (const [route, dir] of [
    ['icons', 'lucide-static/font'], ['fonts', '@fontsource/be-vietnam-pro']
]) app.use('/vendor/' + route, express.static(path.join(__dirname, 'node_modules', dir)));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/data', async (_req, res) => {
    const [rooms, tenants, leases, bills] = await Promise.all([
        query(pool, `SELECT r.*, CASE WHEN l.id IS NOT NULL THEN 'occupied'
            WHEN r.maintenance=1 THEN 'maintenance' ELSE 'vacant' END status
            FROM dbo.Rooms r LEFT JOIN dbo.Leases l ON r.id=l.roomId AND l.closedOn IS NULL ORDER BY r.code`),
        query(pool, 'SELECT * FROM dbo.Tenants ORDER BY name'),
        query(pool, `SELECT l.id, l.roomId, l.tenantId, l.rent, l.deposit, r.code, t.name,
            ${['startDate', 'endDate', 'closedOn'].map(dateColumn).join(', ')}
            FROM dbo.Leases l JOIN dbo.Rooms r ON r.id=l.roomId JOIN dbo.Tenants t ON t.id=l.tenantId ORDER BY l.id DESC`),
        query(pool, `SELECT b.id, b.leaseId, b.rent, b.electric, b.water, b.extra, b.total, r.code, t.name,
            ${['period', 'dueDate', 'paidOn'].map(dateColumn).join(', ')}
            FROM dbo.Bills b JOIN dbo.Leases l ON l.id=b.leaseId JOIN dbo.Rooms r ON r.id=l.roomId
            JOIN dbo.Tenants t ON t.id=l.tenantId ORDER BY b.period DESC, b.id DESC`)
    ]);
    res.json({ today: today(), rooms, tenants, leases, bills });
});

async function writeRecord(connection, table, params, id) {
    const names = Object.keys(params);
    if (id) {
        const [updated] = await query(connection, `UPDATE dbo.${table} SET
            ${names.map(key => key + '=@' + key).join(', ')} OUTPUT inserted.id WHERE id=@id`,
            { ...params, id });
        if (!updated) bad('Không tìm thấy bản ghi.', 404);
        return updated.id;
    }
    const [created] = await query(connection, `INSERT dbo.${table} (${names.join(', ')})
        OUTPUT inserted.id VALUES (${names.map(key => '@' + key).join(', ')})`, params);
    return created.id;
}

app.post('/api/:entity', async (req, res) => {
    const { entity } = req.params;
    if (!Object.hasOwn(fields, entity)) bad('Không tìm thấy chức năng.', 404);
    const params = parse(fields[entity], req.body);
    const id = await transaction(async tx => {
        if (entity === 'leases') {
            const { startDate, endDate } = req.body;
            if (endDate < startDate || startDate > today() || endDate < today()) {
                bad('Hợp đồng phải bắt đầu chậm nhất hôm nay và còn hạn tại ngày lập.');
            }
            const [room] = await query(tx, `SELECT r.rent, r.maintenance,
                (SELECT COUNT(*) FROM dbo.Leases l WHERE l.roomId=r.id AND l.closedOn IS NULL) occupied
                FROM dbo.Rooms r WITH (UPDLOCK) WHERE r.id=@roomId`, { roomId: params.roomId });
            if (!room || room.maintenance || room.occupied) bad('Chỉ lập hợp đồng cho phòng còn trống.', 409);
            const [tenant] = await query(tx, `SELECT t.id,
                (SELECT COUNT(*) FROM dbo.Leases l WHERE l.tenantId=t.id AND l.closedOn IS NULL) renting
                FROM dbo.Tenants t WITH (UPDLOCK) WHERE t.id=@tenantId`, { tenantId: params.tenantId });
            if (!tenant || tenant.renting) bad('Khách thuê đang có hợp đồng hoặc không tồn tại.', 409);
            const [previous] = await query(tx, `SELECT TOP 1 id FROM dbo.Leases
                WHERE (roomId=@roomId OR tenantId=@tenantId) AND closedOn > @startDate`,
                { roomId: params.roomId, tenantId: params.tenantId, startDate: params.startDate });
            if (previous) bad('Ngày bắt đầu phải từ ngày kết thúc hợp đồng trước của phòng hoặc khách.', 409);
            params.rent = [sql.Int, room.rent];
        }
        if (entity === 'bills') {
            const { period, dueDate } = req.body;
            if (!period.endsWith('-01') || dueDate < period || period > today()) {
                bad('Kỳ hóa đơn phải là ngày đầu của tháng hiện tại hoặc tháng trước. Hạn thu phải từ ngày đầu kỳ.');
            }
            const [lease] = await query(tx, `SELECT rent, ${dateColumn('startDate')}, ${dateColumn('closedOn')}
                FROM dbo.Leases WHERE id=@leaseId`, { leaseId: params.leaseId });
            if (!lease || lease.startDate.slice(0, 7) > period.slice(0, 7)
                || (lease.closedOn && lease.closedOn.slice(0, 7) < period.slice(0, 7))) {
                bad('Hợp đồng không có hiệu lực trong kỳ đã chọn.');
            }
            params.rent = [sql.Int, lease.rent];
        }
        return writeRecord(tx, tables[entity], params);
    });
    res.status(201).json({ id });
});

app.put('/api/:entity/:id', async (req, res) => {
    const { entity } = req.params;
    const id = num('Mã bản ghi', 1)(req.params.id);
    const edits = {
        rooms: fields.rooms,
        tenants: fields.tenants,
        leases: { endDate: fields.leases.endDate, deposit: fields.leases.deposit },
        bills: { dueDate: fields.bills.dueDate, electric: fields.bills.electric, water: fields.bills.water, extra: fields.bills.extra }
    };
    const definition = Object.hasOwn(edits, entity) ? edits[entity] : null;
    if (!definition) bad('Chức năng cập nhật không hợp lệ.', 404);
    const params = parse(definition, req.body);
    if (entity === 'rooms' && req.body?.maintenance === undefined) delete params.maintenance;
    await transaction(async tx => {
        if (entity === 'rooms' && params.maintenance?.[1]) {
            await query(tx, 'SELECT id FROM dbo.Rooms WITH (UPDLOCK) WHERE id=@id', { id });
            const active = await query(tx, 'SELECT id FROM dbo.Leases WHERE roomId=@id AND closedOn IS NULL', { id });
            if (active.length) bad('Cần kết thúc hợp đồng trước khi bảo trì phòng.', 409);
        }
        if (entity === 'leases') {
            const [lease] = await query(tx, `SELECT ${dateColumn('startDate')}, closedOn
                FROM dbo.Leases WITH (UPDLOCK) WHERE id=@id`, { id });
            if (!lease) bad('Không tìm thấy hợp đồng.', 404);
            if (lease.closedOn || req.body.endDate < lease.startDate) bad('Ngày kết thúc không hợp lệ hoặc hợp đồng đã kết thúc.', 409);
        }
        if (entity === 'bills') {
            const [bill] = await query(tx, `SELECT paidOn, ${dateColumn('period')}
                FROM dbo.Bills WITH (UPDLOCK) WHERE id=@id`, { id });
            if (!bill) bad('Không tìm thấy hóa đơn.', 404);
            if (bill.paidOn) bad('Hóa đơn đã thanh toán không thể chỉnh sửa.', 409);
            if (req.body.dueDate < bill.period) bad('Hạn thu phải từ ngày đầu kỳ.');
        }
        await writeRecord(tx, tables[entity], params, id);
    });
    res.status(204).end();
});

const actions = {
    'leases/close': ['Leases', 'closedOn'],
    'bills/pay': ['Bills', 'paidOn']
};
app.post('/api/:entity/:id/:action', async (req, res) => {
    const key = req.params.entity + '/' + req.params.action;
    if (!Object.hasOwn(actions, key)) bad('Không tìm thấy chức năng.', 404);
    const [table, column] = actions[key];
    const id = num('Mã bản ghi', 1)(req.params.id);
    const todayParam = date('Ngày ghi nhận')(today());
    const payment = key === 'bills/pay';
    const params = { id, today: todayParam };
    if (payment) {
        const [, total] = num('Số tiền xác nhận', 1, Number.MAX_SAFE_INTEGER)(req.body?.total);
        params.total = [sql.BigInt, total];
    }
    const result = await query(pool, `UPDATE dbo.${table} SET ${column}=@today
        OUTPUT inserted.id WHERE id=@id AND ${column} IS NULL${payment ? ' AND total=@total' : ''}`, params);
    if (payment && !result.length) {
        bad('Hóa đơn đã thay đổi hoặc đã được thanh toán. Đóng hộp thoại và kiểm tra lại số tiền trước khi xác nhận.', 409);
    }
    if (!result.length) bad('Bản ghi không tồn tại hoặc thao tác đã được ghi nhận.', 409);
    res.status(204).end();
});

app.delete('/api/:entity/:id', async (req, res) => {
    const { entity } = req.params;
    if (!['rooms', 'tenants', 'bills'].includes(entity)) bad('Chức năng xóa không hợp lệ.', 404);
    const id = num('Mã bản ghi', 1)(req.params.id);
    const result = await query(pool, `DELETE FROM dbo.${tables[entity]} OUTPUT deleted.id
        WHERE id=@id ${entity === 'bills' ? 'AND paidOn IS NULL' : ''}`, { id });
    if (!result.length) bad('Bản ghi không tồn tại hoặc hóa đơn đã được thanh toán.', 409);
    res.status(204).end();
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Không tìm thấy chức năng.' }));
app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
    if ([2601, 2627].includes(error.number)) return res.status(409).json({
        error: 'Dữ liệu bị trùng. Hãy kiểm tra mã phòng, số điện thoại, hợp đồng đang mở hoặc kỳ hóa đơn.'
    });
    if (error.number === 547) return res.status(409).json({ error: 'Bản ghi đang được liên kết hoặc vi phạm quy tắc dữ liệu.' });
    if (error.number === 1205) return res.status(409).json({ error: 'Dữ liệu vừa được cập nhật. Hãy tải lại và thử lại.' });
    if (error.status === 400) return res.status(400).json({ error: 'Dữ liệu gửi lên không hợp lệ.' });
    console.error(error);
    res.status(500).json({ error: 'Không thể xử lý yêu cầu. Hãy kiểm tra kết nối SQL Server.' });
});

pool.connect().then(() => {
    const listener = app.listen(port, '127.0.0.1');
    listener.on('listening', () => {
        console.log(`An Cư · http://127.0.0.1:${listener.address().port} · SQL Server ${server} / ${database}`);
    });
    listener.on('error', async error => {
        console.error('Không mở được cổng web:', error.message);
        await pool.close();
        process.exitCode = 1;
    });
}).catch(error => {
    console.error('Không kết nối được SQL Server:', error.message);
    process.exitCode = 1;
});

