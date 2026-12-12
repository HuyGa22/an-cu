'use strict';
const el = id => document.getElementById(id);
const main = el('main'), dialog = el('dialog'), form = el('form');
const enc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const icon = name => `<i class="icon icon-${name}" aria-hidden="true"></i>`;
const vn = new Intl.NumberFormat('vi-VN');
const money = value => vn.format(value) + ' ₫';
const shortMoney = value => value >= 1e6
    ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value / 1e6) + ' tr ₫' : money(value);
const dmy = date => date ? date.split('-').reverse().join('/') : '—';
const monthLabel = date => date.slice(5, 7) + '/' + date.slice(0, 4);
const numberId = (prefix, id) => prefix + '-' + String(id).padStart(3, '0');
const sum = rows => rows.reduce((total, row) => total + Number(row.total), 0);
const normalize = value => String(value).toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
const pages = {
    overview: { label: 'Tổng quan', icon: 'layout-dashboard', desc: 'Theo dõi tình trạng phòng, hợp đồng và dòng tiền.' },
    rooms: { label: 'Phòng trọ', icon: 'door-open', desc: 'Theo dõi phòng trống, giá thuê và lịch bảo trì.', create: 'Thêm phòng', search: 'Mã phòng, khu vực…' },
    tenants: { label: 'Khách thuê', icon: 'users-round', desc: 'Quản lý thông tin liên hệ và tình trạng thuê.', create: 'Thêm khách', search: 'Tên, điện thoại, email…' },
    leases: { label: 'Hợp đồng', icon: 'file-text', desc: 'Lập hợp đồng, gia hạn và ghi nhận trả phòng.', create: 'Lập hợp đồng', search: 'Mã hợp đồng, phòng, khách…' },
    bills: { label: 'Hóa đơn', icon: 'receipt-text', desc: 'Lập hóa đơn định kỳ, ghi nhận thanh toán và theo dõi công nợ.', create: 'Lập hóa đơn', search: 'Mã hóa đơn, phòng, khách…' },
    system: { label: 'Thiết kế hệ thống', icon: 'workflow', desc: 'Phân tích và thiết kế hệ thống thông tin cho nghiệp vụ quản lý phòng trọ.' }
};
const statuses = {
    occupied: ['Đang thuê', 'green'], vacant: ['Còn trống', 'amber'], maintenance: ['Bảo trì', 'blue'],
    renting: ['Đang thuê', 'green'], inactive: ['Chưa thuê', 'gray'],
    active: ['Còn hiệu lực', 'green'], expiring: ['Sắp hết hạn', 'amber'],
    expired: ['Hết hạn · chưa đóng', 'red'], closed: ['Đã kết thúc', 'gray'],
    paid: ['Đã thanh toán', 'green'], unpaid: ['Chờ thanh toán', 'amber'], overdue: ['Quá hạn', 'red']
};
const badge = status => `<span class="badge ${statuses[status][1]}">${statuses[status][0]}</span>`;
let data = null;
let page = 'overview';
let filters = {};
let dialogOperation = null;
let saving = false;
let toastTimeout;

async function api(url, method = 'GET', body) {
    const response = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store'
    });
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) {
        const error = new Error(result.error || 'Yêu cầu chưa được thực hiện.');
        error.status = response.status;
        throw error;
    }
    return result;
}
async function refresh() {
    try {
        data = await api('/api/data');
    } catch (error) {
        el('connection-dot').classList.remove('online');
        el('connection-text').textContent = 'Mất kết nối SQL Server';
        throw error;
    }
    el('connection-dot').classList.add('online');
    el('connection-text').textContent = 'SQL Server đã kết nối';
    el('today').textContent = dmy(data.today);
}

function themeButton() {
    const dark = document.documentElement.dataset.theme === 'dark';
    const label = dark ? 'Bật giao diện sáng' : 'Bật giao diện tối';
    el('theme').innerHTML = icon(dark ? 'sun' : 'moon');
    el('theme').title = label;
    el('theme').setAttribute('aria-label', label);
}
el('theme').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('ancu-theme', theme); } catch {}
    themeButton();
});
themeButton();

const navigation = id => `<a href="#${id}" class="nav-link">${icon(pages[id].icon)}${pages[id].label}</a>`;
el('nav').innerHTML = `<p class="nav-label">Không gian làm việc</p>
    ${['overview', 'rooms', 'tenants', 'leases', 'bills'].map(navigation).join('')}
    <p class="nav-label">Đồ án</p>${navigation('system')}`;
function menu(open, focusBack = false) {
    el('sidebar').classList.toggle('open', open);
    el('veil').hidden = !open;
    el('menu').setAttribute('aria-expanded', open);
    el('menu').setAttribute('aria-label', open ? 'Đóng menu' : 'Mở menu');
    if (open) el('nav').querySelector('[aria-current=page]')?.focus();
    if (focusBack) el('menu').focus();
}
el('menu').addEventListener('click', () => {
    const open = el('sidebar').classList.contains('open');
    menu(!open, open);
});
el('veil').addEventListener('click', () => menu(false, true));
el('sidebar').addEventListener('click', event => { if (event.target.closest('a')) menu(false); });
window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && el('sidebar').classList.contains('open')) menu(false, true);
});
window.addEventListener('hashchange', () => {
    render();
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
});
document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault();
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: 'start' });
});
const leaseStatus = lease => {
    if (lease.closedOn) return 'closed';
    const days = (Date.parse(lease.endDate) - Date.parse(data.today)) / 864e5;
    return days < 0 ? 'expired' : days <= 30 ? 'expiring' : 'active';
};
const billStatus = bill => bill.paidOn ? 'paid' : bill.dueDate < data.today ? 'overdue' : 'unpaid';
const tenantStatus = tenant => data.leases.some(lease => lease.tenantId === tenant.id && !lease.closedOn) ? 'renting' : 'inactive';
const statusOf = { rooms: row => row.status, tenants: tenantStatus, leases: leaseStatus, bills: billStatus };
const currentMonth = () => data.today.slice(0, 7);
function periods(count) {
    const now = new Date(data.today);
    return Array.from({ length: count }, (_, index) =>
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - count + index + 1, 1)).toISOString().slice(0, 7));
}
function title({ label, desc }, action = '') {
    return `<div class="page-title"><div><h1>${label}</h1><p>${desc}</p></div>${action}</div>`;
}
function actionButton(action, label, glyph, style = 'primary') {
    return `<button type="button" class="button ${style}" data-action="${action}">${icon(glyph)}${label}</button>`;
}
function rowButton(action, id, label, glyph, danger = false) {
    return `<button type="button" class="icon-button${danger ? ' danger' : ''}" data-action="${action}" data-id="${id}" title="${enc(label)}" aria-label="${enc(label)}">${icon(glyph)}</button>`;
}
function table(headers, rows, caption) {
    return `<div class="table-scroll" tabindex="0" role="region" aria-label="${caption}"><table aria-label="${caption}"><thead><tr>
        ${headers.map(header => `<th scope="col">${header}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
const cell = (name, glyph, color = 'green') => `<span class="cell"><span class="tile ${color}">${icon(glyph)}</span><strong>${enc(name)}</strong></span>`;
const tableRows = (rows, cols) => rows.length ? rows.map(cells => `<tr>${cells.map(content => `<td>${content}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${cols}" class="empty-state" style="text-align:center">Không có dữ liệu phù hợp.</td></tr>`;


function dashboard() {
    const occupied = data.rooms.filter(room => room.status === 'occupied').length;
    const vacant = data.rooms.filter(room => room.status === 'vacant').length;
    const maintenance = data.rooms.length - occupied - vacant;
    const rate = data.rooms.length ? occupied / data.rooms.length * 100 : 0;
    const available = data.rooms.length ? (occupied + vacant) / data.rooms.length * 100 : 0;
    const month = currentMonth();
    const paid = data.bills.filter(bill => bill.paidOn);
    const received = sum(paid.filter(bill => bill.paidOn.startsWith(month)));
    const outstanding = data.bills.filter(bill => !bill.paidOn);
    const overdue = outstanding.filter(bill => billStatus(bill) === 'overdue');
    const recentBills = data.bills.slice(0, 5);
    const kpis = [
        ['rooms', 'door-open', 'green', 'Tổng số phòng', data.rooms.length, vacant + ' phòng còn trống'],
        ['rooms?status=occupied', 'key-round', 'amber', 'Phòng đang thuê', occupied, Math.round(rate) + '% tỷ lệ lấp đầy'],
        ['bills?status=paid&paidMonth=' + month, 'wallet', 'blue', 'Thu tháng này', shortMoney(received), 'Theo ngày thanh toán'],
        ['bills?status=outstanding', 'circle-alert', 'red', 'Tổng công nợ', shortMoney(sum(outstanding)), overdue.length + ' hóa đơn quá hạn']
    ];
    const months = periods(6);
    const amounts = months.map(period => sum(paid.filter(bill => bill.paidOn.startsWith(period))));
    const max = Math.max(4e6, Math.ceil(Math.max(...amounts) / 4e6) * 4e6);
    const bars = months.map((period, i) => `<div class="bar-slot"><button type="button" class="bar ${period === month ? 'current' : ''}" data-action="revenue-month" data-period="${period}"
        style="--height:${amounts[i] / max * 100}%" aria-label="Tiền đã thu ${monthLabel(period)}: ${money(amounts[i])}">
        <span class="bar-tip" aria-hidden="true">${money(amounts[i])}</span></button></div>`).join('');
    return `${title(pages.overview, actionButton('new-room', 'Thêm phòng', 'plus'))}
        <section class="hero" aria-labelledby="hero-title">
            <div class="hero-info"><div class="hero-kicker">Vận hành nhà trọ</div>
            <h2 id="hero-title">Điểm nhanh tháng ${Number(month.slice(5))}</h2>
            <p>${vacant ? `Còn ${vacant} phòng sẵn sàng cho thuê.` : 'Hiện không có phòng trống.'}
            ${overdue.length ? `Có ${overdue.length} hóa đơn cần nhắc thanh toán.` : 'Các khoản thu hiện không có hóa đơn quá hạn.'}</p></div>
            <div class="skyline" aria-hidden="true"><span class="sun"></span><div class="buildings"><span class="tower"></span><span class="tower"></span><span class="tower"></span></div></div>
        </section>
        <section class="kpis" aria-label="Chỉ số quản lý">${kpis.map(([link, glyph, color, label, value, note]) =>
            `<a class="kpi" href="#${link}"><span class="kpi-top"><span class="tile ${color}">${icon(glyph)}</span>${label}</span>
             <strong class="kpi-value">${value}</strong><span class="kpi-note">${note}</span></a>`).join('')}</section>
        <div class="charts">
            <section class="panel"><div class="panel-head"><div><h2>Doanh thu 6 tháng</h2><p>Tiền thực thu theo tháng thanh toán</p></div><span class="chart-summary"><i></i> Đã thu</span></div>
                <div class="bar-chart"><div class="graph"><div class="axis" aria-hidden="true">
                    ${[1, .75, .5, .25, 0].map(value => `<span>${value ? max * value / 1e6 + ' tr' : '0'}</span>`).join('')}
                </div><div class="bars">${bars}</div><div class="months">
                    ${months.map(period => `<span>T${Number(period.slice(5))}</span>`).join('')}
                </div></div></div>
            </section>
            <section class="panel"><div class="panel-head"><div><h2>Tình trạng phòng</h2><p>Phân bổ theo trạng thái hiện tại</p></div></div>
                <div class="occupancy"><div class="donut ${data.rooms.length ? '' : 'empty'}" style="--occupied:${rate}%;--available:${available}%">
                    <div class="donut-caption"><strong>${Math.round(rate)}%</strong><small>Lấp đầy</small></div>
                </div><ul class="legend">${[['occupied', occupied], ['vacant', vacant], ['maintenance', maintenance]].map(([key, value]) =>
                    `<li><span class="legend-dot ${key}"></span>${statuses[key][0]}<strong>${value}</strong></li>`).join('')}</ul></div></section>
        </div>
        <section class="panel"><div class="panel-head"><div><h2>Hóa đơn gần đây</h2><p>Các khoản thu theo kỳ mới nhất</p></div>
            <a class="button text" href="#bills">Xem tất cả ${icon('chevron-right')}</a></div>
        ${table(billHeaders, tableRows(recentBills.map(row => billRow(row, false)), billHeaders.length), 'Hóa đơn gần đây')}</section>`;
}

const billHeaders = ['Hóa đơn', 'Phòng', 'Khách thuê', 'Kỳ hóa đơn', 'Tổng tiền', 'Trạng thái', 'Thao tác'];
function billRow(row, manage = true) {
    const actions = rowButton('detail', row.id, 'Xem hóa đơn ' + numberId('HD', row.id), 'eye')
        + (manage && !row.paidOn ? rowButton('edit', row.id, 'Sửa hóa đơn', 'pencil')
            + rowButton('pay', row.id, 'Ghi nhận thanh toán', 'check')
            + rowButton('delete', row.id, 'Xóa hóa đơn', 'trash-2', true) : '');
    return [cell(numberId('HD', row.id), 'receipt-text'), enc(row.code), enc(row.name), monthLabel(row.period),
        '<strong>' + money(row.total) + '</strong>', badge(billStatus(row)), `<div class="row-actions">${actions}</div>`];
}

const lists = {
    rooms: {
        keys: ['occupied', 'vacant', 'maintenance'],
        headers: ['Phòng', 'Khu vực', 'Diện tích', 'Giá thuê / tháng', 'Trạng thái', 'Thao tác'],
        search: row => [row.code, row.zone, row.note],
        row: row => [cell(row.code, 'door-open'), enc(row.zone), vn.format(row.area) + ' m²', money(row.rent),
            badge(row.status), `<div class="row-actions">${rowButton('edit', row.id, 'Sửa phòng ' + row.code, 'pencil')}
            ${rowButton('delete', row.id, 'Xóa phòng ' + row.code, 'trash-2', true)}</div>`]
    },
    tenants: {
        keys: ['renting', 'inactive'],
        headers: ['Khách thuê', 'Điện thoại', 'Email', 'Phòng hiện tại', 'Trạng thái', 'Thao tác'],
        search: row => [row.name, row.phone, row.email, row.note],
        row: row => [cell(row.name, 'user-round', 'blue'), enc(row.phone), enc(row.email || '—'),
            enc(data.leases.find(lease => lease.tenantId === row.id && !lease.closedOn)?.code || '—'),
            badge(tenantStatus(row)), `<div class="row-actions">${rowButton('edit', row.id, 'Sửa khách thuê', 'pencil')}
            ${rowButton('delete', row.id, 'Xóa khách thuê', 'trash-2', true)}</div>`]
    },
    leases: {
        keys: ['active', 'expiring', 'expired', 'closed'],
        headers: ['Hợp đồng', 'Phòng', 'Khách thuê', 'Bắt đầu', 'Hết hạn', 'Trạng thái', 'Thao tác'],
        search: row => [numberId('HĐ', row.id), row.code, row.name],
        row: row => [cell(numberId('HĐ', row.id), 'file-text', 'blue'), enc(row.code), enc(row.name), dmy(row.startDate),
            dmy(row.endDate), badge(leaseStatus(row)),
            `<div class="row-actions">${rowButton('detail', row.id, 'Xem hợp đồng', 'eye')}
            ${row.closedOn ? '' : rowButton('edit', row.id, 'Sửa hợp đồng', 'pencil')
                + rowButton('close-lease', row.id, 'Kết thúc hợp đồng', 'door-open')}</div>`]
    },
    bills: { keys: ['paid', 'unpaid', 'overdue'], headers: billHeaders,
        search: row => [numberId('HD', row.id), row.code, row.name], row: row => billRow(row) }
};
function selectedRows() {
    const { search, status, period, paidMonth } = filters;
    return data[page].filter(row => {
        const current = statusOf[page](row);
        const matchesStatus = !status || (status === 'outstanding' ? current !== 'paid' : current === status);
        return matchesStatus && (!period || row.period?.startsWith(period))
            && (!paidMonth || row.paidOn?.startsWith(paidMonth))
            && (!search || normalize(lists[page].search(row).join(' ')).includes(normalize(search)));
    });
}
function updateTable() {
    const rows = selectedRows();
    const config = lists[page];
    el('list-table').innerHTML = table(config.headers, tableRows(rows.map(config.row), config.headers.length), pages[page].label);
    el('list-count').textContent = `Hiển thị ${rows.length} / ${data[page].length} bản ghi`
        + (page === 'bills' ? ' · Tổng tiền ' + money(sum(rows)) : '');
}
const option = (value, label, selected = '') => `<option value="${enc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${enc(label)}</option>`;
function listMarkup() {
    const config = lists[page];
    const bill = page === 'bills';
    const allPeriods = bill ? [...new Set(data.bills.map(row => row.period.slice(0, 7)))].sort().reverse() : [];
    const allPayments = bill ? [...new Set([...periods(6), ...data.bills.filter(row => row.paidOn).map(row => row.paidOn.slice(0, 7))])].sort().reverse() : [];
    return `${title(pages[page], actionButton('create', pages[page].create, 'plus'))}
        <section class="panel" aria-label="Danh sách ${pages[page].label.toLowerCase()}">
          <div class="toolbar"><div class="filters">
            <label class="search">${icon('search')}<input id="search" type="search" aria-label="Tìm kiếm" placeholder="${pages[page].search}" value="${enc(filters.search)}"></label>
            <select id="status-filter" aria-label="Lọc trạng thái">${option('', 'Mọi trạng thái')}
                ${config.keys.map(key => option(key, statuses[key][0], filters.status)).join('')}
                ${bill ? option('outstanding', 'Còn công nợ', filters.status) : ''}
            </select>
            ${bill ? `<select id="period-filter" aria-label="Lọc kỳ hóa đơn">${option('', 'Mọi kỳ hóa đơn')}${allPeriods.map(key => option(key, monthLabel(key), filters.period)).join('')}</select>
              <select id="paid-filter" aria-label="Lọc tháng thanh toán">${option('', 'Mọi tháng thanh toán')}${allPayments.map(key => option(key, monthLabel(key), filters.paidMonth)).join('')}</select>` : ''}
          </div>${bill ? actionButton('csv', 'Xuất CSV', 'download', 'secondary') : ''}</div>
          <div id="list-table"></div><p class="table-foot" id="list-count" aria-live="polite"></p>
        </section>`;
}


function systemMarkup() {
    return `${title(pages.system)}
        <section class="panel about"><h2>Tác nhân và ca sử dụng</h2><p>Chủ nhà quản lý phòng, khách thuê, hợp đồng và các kỳ thu. Khách thuê cung cấp thông tin, ký hợp đồng và thanh toán.</p>
        <ol><li>Tạo hồ sơ khách và chọn phòng trống.</li><li>Lập hợp đồng để chuyển phòng sang đang thuê.</li><li>Nhập số điện, nước và phụ phí để lập hóa đơn.</li><li>Ghi nhận thanh toán và kết thúc hợp đồng khi trả phòng.</li></ol></section>
        <section class="panel about"><h2>Mô hình dữ liệu</h2>
        <p>Phòng (1) → (n) Hợp đồng · Khách thuê (1) → (n) Hợp đồng · Hợp đồng (1) → (n) Hóa đơn.</p>
        <p>Mỗi phòng và khách thuê có tối đa một hợp đồng đang mở. Mỗi hợp đồng có tối đa một hóa đơn mỗi tháng.</p></section>
        <section class="panel about"><h2>Kiến trúc ba lớp</h2><p>Giao diện HTML, CSS, JavaScript gửi yêu cầu đến API Express. Lớp nghiệp vụ kiểm tra dữ liệu và lưu vào SQL Server. Chủ nhà có thể xem cấu trúc bảng và dữ liệu trong SSMS.</p></section>`;
}
function render(preserve = false) {
    if (!data) return;
    const [route, args] = location.hash.slice(1).split('?');
    if (!preserve) {
        page = Object.hasOwn(pages, route) ? route : 'overview';
        filters = Object.fromEntries(new URLSearchParams(args));
    }
    el('current-page').textContent = pages[page].label;
    document.title = pages[page].label + ' · An Cư';
    el('nav').querySelectorAll('a').forEach(link => {
        if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    });
    main.innerHTML = page === 'overview' ? dashboard() : page === 'system' ? systemMarkup() : listMarkup();
    if (Object.hasOwn(lists, page)) updateTable();
}
const filterIds = { search: 'search', 'status-filter': 'status', 'period-filter': 'period', 'paid-filter': 'paidMonth' };
function filterChanged(event) {
    if (!Object.hasOwn(filterIds, event.target.id)) return;
    filters[filterIds[event.target.id]] = event.target.value;
    const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    history.replaceState(null, '', '#' + page + (params.size ? '?' + params : ''));
    updateTable();
}
main.addEventListener('input', event => { if (event.target.id === 'search') filterChanged(event); });
main.addEventListener('change', event => { if (event.target.id !== 'search') filterChanged(event); });

function input(name, label, value = '', settings = {}) {
    const { type = 'text', required = true, min, max, step, length, wide } = settings;
    return `<label class="field${wide ? ' wide' : ''}">${label}
        <input name="${name}" type="${type}" value="${enc(value)}"${required ? ' required' : ''}
            ${min !== undefined ? `min="${min}"` : ''} ${max !== undefined ? `max="${max}"` : ''}
            ${step ? `step="${step}"` : ''} ${length ? `maxlength="${length}"` : ''}></label>`;
}
const noteInput = value => `<label class="field wide">Ghi chú<textarea name="note" maxlength="300">${enc(value)}</textarea></label>`;
const numeric = (name, label, value, min = 0, max = 2147483647, step = 1) => input(name, label, value, { type: 'number', min, max, step });
function select(name, label, options, wide = false) {
    return `<label class="field${wide ? ' wide' : ''}">${label}<select name="${name}" required>${options}</select></label>`;
}
const placeholder = label => `<option value="" selected disabled>${label}</option>`;

function formContent(entity, row) {
    if (entity === 'rooms') return [
        input('code', 'Mã phòng', row?.code, { length: 20 }),
        input('zone', 'Khu vực / dãy', row?.zone, { length: 40 }),
        numeric('area', 'Diện tích (m²)', row?.area, .1, 99999.9, .1),
        numeric('rent', 'Giá thuê tháng (₫)', row?.rent, 1),
        row?.status === 'occupied' ? '' : select('maintenance', 'Tình trạng', option('false', 'Còn trống', String(row?.maintenance))
            + option('true', 'Bảo trì', String(row?.maintenance)), true),
        noteInput(row?.note)
    ].join('');
    if (entity === 'tenants') return [
        input('name', 'Họ và tên', row?.name, { length: 100, wide: true }),
        `<div class="field">
            <label for="tenant-phone">Số điện thoại</label>
            <input id="tenant-phone" name="phone" type="tel" value="${enc(row?.phone)}" required
                maxlength="10" inputmode="numeric" pattern="(?!0000000000)0[0-9]{9}" aria-describedby="phone-error">
            <p class="field-error" id="phone-error" role="alert" hidden></p>
        </div>`,
        input('email', 'Email', row?.email, { type: 'email', length: 150, required: false }),
        noteInput(row?.note)
    ].join('');
    if (entity === 'leases') return [
        row ? '' : select('roomId', 'Phòng trống', placeholder('Chọn phòng') + data.rooms.filter(room => room.status === 'vacant')
            .map(room => option(room.id, room.code + ' · ' + money(room.rent))).join('')),
        row ? '' : select('tenantId', 'Khách thuê', placeholder('Chọn khách') + data.tenants.filter(tenant => tenantStatus(tenant) === 'inactive')
            .map(tenant => option(tenant.id, tenant.name)).join('')),
        row ? '' : input('startDate', 'Ngày bắt đầu', data.today, { type: 'date', max: data.today }),
        input('endDate', 'Ngày hết hạn', row?.endDate, { type: 'date', min: row?.startDate ?? data.today }),
        numeric('deposit', 'Tiền cọc (₫)', row?.deposit ?? 0)
    ].join('');
    const dueDate = currentMonth() + '-' + String(Math.max(15, Number(data.today.slice(8)))).padStart(2, '0');
    return [
        row ? `<input name="leaseId" type="hidden" value="${row.leaseId}">` : '',
        row ? '' : input('period', 'Kỳ hóa đơn', currentMonth(), { type: 'month', max: currentMonth() }),
        input('dueDate', 'Hạn thanh toán', row?.dueDate ?? dueDate, { type: 'date', min: row?.period }),
        row ? '' : select('leaseId', 'Hợp đồng', '', true),
        numeric('electric', 'Điện tiêu thụ (kWh)', row?.electric ?? 0, 0, 1000000),
        numeric('water', 'Nước tiêu thụ (m³)', row?.water ?? 0, 0, 1000000),
        numeric('extra', 'Phí khác (₫)', row?.extra ?? 0),
        '<p class="estimate wide" id="estimate" aria-live="polite"></p>'
    ].join('');
}
function updateBillPeriod() {
    const period = form.elements.namedItem('period');
    if (!period) return;
    const leaseSelect = form.elements.namedItem('leaseId');
    const previous = leaseSelect.value;
    const month = period.value;
    const validMonth = /^\d{4}-\d{2}$/.test(month) && month <= currentMonth();
    form.elements.namedItem('dueDate').min = validMonth ? month + '-01' : '';
    const billed = new Set(data.bills.filter(bill => bill.period === month + '-01').map(bill => bill.leaseId));
    const available = validMonth ? data.leases.filter(lease => lease.startDate.slice(0, 7) <= month
        && (!lease.closedOn || lease.closedOn.slice(0, 7) >= month) && !billed.has(lease.id)) : [];
    const prompt = !validMonth ? 'Chọn kỳ hóa đơn trước' : available.length
        ? 'Chọn hợp đồng' : 'Không có hợp đồng đủ điều kiện trong kỳ';
    leaseSelect.innerHTML = placeholder(prompt) + available.map(lease =>
        option(lease.id, lease.code + ' · ' + lease.name + (lease.closedOn ? ' (đã kết thúc)' : ''))).join('');
    leaseSelect.value = available.some(lease => String(lease.id) === previous) ? previous : '';
}
function updateEstimate() {
    if (!el('estimate')) return;
    const values = Object.fromEntries(new FormData(form));
    const lease = data.leases.find(row => row.id === Number(values.leaseId));
    el('estimate').textContent = 'Điện 3.500 ₫/kWh · Nước 15.000 ₫/m³'
        + (lease ? ' · Tạm tính ' + money(lease.rent + values.electric * 3500 + values.water * 15000 + Number(values.extra)) : '');
}
form.addEventListener('input', event => {
    if (event.target.name === 'period') updateBillPeriod();
    updateEstimate();
});
form.addEventListener('change', updateEstimate);
form.addEventListener('invalid', event => {
    const phone = event.target;
    if (phone.id !== 'tenant-phone') return;
    event.preventDefault();
    const error = el('phone-error');
    error.hidden = false;
    error.textContent = phone.validity.valueMissing ? 'Vui lòng nhập số điện thoại.'
        : phone.value === '0000000000' ? 'Số điện thoại không được là 0000000000.'
        : 'Số điện thoại phải có đúng 10 chữ số và bắt đầu bằng 0.';
    phone.setAttribute('aria-invalid', 'true');
    if (form.querySelector(':invalid') === phone) phone.focus();
}, true);
form.addEventListener('input', event => {
    const phone = event.target;
    if (phone.id !== 'tenant-phone' || !phone.validity.valid) return;
    phone.removeAttribute('aria-invalid');
    const error = el('phone-error');
    error.hidden = true;
    error.textContent = '';
});

function openDialog({ title, caption = '', html, label = 'Lưu', operation, danger = false }) {
    dialogOperation = operation;
    el('dialog-title').textContent = title;
    el('dialog-caption').textContent = caption;
    el('dialog-caption').hidden = !caption;
    el('fields').innerHTML = html;
    el('form-error').hidden = true;
    el('cancel').textContent = operation ? 'Hủy' : 'Đóng';
    el('submit').hidden = !operation;
    el('submit').textContent = label;
    el('submit').className = 'button ' + (danger ? 'danger' : 'primary');
    updateBillPeriod();
    updateEstimate();
    dialog.showModal();
    el('fields').querySelector('input,select,textarea')?.focus();
}

function editor(entity, row) {
    const name = pages[entity].label.toLocaleLowerCase('vi');
    if (!row && entity === 'leases' && (!data.rooms.some(room => room.status === 'vacant')
        || !data.tenants.some(tenant => tenantStatus(tenant) === 'inactive'))) {
        return openDialog({ title: 'Chưa thể lập hợp đồng', html: '<p class="notice wide">Cần có ít nhất một phòng trống và một khách chưa có hợp đồng đang mở.</p>' });
    }
    if (!row && entity === 'bills' && !data.leases.length) {
        return openDialog({ title: 'Chưa thể lập hóa đơn', html: '<p class="notice wide">Hãy tạo hợp đồng trước khi lập hóa đơn.</p>' });
    }
    openDialog({
        title: row ? 'Cập nhật ' + name : pages[entity].create,
        caption: entity === 'leases' && !row ? 'Giá thuê của phòng được lưu vào hợp đồng tại thời điểm lập.'
            : entity === 'bills' ? 'Tiền thuê tháng được lấy từ hợp đồng.' : '',
        html: formContent(entity, row),
        operation: async values => {
            if (entity === 'bills' && !row && /^\d{4}-\d{2}$/.test(values.period)) values.period += '-01';
            await api('/api/' + entity + (row ? '/' + row.id : ''), row ? 'PUT' : 'POST', values);
            return row ? 'Đã lưu thay đổi.' : 'Đã tạo ' + name + '.';
        }
    });
}


function details(entity, row) {
    const bill = entity === 'bills';
    const lines = bill ? [
        ['Phòng', row.code], ['Khách thuê', row.name], ['Kỳ hóa đơn', monthLabel(row.period)],
        ['Hạn thanh toán', dmy(row.dueDate)], ['Tiền phòng', money(row.rent)],
        ['Điện · ' + row.electric + ' kWh', money(row.electric * 3500)],
        ['Nước · ' + row.water + ' m³', money(row.water * 15000)], ['Phí khác', money(row.extra)],
        ['Tổng tiền', money(row.total)], ['Ngày thanh toán', dmy(row.paidOn)]
    ] : [
        ['Phòng', row.code], ['Khách thuê', row.name], ['Ngày bắt đầu', dmy(row.startDate)],
        ['Ngày hết hạn', dmy(row.endDate)], ['Giá thuê / tháng', money(row.rent)],
        ['Tiền cọc', money(row.deposit)], ['Ngày đóng hợp đồng', dmy(row.closedOn)]
    ];
    openDialog({
        title: (bill ? 'Hóa đơn ' : 'Hợp đồng ') + numberId(bill ? 'HD' : 'HĐ', row.id),
        html: '<dl class="details wide">' + lines.map(([label, value]) =>
            `<div><dt>${enc(label)}</dt><dd>${enc(value)}</dd></div>`).join('') + '</dl>'
    });
}
function confirmAction(entity, row, action) {
    const remove = action === 'delete';
    const close = action === 'close-lease';
    const label = remove ? 'Xóa bản ghi' : close ? 'Kết thúc hợp đồng' : 'Ghi nhận đã thu';
    const message = remove ? 'Xóa bản ghi “' + (entity === 'tenants' ? row.name : entity === 'bills' ? numberId('HD', row.id) : row.code) + '”?'
        : close ? 'Phòng ' + row.code + ' sẽ chuyển sang còn trống. Hóa đơn đã lập vẫn được giữ lại.'
        : 'Xác nhận đã nhận ' + money(row.total) + ' cho hóa đơn ' + numberId('HD', row.id) + '?';
    openDialog({
        title: label, label, html: `<p class="notice wide">${enc(message)}</p>`, danger: remove || close,
        operation: async () => {
            const suffix = remove ? '' : close ? '/close' : '/pay';
            const body = action === 'pay' ? { total: row.total } : undefined;
            try {
                await api('/api/' + entity + '/' + row.id + suffix, remove ? 'DELETE' : 'POST', body);
            } catch (error) {
                if (action === 'pay' && error.status === 409) await refresh().then(() => render(true)).catch(() => {});
                throw error;
            }
            return remove ? 'Đã xóa bản ghi.' : close ? 'Đã kết thúc hợp đồng.' : 'Đã ghi nhận thanh toán.';
        }
    });
}
function exportBills() {
    const quote = value => {
        const string = String(value ?? '');
        return '"' + (/^[=+\-@\t\r]/.test(string) ? "'" : '') + string.replaceAll('"', '""') + '"';
    };
    const rows = [['Hóa đơn', 'Phòng', 'Khách thuê', 'Kỳ hóa đơn', 'Hạn thanh toán', 'Tổng tiền (VND)', 'Trạng thái', 'Ngày thanh toán']];
    for (const row of selectedRows()) rows.push([
        numberId('HD', row.id), row.code, row.name, monthLabel(row.period), dmy(row.dueDate),
        row.total, statuses[billStatus(row)][0], row.paidOn ? dmy(row.paidOn) : ''
    ]);
    const blob = new Blob(['\uFEFF', rows.map(row => row.map(quote).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'hoa-don-an-cu-' + data.today + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
main.addEventListener('click', event => {
    const control = event.target.closest('[data-action]');
    if (!control) return;
    const { action, id, period } = control.dataset;
    if (action === 'retry') return start();
    if (action === 'new-room') return editor('rooms');
    if (action === 'revenue-month') {
        location.hash = 'bills?status=paid&paidMonth=' + period;
        return;
    }
    if (action === 'csv') return exportBills();
    if (action === 'create') return editor(page);
    const entity = page === 'overview' ? 'bills' : page;
    const row = data[entity]?.find(item => item.id === Number(id));
    if (!row) return;
    if (action === 'edit') return editor(entity, row);
    if (action === 'detail') return details(entity, row);
    confirmAction(entity, row, action);
});
el('cancel').addEventListener('click', () => dialog.close());
el('close-dialog').addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
function notify(message) {
    clearTimeout(toastTimeout);
    el('toast').textContent = message;
    el('toast').hidden = false;
    toastTimeout = setTimeout(() => { el('toast').hidden = true; }, 4300);
}
form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || !dialogOperation) return;
    saving = true;
    for (const id of ['submit', 'cancel', 'close-dialog']) el(id).disabled = true;
    el('form-error').hidden = true;
    try {
        const message = await dialogOperation(Object.fromEntries(new FormData(form)));
        dialog.close();
        try {
            await refresh();
            const { action, id } = document.activeElement?.dataset || {};
            render(true);
            const controls = [...main.querySelectorAll('[data-action]')];
            const next = controls.find(button => button.dataset.action === action && button.dataset.id === id)
                || main.querySelector('.page-title button') || main;
            next.focus({ preventScroll: true });
            notify(message);
        } catch {
            notify(message + ' Hãy tải lại trang để xem dữ liệu mới.');
        }
    } catch (error) {
        el('form-error').textContent = error.message;
        el('form-error').hidden = false;
    } finally {
        saving = false;
        for (const id of ['submit', 'cancel', 'close-dialog']) el(id).disabled = false;
    }
});
async function start() {
    main.setAttribute('aria-busy', 'true');
    try {
        await refresh();
        render();
    } catch {
        main.innerHTML = `<div class="panel loading"><p>Không tải được dữ liệu. Hãy kiểm tra máy chủ SQL Server.</p>
            ${actionButton('retry', 'Thử lại', 'refresh-cw', 'secondary')}</div>`;
    } finally {
        main.setAttribute('aria-busy', 'false');
    }
}
start();

