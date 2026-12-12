# Phân tích và thiết kế hệ thống An Cư

## Phạm vi và yêu cầu

Chủ nhà là tác nhân trực tiếp sử dụng web. Khách thuê là tác nhân nghiệp vụ cung cấp hồ sơ, ký hợp đồng và thanh toán ngoài hệ thống.

| Mã | Ca sử dụng của chủ nhà | Kết quả |
|---|---|---|
| UC01 | Quản lý phòng | Thêm, sửa, tìm kiếm, lọc, đưa phòng vào bảo trì hoặc xóa phòng chưa có lịch sử thuê. |
| UC02 | Quản lý khách thuê | Lưu thông tin liên hệ duy nhất theo số điện thoại và tra cứu phòng đang thuê. |
| UC03 | Lập, gia hạn và kết thúc hợp đồng | Khi lập hợp đồng, phòng chuyển sang đang thuê. Khi đóng hợp đồng, phòng trở về còn trống. |
| UC04 | Lập và xử lý hóa đơn | Tính tiền phòng, điện, nước và phụ phí. Cho phép chỉnh sửa hoặc xóa hóa đơn chưa thu, ghi nhận thanh toán toàn phần. |
| UC05 | Theo dõi doanh thu và công nợ | Xem số phòng, tỷ lệ lấp đầy, doanh thu theo ngày thu, hóa đơn quá hạn và xuất CSV theo bộ lọc. |

Giao diện hỗ trợ sáng và tối, hoạt động trên cả máy tính và điện thoại. API xác thực dữ liệu nhập. SQL Server bảo toàn khóa ngoại, tính duy nhất và tính toàn vẹn khi có nhiều yêu cầu đồng thời.

## Luồng nghiệp vụ

**Lập hợp đồng.** Chủ nhà chọn phòng trống và người thuê chưa có hợp đồng đang mở. Hệ thống kiểm tra điều kiện và lưu giá phòng hiện tại vào hợp đồng trong cùng giao dịch. Phòng tự hiển thị là đang thuê sau khi lưu thành công.

**Lập hóa đơn.** Chủ nhà chọn hợp đồng và kỳ hợp lệ, nhập lượng điện nước và hạn thu. SQL Server tính tổng theo công thức:

> Tổng tiền = giá thuê theo hợp đồng + điện × 3.500 + nước × 15.000 + phụ phí.

**Thu tiền và trả phòng.** Khi xác nhận thu, hóa đơn nhận ngày thanh toán theo múi giờ Việt Nam. Khi xác nhận trả phòng, hợp đồng nhận ngày đóng. Hóa đơn của hợp đồng được giữ để tra cứu và thu nợ.

## Sơ đồ luồng dữ liệu

```mermaid
flowchart LR
    T[Khách thuê] -->|Thông tin và thanh toán| C[Chủ nhà]
    C -->|Hồ sơ và trạng thái phòng| P1([Quản lý phòng và khách])
    C -->|Nội dung hợp đồng| P2([Quản lý hợp đồng])
    C -->|Lượng tiêu thụ và xác nhận thu| P3([Quản lý hóa đơn])
    P1 <--> D1[(Phòng và khách thuê)]
    D1 --> P2
    P2 <--> D2[(Hợp đồng)]
    D2 --> P3
    P3 <--> D3[(Hóa đơn)]
    D1 --> P4([Tổng hợp báo cáo])
    D2 --> P4
    D3 --> P4
    P4 -->|Tình trạng phòng, doanh thu, công nợ| C
```

## Mô hình thực thể liên kết

```mermaid
erDiagram
    ROOMS ||--o{ LEASES : "được thuê theo"
    TENANTS ||--o{ LEASES : "ký"
    LEASES ||--o{ BILLS : "phát sinh"

    ROOMS {
        int id PK
        nvarchar code UK
        nvarchar zone
        decimal area
        int rent
        bit maintenance
    }
    TENANTS {
        int id PK
        nvarchar name
        varchar phone UK
        nvarchar email
    }
    LEASES {
        int id PK
        int roomId FK
        int tenantId FK
        date startDate
        date endDate
        int rent
        int deposit
        date closedOn
    }
    BILLS {
        int id PK
        int leaseId FK
        date period
        date dueDate
        int rent
        int electric
        int water
        int extra
        bigint total
        date paidOn
    }
```

Phòng và khách được lưu riêng. Hợp đồng và hóa đơn tham chiếu bản ghi qua khóa ngoại. Giá thuê tại các thời điểm lập hợp đồng và hóa đơn được lưu để bảo toàn số tiền lịch sử. Tổng hóa đơn là cột tính toán của SQL Server.

## Quy tắc và trạng thái

- Chỉ phòng trống được lập hợp đồng. Không thể đặt phòng đang thuê sang bảo trì.
- Chỉ mục duy nhất có điều kiện giới hạn một hợp đồng chưa đóng cho mỗi phòng và mỗi khách. Ngày hết hạn là mốc nhắc. Chủ nhà xác nhận trả phòng bằng thao tác kết thúc hợp đồng.
- Trong vòng 30 ngày trước ngày hết hạn, hợp đồng hiện **Sắp hết hạn**. Hợp đồng đã quá ngày hết hạn vẫn giữ phòng đến khi được đóng.
- Cặp hợp đồng và tháng hóa đơn là duy nhất. Hạn thu phải từ ngày đầu kỳ, và kỳ phải nằm trong khoảng hợp đồng đã bắt đầu và chưa đóng.
- Hóa đơn chưa thu chuyển sang **Quá hạn** nếu hạn thu trước hôm nay. Khi xác nhận thu, API đối chiếu số tiền chủ nhà đã xem với số tiền hiện tại. Hóa đơn đã thanh toán được giữ nguyên để tra cứu.
- Phòng hoặc khách có lịch sử hợp đồng được bảo vệ khỏi thao tác xóa bằng khóa ngoại.

## Kiến trúc

```mermaid
flowchart LR
    UI[HTML, CSS, JavaScript] <-->|REST API và JSON| API[Node.js và Express]
    API <-->|Truy vấn có tham số qua ODBC| SQL[(Microsoft SQL Server)]
    SSMS[SQL Server Management Studio] <-->|Quản trị và truy vấn| SQL
```

| Phương thức | Đường dẫn | Tác vụ |
|---|---|---|
| GET | /api/data | Đọc dữ liệu và ngày nghiệp vụ |
| POST | /api/{entity} | Tạo phòng, khách, hợp đồng hoặc hóa đơn |
| PUT | /api/{entity}/{id} | Sửa thông tin, gia hạn hợp đồng hoặc sửa hóa đơn chưa thu |
| DELETE | /api/{entity}/{id} | Xóa phòng, khách đủ điều kiện hoặc hóa đơn chưa thu |
| POST | /api/leases/{id}/close | Kết thúc hợp đồng |
| POST | /api/bills/{id}/pay | Ghi nhận đã thanh toán, gửi `total` là số tiền hiển thị khi xác nhận |

Các giá trị của `entity` là `rooms`, `tenants`, `leases` và `bills`.
