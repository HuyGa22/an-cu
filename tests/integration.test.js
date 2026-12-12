const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { before, after, test } = require('node:test');

const root = path.join(__dirname, '..');
const instance = process.env.SQL_SERVER || 'localhost';
const database = 'AnCuTest_' + process.pid;
const temp = mkdtempSync(path.join(tmpdir(), 'an-cu-test-'));
let child;
let output = '';
let base;
let seed;
let seedDay;

function sql(...args) {
    execFileSync('sqlcmd', ['-S', instance, '-E', '-C', '-I', '-b', '-f', '65001', ...args], { encoding: 'utf8' });
}

before(async () => {
    const [setup, sample] = ['setup.sql', 'seed.sql'].map(name =>
        readFileSync(path.join(root, 'database', name), 'utf8')
    );
    const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
    seedDay = today.slice(0, 7) + '-01';
    const firstDaySample = sample.replace(/DECLARE @today date = [^;]+;/, `DECLARE @today date = '${seedDay}';`);
    assert.notEqual(firstDaySample, sample, 'Không đặt được ngày kiểm thử nạp mẫu đầu tháng.');
    const initialization = path.join(temp, 'test.sql');
    writeFileSync(initialization, [setup, firstDaySample, firstDaySample].join('\n').replaceAll('AnCuDemo', database), 'utf8');
    sql('-i', initialization);
    child = spawn(process.execPath, ['server.js'], {
        cwd: root, env: { ...process.env, SQL_DATABASE: database, PORT: '0' }, windowsHide: true
    });
    for (const stream of [child.stdout, child.stderr]) {
        stream.on('data', chunk => { output += chunk.toString(); });
    }
    const deadline = Date.now() + 15000;
    while (!base && Date.now() < deadline && child.exitCode === null) {
        base = output.match(/http:\/\/127\.0\.0\.1:[1-9]\d*/)?.[0];
        if (!base) await delay(50);
    }
    assert.ok(base, 'Máy chủ kiểm thử chưa sẵn sàng. ' + output);
    seed = await request('data');
});

after(async () => {
    try {
        if (child && child.exitCode === null && child.signalCode === null) {
            const stopped = once(child, 'exit');
            child.kill();
            await stopped;
        }
        sql('-d', 'master', '-Q', `IF DB_ID(N'${database}') IS NOT NULL DROP DATABASE [${database}];`);
    } finally {
        rmSync(temp, { recursive: true, force: true });
    }
});

async function request(route, { method = 'GET', body, status = 200, message } = {}) {
    const response = await fetch(base + '/api/' + route, {
        method, signal: AbortSignal.timeout(6000),
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = response.status === 204 ? null : await response.json();
    assert.equal(response.status, status, method + ' ' + route + ' · ' + JSON.stringify(result));
    if (message) assert.match(result.error, message);
    return result;
}
const create = (entity, body, status = 201, message) => request(entity, { method: 'POST', body, status, message });
const update = (entity, id, body, status = 204) => request(entity + '/' + id, { method: 'PUT', body, status });
const remove = (entity, id, status = 204) => request(entity + '/' + id, { method: 'DELETE', status });
const action = (suffix, id, entity, body, status = 204) =>
    request(entity + '/' + id + '/' + suffix, { method: 'POST', body, status });
const room = (code, overrides) => ({ code, zone: 'Dãy thử', area: 24.5, rent: 2700000, ...overrides });
const tenant = (phone, overrides) => ({ name: 'Khách kiểm thử', phone, email: 'qa@example.test', ...overrides });
function addDays(date, days) {
    return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
}
function nextMonth(date) {
    return new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 1)).toISOString().slice(0, 10);
}

test('Nạp dữ liệu hai lần, kiểm tra quan hệ, ngày thu và tài nguyên web', async () => {
    assert.deepEqual([seed.rooms.length, seed.tenants.length, seed.leases.length, seed.bills.length], [12, 8, 8, 42]);
    for (const row of seed.bills) {
        const lease = seed.leases.find(item => item.id === row.leaseId);
        assert.ok(lease);
        assert.equal(row.rent, lease.rent);
        assert.equal(Number(row.total), row.rent + row.electric * 3500 + row.water * 15000 + row.extra);
        if (row.paidOn) assert.ok(row.paidOn >= row.period && row.paidOn <= seedDay);
    }
    for (const asset of ['/', '/app.js', '/style.css', '/theme.js', '/vendor/fonts/400.css', '/vendor/icons/lucide.css']) {
        assert.equal((await fetch(base + asset)).status, 200, asset);
    }
    await request('nonexistent', { status: 404 });
    await request('rooms', { method: 'POST', status: 400 });
});

test('Phòng và khách thuê từ chối dữ liệu sai, sửa được và xóa khi chưa có lịch sử', async () => {
    for (const area of [0, -1, 2.15, '0x20']) await create('rooms', room('TEST', { area }), 400);
    await create('rooms', room('TEST', { maintenance: 'không rõ' }), 400);
    const { id: roomId } = await create('rooms', room('TEST-CRUD'));
    await create('rooms', room('TEST-CRUD'), 409);
    await update('rooms', roomId, room('TEST-CRUD', { maintenance: 'true' }));
    await update('rooms', roomId, room('TEST-CRUD', { rent: 3000000 }));
    assert.equal((await request('data')).rooms.find(row => row.id === roomId).status, 'maintenance');
    await remove('rooms', roomId);
    for (const phone of ['0000000000', '1900000021', '090000021', '09000000211', '09000000X1']) {
        await create('tenants', tenant(phone), 400);
    }
    await create('tenants', tenant('0900000021', { email: 'a@b@example.test' }), 400);
    await create('tenants', tenant(seed.tenants[0].phone), 409);
    const { id: tenantId } = await create('tenants', tenant('0900000021', { email: '' }));
    await update('tenants', tenantId, tenant('0900000022'));
    assert.equal((await request('data')).tenants.find(row => row.id === tenantId).phone, '0900000022');
    await remove('tenants', tenantId);
});

test('Hợp đồng và hóa đơn đi hết vòng đời, với yêu cầu đồng thời và xác nhận số tiền đã thay đổi', async () => {
    const { id: roomId } = await create('rooms', room('TEST-LEASE'));
    const { id: tenantId } = await create('tenants', tenant('0900000031'));
    const { today } = seed;
    const lease = { roomId, tenantId, startDate: today, endDate: addDays(today, 60), deposit: 1000000 };
    await create('leases', { ...lease, startDate: addDays(today, 1) }, 400);
    await create('leases', { ...lease, endDate: addDays(today, -1) }, 400);
    await update('rooms', roomId, room('TEST-LEASE', { maintenance: true }));
    await create('leases', lease, 409);
    await update('rooms', roomId, room('TEST-LEASE', { maintenance: false }));

    const results = await Promise.all(Array.from({ length: 3 }, () => fetch(base + '/api/leases', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lease)
    })));
    assert.deepEqual(results.map(response => response.status).sort(), [201, 409, 409]);
    const { id: leaseId } = await results.find(response => response.status === 201).json();
    await update('leases', leaseId, { endDate: addDays(today, 90), deposit: 1300000 });
    await remove('tenants', tenantId, 409);
    await remove('rooms', roomId, 409);
    await update('rooms', roomId, room('TEST-LEASE', { maintenance: true }), 409);
    await update('rooms', roomId, room('TEST-LEASE', { rent: 3000000 }));
    assert.equal((await request('data')).rooms.find(row => row.id === roomId).status, 'occupied');

    const period = today.slice(0, 7) + '-01';
    const bill = { leaseId, period, dueDate: addDays(today, 5), electric: 12, water: 3, extra: 50000 };
    await create('bills', { ...bill, period: addDays(period, 1) }, 400);
    await create('bills', { ...bill, period: nextMonth(today), dueDate: nextMonth(today) }, 400);
    await create('bills', { ...bill, period: addDays(period, -1).slice(0, 7) + '-01' }, 400);
    await create('bills', { ...bill, dueDate: addDays(period, -1) }, 400);
    const deleted = await create('bills', bill);
    await remove('bills', deleted.id);
    const { id: billId } = await create('bills', bill);
    await create('bills', bill, 409);
    const initial = (await request('data')).bills.find(row => row.id === billId);
    assert.equal(initial.rent, 2700000);
    assert.equal(Number(initial.total), 2837000);
    await update('bills', billId, { ...bill, electric: 1000000, water: 1000000 });
    const latest = (await request('data')).bills.find(row => row.id === billId);
    assert.equal(Number(latest.total), 18502750000);
    await action('pay', billId, 'bills', { total: initial.total }, 409);
    assert.equal((await request('data')).bills.find(row => row.id === billId).paidOn, null);
    await action('pay', billId, 'bills', { total: latest.total });
    await action('pay', billId, 'bills', { total: latest.total }, 409);
    await update('bills', billId, bill, 409);
    await remove('bills', billId, 409);
    await action('close', leaseId, 'leases');
    await action('close', leaseId, 'leases', undefined, 409);
    const final = await request('data');
    assert.equal(final.rooms.find(row => row.id === roomId).status, 'vacant');
    assert.equal(final.leases.find(row => row.id === leaseId).closedOn, today);
    assert.equal(final.bills.find(row => row.id === billId).paidOn, today);
});

test('Hợp đồng đã đóng bảo toàn lịch sử và cho phép thu khoản còn nợ', async () => {
    const { id: roomId } = await create('rooms', room('TEST-HISTORY'));
    const { id: tenantId } = await create('tenants', tenant('0900000041'));
    const { today } = seed;
    const currentPeriod = today.slice(0, 7) + '-01';
    const closedOn = addDays(currentPeriod, -1);
    const period = closedOn.slice(0, 7) + '-01';
    const lease = { roomId, tenantId, startDate: period, endDate: addDays(today, 60), deposit: 0 };
    const { id: leaseId } = await create('leases', lease);
    sql('-d', database, '-Q', `UPDATE dbo.Leases SET closedOn='${closedOn}' WHERE id=${leaseId};`);
    await update('leases', leaseId, { endDate: addDays(today, 90), deposit: 0 }, 409);
    await create('leases', lease, 409);
    await create('leases', { ...lease, startDate: currentPeriod });
    const bill = { leaseId, period, dueDate: today, electric: 0, water: 0, extra: 0 };
    await create('bills', { ...bill, period: currentPeriod }, 400);
    const { id: billId } = await create('bills', bill);
    await action('pay', billId, 'bills', undefined, 400);
    await action('pay', billId, 'bills', { total: 2700000 });
    const final = await request('data');
    assert.equal(final.leases.find(row => row.id === leaseId).closedOn, closedOn);
    assert.equal(final.bills.find(row => row.id === billId).paidOn, today);
});
