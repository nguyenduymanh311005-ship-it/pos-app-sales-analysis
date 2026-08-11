# Hệ Thống POS Gian Hàng Kinh Tế Số & Phân Tích Dữ Liệu Bán Hàng

Dự án tích hợp ứng dụng quản lý bán hàng thời gian thực (Web POS) kết hợp với các công cụ Node.js để xử lý/chuẩn hóa dữ liệu và xây dựng báo cáo phân tích thông minh trực quan bằng Power BI.

---

## 📌 Giới thiệu dự án

Dự án này được thiết kế và triển khai nhằm mục đích tối ưu hóa quy trình bán hàng trực tiếp tại quầy (POS), thu thập tự động dữ liệu giao dịch, chuẩn hóa cấu trúc dữ liệu thô và xây dựng mô hình phân tích kinh doanh (Business Intelligence) chuyên sâu giúp nhà quản trị ra quyết định hiệu quả.

* **Vai trò**: Phát triển Web (Frontend/Backend) kiêm Kỹ sư phân tích dữ liệu (Data Analyst).
* **Công nghệ sử dụng**:
  * **Frontend**: React.js, Vite, TailwindCSS, Lucide Icons, Recharts.
  * **Database**: Firebase Firestore (NoSQL).
  * **Data Processing**: Node.js, Excel (XLSX).
  * **BI & Trực quan hóa**: Power BI (DAX, Star Schema, BCG Matrix).

---

## 🛠️ Các cấu phần chính của dự án

### 1. 🛒 Ứng dụng Web POS (React.js + Firebase)
* Ứng dụng quản lý bán hàng tại quầy thời gian thực, giao diện hiện đại và phản hồi nhanh chóng.
* **Tính năng**:
  * Tạo đơn hàng, tính tiền, in hóa đơn nhanh.
  * Đồng bộ tự động và lưu trữ dữ liệu trực tiếp lên Firebase Firestore dưới dạng NoSQL.
  * Hỗ trợ lưu trữ offline (local cache) chống mất kết nối trên thiết bị di động.
  * Quản lý phân quyền tài khoản (Admin và Thu ngân).

### 2. 🧹 Các Script Xử lý & Chuẩn hóa Dữ liệu (Node.js)
Nằm tại thư mục gốc của dự án, các script Node.js đóng vai trò như các pipeline ETL (Extract - Transform - Load) thu nhỏ:
* **Trích xuất (Extract)**: Kết nối và lấy dữ liệu thô từ Firestore (ví dụ: `query_all_orders.js`, `extract_orders_for_analysis.js`).
* **Làm sạch & Chuẩn hóa (Transform)**: Phân tích, chuẩn hóa cấu trúc dữ liệu từ định dạng NoSQL lồng nhau (nested) sang dạng bảng phẳng (flat table) tối ưu cho phân tích quan hệ.
* **Tải dữ liệu (Load)**: Xuất dữ liệu đã xử lý sạch ra định dạng Excel (`export_to_excel.js` tạo ra file `data.xlsx`) để làm nguồn dữ liệu nạp cho Power BI.
* **Các script quản lý khác**: Di chuyển dữ liệu tồn kho (`migrate_stock.js`), dọn dẹp tài nguyên hình ảnh đơn hàng lỗi (`cleanup_orders_images.js`).

### 3. 📊 Dashboard Phân tích dữ liệu kinh doanh (Power BI)
* File Power BI Dashboard: `PHÂN TÍCH DỮ LIỆU BÁN HÀNG.pbix`
* **Nội dung thực hiện**:
  * Thiết kế Data Model theo mô hình hình sao (**Star Schema**) tối ưu cho việc truy vấn.
  * Sử dụng ngôn ngữ **DAX** thiết lập các chỉ số đo lường hiệu năng kinh doanh (KPIs), doanh thu, tăng trưởng.
  * Áp dụng **Ma trận BCG** để phân loại và phân tích danh mục hàng hóa (Ngôi sao, Bò sữa, Dấu hỏi, Con chó), giúp tối ưu tồn kho và định hướng chiến lược nhập hàng.
  * Xây dựng bộ **05 Dashboard** trực quan hóa hiệu quả doanh thu, hành vi khách hàng và hiệu suất bán hàng theo thời gian.

---

## 📈 Kết quả thực tế đạt được

* Xử lý, làm sạch và phân tích thành công bộ dữ liệu thực tế gồm **1.594 đơn hàng** (với hơn **5.300 dòng dữ liệu** giao dịch chi tiết) phát sinh trong **15 ngày hoạt động** thực tế của gian hàng.
* Dashboard Power BI giúp phát hiện các xu hướng mua sắm chính, xác định nhóm sản phẩm chủ lực mang lại 80% doanh thu và tối ưu hóa vòng quay hàng tồn kho giảm thiểu tỷ lệ đứt gãy hàng hóa.

---

## 🚀 Hướng dẫn cài đặt và khởi chạy dự án

### 1. Chuẩn bị môi trường cục bộ
1. Cài đặt các thư viện phụ thuộc:
   ```bash
   npm install
   ```
2. Cấu hình biến môi trường:
   * Copy file `.env.example` thành file `.env` tại thư mục gốc.
   * Điền thông tin cấu hình Firebase API Key và tài khoản admin của bạn vào file `.env`.
   ```env
   VITE_FIREBASE_API_KEY=your_key
   VITE_FIREBASE_PROJECT_ID=your_project_id
   ...
   ```

### 2. Khởi chạy Ứng dụng Web POS
Chạy dev server để phát triển hoặc xem ứng dụng chạy local:
```bash
npm run dev
```

### 3. Chạy các Node.js Script
Bạn có thể chạy các script xử lý dữ liệu bằng cách sử dụng Node.js:
```bash
# Ví dụ: Trích xuất và xuất dữ liệu đơn hàng sạch ra Excel
node export_to_excel.js
```

### 4. Mở Dashboard Power BI
* Tải xuống file **`PHÂN TÍCH DỮ LIỆU BÁN HÀNG.pbix`** trên repo này.
* Mở file bằng phần mềm **Power BI Desktop** để xem bộ 05 dashboard tương tác trực quan.
