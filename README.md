# An Cư · Quản lý phòng trọ

Ứng dụng cho chủ trọ quản lý phòng, khách thuê, hợp đồng và hóa đơn. Chủ trọ vẫn có thể thu khoản nợ còn lại sau khi khách đã trả phòng.

![Tổng quan phòng trọ, doanh thu và tình trạng cho thuê](docs/demo.png)

## Từ yêu cầu đến bản sửa

Tôi dùng Codex để xây dựng bản demo và rà soát các trường hợp dễ tính sai tiền. Khi chủ trọ đang xác nhận thanh toán mà giá trị hóa đơn thay đổi, ứng dụng yêu cầu xác nhận lại số tiền mới. [Bộ kiểm thử tích hợp](tests/integration.test.js) tái hiện tình huống này và kiểm tra cả trường hợp hai yêu cầu lập hợp đồng đến cùng lúc.

## Chạy trên Windows

Chuẩn bị Node.js 24 trở lên, SQL Server cục bộ với Windows Authentication, ODBC Driver 18 và sqlcmd. Dùng máy chủ thử nghiệm có quyền tạo cơ sở dữ liệu. Trong SSMS, chạy [setup.sql](database/setup.sql) rồi [seed.sql](database/seed.sql) trên một bản AnCuDemo mới.

~~~powershell
npm ci
npm start
~~~

Mở [trang tổng quan](http://127.0.0.1:3000). Tạo hợp đồng cho phòng trống, lập hóa đơn, sau đó thử trả phòng trước khi thu tiền. Kiểm tra khoản phải thu trong danh sách hóa đơn.

## Kiểm thử

Chạy `npm test` ở thư mục gốc. Bốn nhóm kiểm thử dùng cơ sở dữ liệu tạm riêng và dọn sau khi chạy. Xem thêm [thiết kế hệ thống](docs/thiet-ke-he-thong.md).

**Công nghệ** · JavaScript, HTML, CSS, Express, SQL Server. Bản demo dùng dữ liệu giả lập và chỉ dành cho máy cục bộ.
