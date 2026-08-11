import 'dotenv/config';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';
import XLSX from 'xlsx';
import * as fs from 'fs';

const firebaseConfig = {
  apiKey: process.env.VITE_FIREBASE_API_KEY,
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.VITE_FIREBASE_APP_ID
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const getCol = (name) => collection(db, 'artifacts', 'gianhangkts', 'public', 'data', name);

async function exportData() {
  console.log("🔐 Authenticating with Firebase...");
  await signInAnonymously(auth);
  console.log("✅ Authentication successful!");

  // 1. Fetch products
  console.log("📦 Fetching products...");
  const productsSnap = await getDocs(getCol('products'));
  const products = productsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  console.log(`   Found ${products.length} products.`);

  // 2. Fetch imports
  console.log("📥 Fetching imports...");
  const importsSnap = await getDocs(getCol('imports'));
  const imports = importsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  console.log(`   Found ${imports.length} imports.`);

  // 3. Fetch orders
  console.log("🧾 Fetching orders...");
  const ordersSnap = await getDocs(getCol('orders'));
  const orders = ordersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  console.log(`   Found ${orders.length} orders.`);

  // --- Transform Products ---
  const productsSheetData = products.map(p => ({
    "Mã Sản Phẩm": p.id,
    "Tên Sản Phẩm": p.name || "",
    "Đơn Giá (VND)": p.price || 0,
    "Tồn Kho Hiện Tại": p.stockQty || 0,
    "Tổng Số Lượng Nhập": p.totalImportQty || 0,
    "Tổng Chi Phí Nhập (VND)": p.totalImportCost || 0,
    "Giá Vốn Trung Bình (VND)": p.totalImportQty > 0 ? Math.round(p.totalImportCost / p.totalImportQty) : 0,
    "Loại Hình": p.isService ? "Dịch Vụ" : "Hàng Hóa",
    "Trạng Thái": p.isActive === false ? "Ngưng hoạt động" : "Đang hoạt động"
  }));

  // --- Transform Imports (Flattened) ---
  const importsSheetData = [];
  imports.forEach(imp => {
    if (imp.items && Array.isArray(imp.items)) {
      imp.items.forEach(item => {
        importsSheetData.push({
          "Mã Phiếu Nhập": imp.id,
          "Ngày Nhập": imp.date || "",
          "Giờ Nhập": imp.time || "",
          "Ghi Chú Phiếu": imp.note || "",
          "Mã Sản Phẩm": item.productId || "",
          "Tên Sản Phẩm": item.productName || "",
          "Số Lượng Nhập": item.qty || 0,
          "Giá Vốn / Đơn Vị (VND)": item.cost || 0,
          "Tổng Tiền Nhập (VND)": (item.qty || 0) * (item.cost || 0)
        });
      });
    } else if (imp.productId) {
      importsSheetData.push({
        "Mã Phiếu Nhập": imp.id,
        "Ngày Nhập": imp.date || "",
        "Giờ Nhập": imp.time || "",
        "Ghi Chú Phiếu": imp.note || "",
        "Mã Sản Phẩm": imp.productId || "",
        "Tên Sản Phẩm": products.find(p => p.id === imp.productId)?.name || "Sản phẩm đã xóa",
        "Số Lượng Nhập": imp.qty || 0,
        "Giá Vốn / Đơn Vị (VND)": imp.cost || 0,
        "Tổng Tiền Nhập (VND)": (imp.qty || 0) * (imp.cost || 0)
      });
    }
  });

  // --- Transform Orders (Flattened) ---
  const ordersSheetData = [];
  orders.forEach(o => {
    if (o.items && Array.isArray(o.items)) {
      o.items.forEach(item => {
        ordersSheetData.push({
          "Mã Đơn Hàng": o.id,
          "Số Thứ Tự Ngày": o.dailyOrderNumber || "",
          "Ngày Bán": o.date || "",
          "Giờ Bán": o.time || "",
          "Ca Trực": o.shift || "",
          "Hình Thức Thanh Toán": o.method === 'cash' ? "Tiền Mặt" : "Chuyển Khoản",
          "Trạng Thái Đơn": o.status === 'deleted' ? "Đã Hủy" : "Hoàn Thành",
          "Ghi Chú Đơn": o.note || "",
          "Mã Sản Phẩm": item.id || "",
          "Tên Sản Phẩm": item.name || "",
          "Số Lượng Bán": item.qty || 0,
          "Đơn Giá Bán (VND)": item.price || 0,
          "Thành Tiền Bán (VND)": (item.qty || 0) * (item.price || 0),
          "Tổng Giá Trị Đơn Hàng (VND)": o.total || 0
        });
      });
    }
  });

  // --- Create Excel Workbook ---
  console.log("📊 Creating Excel Workbook...");
  const wb = XLSX.utils.book_new();

  const wsProducts = XLSX.utils.json_to_sheet(productsSheetData);
  const wsImports = XLSX.utils.json_to_sheet(importsSheetData);
  const wsOrders = XLSX.utils.json_to_sheet(ordersSheetData);

  XLSX.utils.book_append_sheet(wb, wsProducts, "Sản Phẩm");
  XLSX.utils.book_append_sheet(wb, wsImports, "Nhập Kho");
  XLSX.utils.book_append_sheet(wb, wsOrders, "Đơn Hàng");

  const fileName = "data.xlsx";
  XLSX.writeFile(wb, fileName);
  console.log(`🎉 Excel file successfully exported to: ${fileName}\n`);

  // --- Calculate descriptive statistics ---
  const validOrders = orders.filter(o => o.status !== 'deleted');
  const totalOrders = validOrders.length;
  const totalRevenue = validOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  const avgOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;

  // Payment methods
  const cashOrders = validOrders.filter(o => o.method === 'cash');
  const transferOrders = validOrders.filter(o => o.method === 'transfer');
  const cashRevenue = cashOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  const transferRevenue = transferOrders.reduce((sum, o) => sum + (o.total || 0), 0);

  // Items sold
  let totalItemsSold = 0;
  const itemQuantities = {};
  validOrders.forEach(o => {
    if (o.items && Array.isArray(o.items)) {
      o.items.forEach(item => {
        totalItemsSold += (item.qty || 0);
        itemQuantities[item.name] = (itemQuantities[item.name] || 0) + (item.qty || 0);
      });
    }
  });

  const topItems = Object.entries(itemQuantities)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  console.log("=================== THỐNG KÊ MÔ TẢ ===================");
  console.log(`1. Tổng số đơn hàng (Hoàn thành): ${totalOrders} đơn`);
  console.log(`2. Tổng doanh thu: ${totalRevenue.toLocaleString('vi-VN')} VND`);
  console.log(`3. Giá trị đơn hàng trung bình: ${avgOrderValue.toLocaleString('vi-VN')} VND`);
  console.log(`4. Tổng số lượng món hàng đã bán: ${totalItemsSold} sản phẩm`);
  console.log(`5. Phương thức thanh toán:`);
  console.log(`   - Tiền mặt: ${cashOrders.length} đơn (${cashRevenue.toLocaleString('vi-VN')} VND)`);
  console.log(`   - Chuyển khoản: ${transferOrders.length} đơn (${transferRevenue.toLocaleString('vi-VN')} VND)`);
  console.log(`6. Top 5 sản phẩm bán chạy nhất:`);
  topItems.forEach(([name, qty], idx) => {
    console.log(`   ${idx + 1}. ${name}: ${qty} sản phẩm`);
  });
  console.log("======================================================");

  process.exit(0);
}

exportData().catch(err => {
  console.error("❌ Export failed:", err);
  process.exit(1);
});
