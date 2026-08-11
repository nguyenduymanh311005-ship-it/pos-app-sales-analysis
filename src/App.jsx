import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import {
  ShoppingCart, Package, BarChart3, LogOut, Plus, Minus, Trash2,
  Wallet, CreditCard, Clock, Calendar, AlertCircle, Receipt, History, Menu, X,
  Printer, Edit, List, CheckCircle2, Save, Search
} from 'lucide-react';

// --- FIREBASE IMPORTS ---
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged, signInWithCustomToken } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  getFirestore,
  collection,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  getDocs,
  increment,
  query,
  where
} from 'firebase/firestore';
import { calculateInventory, getNegativeStockItems, getShortageItems, removeImport, replaceImport } from './stockUtils';

// --- FIREBASE CONFIGURATION ---
// Cấu hình do bạn cung cấp cho dự án 'gianhangkts'
const myFirebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

// Hỗ trợ cả môi trường chạy Canvas preview và chạy local của bạn
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : myFirebaseConfig;
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Khởi tạo Firestore an toàn chống bị kẹt lock trên thiết bị di động
let db;
try {
  const isMobile = typeof window !== 'undefined' && /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: isMobile ? persistentSingleTabManager() : persistentMultipleTabManager()
    })
  });
} catch (err) {
  console.warn("Lỗi khi khởi tạo Firestore với cache local, chuyển sang cache mặc định:", err);
  db = getFirestore(app);
}

// Path helper để tuân thủ mọi môi trường
const appId = typeof __app_id !== 'undefined' ? __app_id : 'gianhangkts';
const getCol = (name) => collection(db, 'artifacts', appId, 'public', 'data', name);

const loadFreshInventoryData = async () => {
  const [productsSnap, importsSnap, ordersSnap] = await Promise.all([
    getDocs(getCol('products')),
    getDocs(getCol('imports')),
    getDocs(getCol('orders'))
  ]);

  return {
    products: productsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })),
    imports: importsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })),
    orders: ordersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }))
  };
};

const loadFreshProductsData = async () => {
  const productsSnap = await getDocs(getCol('products'));
  return productsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
};

const formatStockProblems = (items) => items
  .map(item => `${item.name}: can ${item.available ?? item.stockQty}, dang thao tac ${item.requested ?? ''}`.trim())
  .join('\n');

const getAffectedNegativeStockItems = (inventory, productIds) => {
  const affectedIds = new Set(productIds);
  return getNegativeStockItems(inventory).filter(item => affectedIds.has(item.id));
};

const isValidReceiptItems = (items) => items.every(item =>
  item.productId &&
  Number.isInteger(item.qty) &&
  item.qty > 0 &&
  Number.isInteger(item.cost) &&
  item.cost >= 0
);

// --- HELPER CONSTANTS & FUNCTIONS ---
const FLOAT_MONEY = 300000; // Quỹ đầu ngày 300k

const getShift = (time = new Date()) => {
  const hours = time.getHours();
  const minutes = time.getMinutes();
  const timeInMins = hours * 60 + minutes;

  if (timeInMins >= 8 * 60 && timeInMins < 9 * 60 + 10) return "Ca 1 (08:00 - 09:10)";
  if (timeInMins >= 9 * 60 + 10 && timeInMins < 13 * 60) return "Ca 2 (09:10 - 13:00)";
  if (timeInMins >= 13 * 60 && timeInMins < 14 * 60 + 50) return "Ca 3 (13:00 - 14:50)";
  return "Ca 4 (14:50 - 17:30)";
};

const formatMoney = (amount) => {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
};

const formatDateVN = (dateStr) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
};

const formatDateTimeVN = (date = new Date()) => {
  const d = date.getDate().toString().padStart(2, '0');
  const m = (date.getMonth() + 1).toString().padStart(2, '0');
  const y = date.getFullYear();
  const h = date.getHours().toString().padStart(2, '0');
  const min = date.getMinutes().toString().padStart(2, '0');
  const s = date.getSeconds().toString().padStart(2, '0');
  return `${h}:${min}:${s} ${d}/${m}/${y}`;
};

// --- MAIN APP COMPONENT ---
export default function App() {
  const [currentUser, setCurrentUser] = useState(() => sessionStorage.getItem('pos_user') || null);
  const [activeTab, setActiveTabState] = useState(() => sessionStorage.getItem('pos_tab') || 'pos');

  // Wrapper để đồng bộ activeTab vào sessionStorage
  const setActiveTab = (tab) => {
    setActiveTabState(tab);
    sessionStorage.setItem('pos_tab', tab);
  };
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // App State (Sync with Firebase)
  const [products, setProducts] = useState([]);
  const [imports, setImports] = useState([]);
  const [orders, setOrders] = useState([]);
  const [dataLoaded, setDataLoaded] = useState(false);

  // Firebase Auth State
  const [dbUser, setDbUser] = useState(null);

  // Khởi tạo Firebase Auth (Chỉ cần 1 lần)
  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error("Lỗi xác thực:", err);
      }
    };
    initAuth();

    const unsubscribe = onAuthStateChanged(auth, user => {
      setDbUser(user);
    });
    return () => unsubscribe();
  }, []);
  // Lấy dữ liệu Real-time từ Firestore
  useEffect(() => {
    if (!dbUser || !currentUser) {
      setProducts([]);
      setImports([]);
      setOrders([]);
      setDataLoaded(false);
      return;
    }

    const targetCount = currentUser === 'admin' ? 3 : 2;
    let loadedCount = 0;
    const checkLoaded = () => { loadedCount++; if (loadedCount >= targetCount) setDataLoaded(true); };

    // Lắng nghe mảng Sản phẩm (Thực đơn)
    const unsubProducts = onSnapshot(
      getCol('products'),
      (snap) => {
        const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setProducts(data.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0)));
        checkLoaded();
      },
      (err) => { console.error(err); checkLoaded(); }
    );

    let unsubImports = () => {};
    let unsubOrders;

    if (currentUser === 'admin') {
      // Admin lắng nghe mảng Nhập hàng
      unsubImports = onSnapshot(
        getCol('imports'),
        (snap) => {
          const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          setImports(data.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)));
          checkLoaded();
        },
        (err) => { console.error(err); checkLoaded(); }
      );

      // Admin lắng nghe toàn bộ Đơn hàng
      unsubOrders = onSnapshot(
        getCol('orders'),
        (snap) => {
          const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          setOrders(data.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)));
          checkLoaded();
        },
        (err) => { console.error(err); checkLoaded(); }
      );
    } else {
      // Cashier không cần dữ liệu nhập hàng
      setImports([]);

      // Cashier chỉ lắng nghe đơn hàng của ngày hôm nay (giảm >95% lượng truyền dữ liệu của Đơn hàng)
      const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
      unsubOrders = onSnapshot(
        query(getCol('orders'), where('date', '==', todayStr)),
        (snap) => {
          const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          setOrders(data.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)));
          checkLoaded();
        },
        (err) => { console.error(err); checkLoaded(); }
      );
    }

    return () => {
      unsubProducts();
      unsubImports();
      unsubOrders();
    };
  }, [dbUser, currentUser]);


  // Login Handler (Local UI) — lưu phiên vào sessionStorage
  const handleLogin = (username, password) => {
    const adminUser = import.meta.env.VITE_ADMIN_USERNAME || 'admin';
    const adminPass = import.meta.env.VITE_ADMIN_PASSWORD || 'admin123';
    const cashierUser = import.meta.env.VITE_CASHIER_USERNAME || 'cashier';
    const cashierPass = import.meta.env.VITE_CASHIER_PASSWORD || 'cashier123';

    if (username === adminUser && password === adminPass) {
      setCurrentUser('admin');
      setActiveTab('dashboard');
      sessionStorage.setItem('pos_user', 'admin');
    } else if (username === cashierUser && password === cashierPass) {
      setCurrentUser('cashier');
      setActiveTab('pos');
      sessionStorage.setItem('pos_user', 'cashier');
    } else {
      alert('Sai tài khoản hoặc mật khẩu!');
    }
  };

  // Logout Handler — xóa phiên khỏi sessionStorage
  const handleLogout = () => {
    setCurrentUser(null);
    sessionStorage.removeItem('pos_user');
    sessionStorage.removeItem('pos_tab');
  };

  // Tính tồn kho thực tế - LUÔN dùng stockQty thực từ Firestore làm nguồn duy nhất
  // (stockQty được increment/decrement trực tiếp khi nhập hàng và bán hàng)
  const inventory = useMemo(() => {
    const stock = {};
    products.forEach(p => {
      stock[p.id] = {
        ...p,
        stockQty: p.stockQty || 0,
        totalImportQty: p.totalImportQty || 0,
        totalImportCost: p.totalImportCost || 0,
        imported: (p.totalImportQty || 0) > 0
      };
    });
    return stock;
  }, [products]);

  if (!currentUser) {
    return <LoginScreen onLogin={handleLogin} dbUser={dbUser} />;
  }

  // Hiển thị loading spinner khi dữ liệu đang tải lần đầu
  if (!dataLoaded) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-slate-600 font-medium">Đang tải dữ liệu...</p>
          <p className="text-sm text-slate-400 mt-1">Vui lòng chờ trong giây lát</p>
        </div>
      </div>
    );
  }

  const NavItem = ({ id, icon: Icon, label, roles }) => {
    if (!roles.includes(currentUser)) return null;
    return (
      <button
        onClick={() => { setActiveTab(id); setIsMobileMenuOpen(false); }}
        className={`flex items-center w-full px-4 py-3 rounded-lg font-medium transition-colors ${activeTab === id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-blue-600'
          }`}
      >
        <Icon className="w-5 h-5 mr-3" />
        {label}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row font-sans">
      {/* Mobile Header */}
      <div className="md:hidden bg-white border-b p-4 flex justify-between items-center z-20">
        <div className="font-bold text-xl text-blue-600">POS KINH TẾ SỐ</div>
        <button onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}>
          {isMobileMenuOpen ? <X /> : <Menu />}
        </button>
      </div>

      {/* Sidebar Navigation */}
      <nav className={`${isMobileMenuOpen ? 'block' : 'hidden'} md:block w-full md:w-64 bg-white border-r h-auto md:h-screen flex-shrink-0 p-4 sticky top-0 z-10 overflow-y-auto`}>
        <div className="hidden md:block font-bold text-2xl text-blue-600 mb-8 px-4 text-center">POS KINH TẾ SỐ</div>
        <div className="space-y-2">
          <NavItem id="pos" icon={ShoppingCart} label="Bán Hàng" roles={['admin', 'cashier']} />
          <NavItem id="orders" icon={Receipt} label="Đơn Hàng" roles={['admin', 'cashier']} />
          <NavItem id="dashboard" icon={BarChart3} label="Thống Kê" roles={['admin', 'cashier']} />
          <NavItem id="products" icon={List} label="Menu" roles={['admin']} />
          <NavItem id="inventory" icon={Package} label="Nhập Kho" roles={['admin']} />
        </div>
        <div className="mt-8 pt-8 border-t space-y-4">
          <div className="px-4 text-sm text-slate-500">
            Đang đăng nhập:<br /><span className="font-bold text-slate-800 capitalize">{currentUser === 'admin' ? 'Quản lý' : 'Thu ngân'}</span>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center w-full px-4 py-3 text-red-600 hover:bg-red-50 rounded-lg font-medium transition-colors"
          >
            <LogOut className="w-5 h-5 mr-3" /> Đăng xuất
          </button>
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="flex-1 p-4 md:p-6 h-[calc(100vh-64px)] md:h-screen overflow-y-auto relative">
        {activeTab === 'pos' && <POSScreen inventory={inventory} orders={orders} currentUser={currentUser} />}
        {activeTab === 'products' && <ProductScreen products={products} inventory={inventory} imports={imports} orders={orders} />}
        {activeTab === 'inventory' && <InventoryScreen products={products} imports={imports} inventory={inventory} />}
        {activeTab === 'dashboard' && <DashboardScreen orders={orders} inventory={inventory} currentUser={currentUser} />}
        {activeTab === 'orders' && <OrderScreen orders={orders} currentUser={currentUser} inventory={inventory} />}
      </main>
    </div>
  );
}

// --- LOGIN SCREEN ---
function LoginScreen({ onLogin, dbUser }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-2xl shadow-xl w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-blue-600 mb-2">Đăng Nhập</h1>
          <p className="text-slate-500">Hệ thống quản lý gian hàng</p>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); onLogin(username, password); }} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Tài khoản</label>
            <input
              type="text"
              className="w-full p-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
              value={username} onChange={e => setUsername(e.target.value)} required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Mật khẩu</label>
            <input
              type="password"
              className="w-full p-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
              value={password} onChange={e => setPassword(e.target.value)} required
            />
          </div>
          <button
            type="submit"
            disabled={!dbUser}
            className="w-full bg-blue-600 disabled:bg-slate-400 text-white font-bold py-3 rounded-lg hover:bg-blue-700 transition-colors mt-6"
          >
            {dbUser ? 'Đăng Nhập' : 'Đang kết nối Server...'}
          </button>
        </form>
      </div>
    </div>
  );
}

// --- PRODUCT MANAGEMENT SCREEN (Menu) ---
function ProductScreen({ products, inventory, imports, orders }) {
  const [isEditing, setIsEditing] = useState(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [isService, setIsService] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [image, setImage] = useState('');

  const resetForm = () => {
    setIsEditing(null);
    setName('');
    setPrice('');
    setIsService(false);
    setIsActive(true);
    setImage('');
  };

  const handleEdit = (p) => {
    setIsEditing(p.id);
    setName(p.name);
    setPrice(p.price);
    setIsService(p.isService);
    setIsActive(p.isActive !== false);
    setImage(p.image || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 120; // Giới hạn kích thước ảnh làm thumbnail để tối ưu hóa Egress Firestore
        let width = img.width;
        let height = img.height;

        if (width > MAX_WIDTH) {
          height = Math.round((height * MAX_WIDTH) / width);
          width = MAX_WIDTH;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
        setImage(dataUrl);
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!name || !price) return;

    try {
      if (isEditing) {
        await setDoc(doc(getCol('products'), isEditing), {
          name, price: parseInt(price), isService, isActive, image: image || null
        }, { merge: true });
      } else {
        const newId = `P${Date.now()}`;
        await setDoc(doc(getCol('products'), newId), {
          id: newId,
          name,
          price: parseInt(price),
          isService,
          isActive: true,
          image: image || null,
          timestamp: Date.now()
        });
      }
      resetForm();
    } catch (err) {
      console.error(err);
      alert("Đã xảy ra lỗi khi lưu món!");
    }
  };

  const handleDelete = async (id) => {
    const hasImports = imports.some(imp => {
      if (imp.items && Array.isArray(imp.items)) {
        return imp.items.some(item => item.productId === id);
      }
      return imp.productId === id;
    });
    const hasOrders = orders && orders.some(o => o.status !== 'deleted' && o.items.some(item => item.id === id));
    if (hasImports || hasOrders) {
      const reason = hasImports ? "đã có dữ liệu nhập kho" : "đã có dữ liệu bán hàng";
      if (window.confirm(`Món này ${reason} nên không thể xóa vĩnh viễn. Bạn có muốn ẨN (Ngừng bán) món này khỏi POS không?`)) {
        await setDoc(doc(getCol('products'), id), { isActive: false }, { merge: true });
      }
      return;
    }
    if (window.confirm("Bạn có chắc chắn muốn xóa món này khỏi menu?")) {
      await deleteDoc(doc(getCol('products'), id));
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-xl shadow-sm border">
        <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center">
          {isEditing ? <Edit className="w-5 h-5 mr-2" /> : <Plus className="w-5 h-5 mr-2" />}
          {isEditing ? 'Sửa thông tin món' : 'Thêm món mới vào Menu'}
        </h2>
        <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-2 lg:col-span-1 flex flex-col gap-2">
            <label className="block text-sm text-slate-600 mb-1">Ảnh món</label>
            {image ? (
              <div className="relative w-16 h-16">
                <img src={image} className="w-16 h-16 object-cover rounded-lg shadow-sm border border-slate-200" alt="Preview" />
                <button type="button" onClick={() => setImage('')} className="absolute -top-2 -right-2 bg-red-500 hover:bg-red-600 text-white rounded-full p-0.5 shadow transition-all"><X className="w-3 h-3" /></button>
              </div>
            ) : (
              <label className="w-16 h-16 border-2 border-dashed border-slate-300 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-50 text-slate-400 transition-colors" title="Thêm ảnh hoặc Chụp ảnh">
                <Plus className="w-6 h-6" />
                <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
              </label>
            )}
          </div>
          <div className="md:col-span-4 lg:col-span-3">
            <label className="block text-sm text-slate-600 mb-1">Tên món / Dịch vụ</label>
            <input type="text" className="w-full border p-2 rounded-lg" value={name} onChange={e => setName(e.target.value)} required placeholder="VD: Cơm cháy" />
          </div>
          <div className="md:col-span-3 lg:col-span-2">
            <label className="block text-sm text-slate-600 mb-1">Giá bán (VNĐ)</label>
            <input type="number" min="0" className="w-full border p-2 rounded-lg" value={price} onChange={e => setPrice(e.target.value)} required placeholder="VD: 20000" />
          </div>
          <div className="md:col-span-3 lg:col-span-6 flex flex-wrap gap-4 pb-2">
            <div className="flex items-center gap-2">
              <input type="checkbox" id="isService" checked={isService} onChange={e => setIsService(e.target.checked)} className="w-4 h-4" />
              <label htmlFor="isService" className="text-sm text-slate-700 cursor-pointer w-max">Là Dịch vụ<br /><span className="text-xs text-slate-500 hidden lg:inline">(Không lấy từ kho)</span></label>
            </div>
            {isEditing && (
              <div className="flex items-center gap-2">
                <input type="checkbox" id="isActive" checked={isActive} onChange={e => setIsActive(e.target.checked)} className="w-4 h-4" />
                <label htmlFor="isActive" className="text-sm text-slate-700 cursor-pointer w-max">Trạng thái<br /><span className="text-xs text-slate-500 hidden lg:inline">{isActive ? 'Đang bán' : 'Ngừng bán'}</span></label>
              </div>
            )}
          </div>
          <div className="md:col-span-12 flex gap-2 mt-2">
            <button type="submit" className="bg-blue-600 text-white font-bold px-5 py-2 rounded-lg hover:bg-blue-700 active:scale-95 transition-all flex items-center shadow-sm">
              <Save className="w-4 h-4 mr-2" /> {isEditing ? 'Lưu Thay Đổi' : 'Thêm Món'}
            </button>
            {isEditing && (
              <button type="button" onClick={resetForm} className="bg-slate-200 text-slate-700 font-bold px-5 py-2 rounded-lg hover:bg-slate-300 transition-colors">
                Hủy
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
        <div className="p-4 border-b bg-slate-50 font-bold text-slate-800">Danh sách Thực Đơn</div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-slate-100 text-slate-600">
              <tr>
                <th className="p-3">Tên món</th>
                <th className="p-3">Giá bán</th>
                <th className="p-3">Loại</th>
                <th className="p-3">Trạng thái</th>
                <th className="p-3">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {products.map(p => (
                <tr key={p.id} className={`border-b hover:bg-slate-50 ${p.isActive === false ? 'opacity-60 bg-slate-50' : ''}`}>
                  <td className="p-3 font-medium">{p.name}</td>
                  <td className="p-3 font-semibold text-blue-600">{formatMoney(p.price)}</td>
                  <td className="p-3">
                    {p.isService
                      ? <span className="px-2 py-1 bg-purple-100 text-purple-700 rounded text-xs">Dịch vụ</span>
                      : <span className="px-2 py-1 bg-slate-100 text-slate-700 rounded text-xs">Hàng hóa</span>}
                  </td>
                  <td className="p-3">
                    {p.isActive !== false
                      ? <span className="text-emerald-600 text-xs font-medium">Đang bán</span>
                      : <span className="text-red-500 text-xs font-medium">Ngừng bán</span>}
                  </td>
                  <td className="p-3 flex gap-2">
                    <button onClick={() => handleEdit(p)} className="p-1.5 bg-blue-100 text-blue-600 rounded hover:bg-blue-200" title="Sửa">
                      <Edit className="w-4 h-4" />
                    </button>
                    <button onClick={() => handleDelete(p.id)} className="p-1.5 bg-red-100 text-red-600 rounded hover:bg-red-200" title="Xóa">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {products.length === 0 && (
                <tr><td colSpan="5" className="p-6 text-center text-slate-500">Chưa có món nào trong thực đơn. Mời thêm món mới!</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// --- POS SCREEN (Bán hàng) ---
function POSScreen({ inventory, orders, currentUser }) {
  const [cart, setCart] = useState([]);
  const [shiftDate, setShiftDate] = useState(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const [shiftName, setShiftName] = useState(getShift());
  const [note, setNote] = useState('');
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [mobileTab, setMobileTab] = useState('menu'); // 'menu' | 'cart'

  const displayProducts = Object.values(inventory)
    .filter(p => (p.imported || p.isService) && p.isActive !== false)
    .sort((a, b) => a.name.localeCompare(b.name, 'vi', { sensitivity: 'base' }));

  const addToCart = (product) => {
    const existing = cart.find(item => item.id === product.id);
    const currentQtyInCart = existing ? existing.qty : 0;

    if (!product.isService && currentQtyInCart >= product.stockQty) {
      alert('Không đủ số lượng trong kho!');
      return;
    }

    if (existing) {
      setCart(cart.map(item => item.id === product.id ? { ...item, qty: item.qty + 1 } : item));
    } else {
      setCart([...cart, { ...product, qty: 1 }]);
    }
  };

  const updateCartQty = (id, delta) => {
    setCart(cart.map(item => {
      if (item.id === id) {
        const productInfo = inventory[id];
        const newQty = item.qty + delta;
        if (newQty <= 0) return null;
        if (!productInfo.isService && newQty > productInfo.stockQty) {
          alert('Không đủ tồn kho!');
          return item;
        }
        return { ...item, qty: newQty };
      }
      return item;
    }).filter(Boolean));
  };

  const total = cart.reduce((sum, item) => sum + (item.price * item.qty), 0);

  const handleCheckout = async (method) => {
    if (cart.length === 0 || isCheckingOut) return;
    setIsCheckingOut(true);
    const author = currentUser === 'admin' ? 'Admin' : 'Thu Ngân';
    const orderId = `ORD${Date.now().toString().slice(-6)}`;

    const todayOrders = orders.filter(o => o.date === shiftDate);
    const dailyIndex = todayOrders.length + 1;
    const dailyOrderNumber = `Đơn ${dailyIndex.toString().padStart(3, '0')}`;

    const newOrder = {
      id: orderId,
      dailyOrderNumber,
      items: cart.map(({ image, ...rest }) => rest),
      total,
      method,
      date: shiftDate,
      time: new Date().toLocaleTimeString(),
      shift: shiftName,
      note: note.trim(),
      status: 'completed',
      timestamp: Date.now(),
      history: [{
        time: formatDateTimeVN(new Date()),
        user: author,
        action: `Tạo mới đơn hàng (${method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'})`
      }]
    };

    try {
      const [freshProducts, freshTodayOrdersSnap] = await Promise.all([
        loadFreshProductsData(),
        getDocs(query(getCol('orders'), where('date', '==', shiftDate)))
      ]);
      const freshTodayOrders = freshTodayOrdersSnap.docs.map(doc => doc.data());

      const freshInventory = {};
      freshProducts.forEach(p => {
        freshInventory[p.id] = {
          ...p,
          stockQty: p.stockQty || 0,
          totalImportQty: p.totalImportQty || 0,
          totalImportCost: p.totalImportCost || 0,
          imported: (p.totalImportQty || 0) > 0
        };
      });
      const shortages = getShortageItems(cart, freshInventory);

      if (shortages.length > 0) {
        alert(`Khong du ton kho, vui long kiem tra lai:\n${formatStockProblems(shortages)}`);
        return;
      }

      const dailyOrderPrefix = dailyOrderNumber.replace(/\d+$/, '');
      newOrder.dailyOrderNumber = `${dailyOrderPrefix}${(freshTodayOrders.length + 1).toString().padStart(3, '0')}`;
      await setDoc(doc(getCol('orders'), orderId), newOrder);

      // Trừ kho sản phẩm (nếu không phải dịch vụ)
      for (const item of cart) {
        if (!item.isService) {
          await setDoc(doc(getCol('products'), item.id), {
            stockQty: increment(-item.qty)
          }, { merge: true });
        }
      }

      setCart([]);
      setNote('');
      setMobileTab('menu');
    } catch (err) {
      console.error(err);
      alert("Lỗi khi kết nối hệ thống! Không lưu được đơn hàng.");
    } finally {
      setIsCheckingOut(false);
    }
  };

  return (
    <div className="h-full flex flex-col md:flex-row gap-6 relative">
      {/* Cột chọn món: ẩn đi trên mobile nếu đang xem giỏ hàng */}
      <div className={`flex-1 flex flex-col pb-20 md:pb-0 ${mobileTab === 'cart' ? 'hidden md:flex' : 'flex'}`}>
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 bg-white p-4 rounded-xl shadow-sm gap-4 border">
          <h2 className="text-xl font-bold text-slate-800">Chọn Món</h2>
          <div className="flex gap-2 w-full md:w-auto">
            <input type="date" value={shiftDate} onChange={e => setShiftDate(e.target.value)} className="border p-2 rounded text-sm flex-1 md:flex-none outline-none focus:ring-2 focus:ring-blue-500" />
            <select value={shiftName} onChange={e => setShiftName(e.target.value)} className="border p-2 rounded text-sm flex-1 md:flex-none outline-none focus:ring-2 focus:ring-blue-500">
              <option>Ca 1 (08:00 - 09:10)</option>
              <option>Ca 2 (09:10 - 13:00)</option>
              <option>Ca 3 (13:00 - 14:50)</option>
              <option>Ca 4 (14:50 - 17:30)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 overflow-y-auto pb-4 content-start">
          {displayProducts.map(p => {
            const isOutOfStock = !p.isService && p.stockQty <= 0;
            return (
              <button
                key={p.id}
                disabled={isOutOfStock}
                onClick={() => addToCart(p)}
                className={`bg-white rounded-xl shadow-sm border-2 text-left transition-all overflow-hidden flex flex-row items-center p-2.5 h-28 lg:h-32 ${isOutOfStock ? 'opacity-50 border-slate-200 cursor-not-allowed' : 'border-slate-300 hover:border-blue-500 hover:shadow-md active:scale-95'
                  }`}
              >
                {p.image ? (
                  <>
                    {/* Khung ảnh vuông 2x2, bo góc, crop chính giữa */}
                    <div className="w-20 h-20 lg:w-24 lg:h-24 flex-shrink-0 rounded-lg overflow-hidden border border-slate-100 shadow-sm">
                      <img src={p.image} className="w-full h-full object-cover object-center" alt={p.name} />
                    </div>
                    {/* Phần nội dung nốt không gian còn lại (khoảng 4x3) */}
                    <div className="flex-1 pl-3.5 h-full flex flex-col justify-center overflow-hidden">
                      <div className="font-bold text-slate-800 line-clamp-2 leading-snug text-sm lg:text-base">{p.name}</div>
                      <div className="mt-1">
                        <div className="text-blue-600 font-bold text-base lg:text-lg">{formatMoney(p.price)}</div>
                        <div className="text-xs text-slate-500 mt-0.5 font-medium">
                          {p.isService ? 'Dịch vụ' : `Tồn: ${p.stockQty}`}
                        </div>
                        {isOutOfStock && <div className="text-[10px] font-bold text-white bg-red-500 px-1 py-0.5 rounded w-max mt-1">HẾT HÀNG</div>}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="pl-1.5 h-full flex flex-col justify-center w-full">
                    <div className="font-bold text-slate-800 line-clamp-2 leading-snug text-sm lg:text-base">{p.name}</div>
                    <div className="mt-1">
                      <div className="text-blue-600 font-bold text-base lg:text-lg">{formatMoney(p.price)}</div>
                      <div className="text-xs text-slate-500 mt-1 font-medium">
                        {p.isService ? 'Dịch vụ' : `Tồn: ${p.stockQty}`}
                      </div>
                      {isOutOfStock && <div className="text-[10px] font-bold text-white bg-red-500 px-1 py-0.5 rounded w-max mt-1">HẾT HÀNG</div>}
                    </div>
                  </div>
                )}
              </button>
            )
          })}
          {displayProducts.length === 0 && (
            <div className="col-span-full p-8 text-center text-slate-500 bg-white rounded-xl border-2 border-dashed">
              Chưa có hàng trong kho. Vui lòng báo Admin thêm Menu và Nhập hàng!
            </div>
          )}
        </div>
      </div>

      {/* Cột giỏ hàng: ẩn đi trên mobile nếu đang chọn món */}
      <div className={`w-full md:w-[350px] bg-white rounded-xl shadow-sm flex flex-col border h-[calc(100vh-140px)] md:h-auto md:max-h-[100%] flex-shrink-0 ${mobileTab === 'menu' ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-4 border-b bg-slate-50 rounded-t-xl flex justify-between items-center">
          <h2 className="text-lg font-bold text-slate-800 flex items-center">
            <ShoppingCart className="w-5 h-5 mr-2" /> Giỏ hàng
          </h2>
          {/* Nút quay lại chọn món trên Mobile */}
          <button
            type="button"
            onClick={() => setMobileTab('menu')}
            className="md:hidden text-blue-600 font-bold flex items-center gap-1 text-sm bg-blue-50 hover:bg-blue-100 px-3.5 py-1.5 rounded-lg active:scale-95 transition-all"
          >
            ← Chọn món
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {cart.length === 0 ? (
            <div className="text-center text-slate-400 py-8 flex flex-col items-center">
              <Package className="w-12 h-12 mb-2 opacity-20" />
              Chưa có món nào
            </div>
          ) : (
            cart.map(item => (
              <div key={item.id} className="flex justify-between items-center border-b pb-3">
                <div className="flex-1 pr-2">
                  <div className="font-semibold text-slate-800 leading-tight">{item.name}</div>
                  <div className="text-sm text-slate-500">{formatMoney(item.price)}</div>
                </div>
                <div className="flex items-center gap-2 bg-slate-100 rounded-lg p-1">
                  <button onClick={() => updateCartQty(item.id, -1)} className="p-2.5 md:p-1.5 bg-white rounded shadow-sm hover:bg-slate-50 active:bg-slate-200 transition-colors"><Minus className="w-4 h-4 text-slate-700" /></button>
                  <span className="w-6 text-center font-bold text-slate-800">{item.qty}</span>
                  <button onClick={() => updateCartQty(item.id, 1)} className="p-2.5 md:p-1.5 bg-white rounded shadow-sm hover:bg-slate-50 active:bg-slate-200 transition-colors"><Plus className="w-4 h-4 text-slate-700" /></button>
                </div>
              </div>
            ))
          )}
        </div>

        {cart.length > 0 && (
          <div className="mx-4 mb-2 border-t pt-3">
            <input
              type="text"
              placeholder="Ghi chú đơn hàng (không bắt buộc)..."
              className="w-full p-2 text-sm border rounded bg-slate-50 outline-none focus:ring-1 focus:ring-blue-400"
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </div>
        )}

        <div className="p-4 border-t bg-slate-50 rounded-b-xl">
          <div className="flex justify-between items-center mb-4">
            <span className="text-slate-600 font-medium">Tổng thanh toán:</span>
            <span className="text-2xl font-bold text-blue-600">{formatMoney(total)}</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => handleCheckout('cash')}
              disabled={cart.length === 0 || isCheckingOut}
              className="bg-emerald-600 disabled:bg-slate-300 text-white p-3 rounded-lg font-bold flex flex-col items-center justify-center hover:bg-emerald-700 active:scale-95 transition-all"
            >
              <Wallet className="w-6 h-6 mb-1" /> Tiền Mặt
            </button>
            <button
              onClick={() => handleCheckout('transfer')}
              disabled={cart.length === 0 || isCheckingOut}
              className="bg-blue-600 disabled:bg-slate-300 text-white p-3 rounded-lg font-bold flex flex-col items-center justify-center hover:bg-blue-700 active:scale-95 transition-all"
            >
              <CreditCard className="w-6 h-6 mb-1" /> Chuyển Khoản
            </button>
          </div>
        </div>
      </div>

      {/* Thanh Giỏ Hàng Nổi dưới cùng (Chỉ hiển thị trên mobile khi có hàng và đang ở tab menu) */}
      {mobileTab === 'menu' && cart.length > 0 && (
        <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 shadow-[0_-4px_10px_rgba(0,0,0,0.05)] px-4 py-3.5 flex justify-between items-center z-40">
          <div className="flex flex-col">
            <span className="text-xs text-slate-500 font-semibold">Giỏ hàng ({cart.reduce((s, i) => s + i.qty, 0)} món)</span>
            <span className="text-xl font-extrabold text-blue-600">{formatMoney(total)}</span>
          </div>
          <button
            type="button"
            onClick={() => setMobileTab('cart')}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-5 rounded-xl active:scale-95 transition-all text-sm flex items-center gap-2 shadow-md shadow-blue-200"
          >
            <ShoppingCart className="w-4 h-4" /> Xem giỏ hàng →
          </button>
        </div>
      )}
    </div>
  );
}

// --- ORDER SCREEN (Quản lý đơn) ---
function OrderScreen({ orders, currentUser, inventory }) {
  const [filterDate, setFilterDate] = useState(new Date().toISOString().split('T')[0]);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewReceipt, setViewReceipt] = useState(null);
  const [editingOrder, setEditingOrder] = useState(null);
  const [editCart, setEditCart] = useState([]);
  const [editMethod, setEditMethod] = useState('');
  const [editNote, setEditNote] = useState('');

  const handleDelete = async (order) => {
    if (window.confirm("Bạn có chắc chắn muốn hủy đơn này? Hàng hóa sẽ được cộng lại vào kho.")) {
      try {
        await setDoc(doc(getCol('orders'), order.id), {
          status: 'deleted',
          history: [...(order.history || []), {
            time: formatDateTimeVN(new Date()),
            user: currentUser === 'admin' ? 'Admin' : 'Thu Ngân',
            action: 'Hủy đơn hàng'
          }]
        }, { merge: true });

        // Cộng trả kho (nếu đơn chưa hủy trước đó)
        if (order.status !== 'deleted') {
          for (const item of order.items) {
            if (!item.isService) {
              await setDoc(doc(getCol('products'), item.id), {
                stockQty: increment(item.qty)
              }, { merge: true });
            }
          }
        }
      } catch (err) {
        console.error(err);
        alert("Lỗi! Không thể hủy đơn.");
      }
    }
  };

  const handlePermanentDelete = async (order) => {
    if (window.confirm("CẢNH BÁO: Bạn có chắc chắn muốn XÓA VĨNH VIỄN đơn hàng này khỏi hệ thống? Thao tác này không thể hoàn tác.")) {
      try {
        await deleteDoc(doc(getCol('orders'), order.id));

        // Cộng trả kho (nếu đơn chưa hủy trước đó)
        if (order.status !== 'deleted') {
          for (const item of order.items) {
            if (!item.isService) {
              await setDoc(doc(getCol('products'), item.id), {
                stockQty: increment(item.qty)
              }, { merge: true });
            }
          }
        }

        alert("Đã xóa vĩnh viễn đơn hàng.");
      } catch (err) {
        console.error(err);
        alert("Lỗi! Không thể xóa vĩnh viễn đơn hàng.");
      }
    }
  };

  const startEdit = (order) => {
    setEditingOrder(order);
    setEditCart([...order.items]);
    setEditMethod(order.method);
    setEditNote(order.note || '');
  };

  const getAvailableStockForEdit = (product) => {
    if (product.isService) return Infinity;
    const currentStock = product.stockQty;
    const originalQtyInOrder = editingOrder.items.find(i => i.id === product.id)?.qty || 0;
    return currentStock + originalQtyInOrder;
  };

  const updateEditCartQty = (product, delta) => {
    const existing = editCart.find(item => item.id === product.id);
    const currentQty = existing ? existing.qty : 0;
    const newQty = currentQty + delta;

    if (newQty <= 0) {
      setEditCart(editCart.filter(item => item.id !== product.id));
      return;
    }
    if (newQty > getAvailableStockForEdit(product)) {
      alert('Không đủ tồn kho!');
      return;
    }
    if (existing) {
      setEditCart(editCart.map(item => item.id === product.id ? { ...item, qty: newQty } : item));
    } else {
      setEditCart([...editCart, { ...product, qty: 1 }]);
    }
  };

  const saveEdit = async () => {
    if (editCart.length === 0) {
      alert('Đơn hàng trống! Hãy nhấn nút Hủy Đơn ở ngoài nếu không còn món nào.');
      return;
    }

    let changes = [];
    const oldItems = editingOrder.items;

    oldItems.forEach(oldItem => {
      const newItem = editCart.find(i => i.id === oldItem.id);
      if (!newItem) {
        changes.push(`Xóa ${oldItem.name}`);
      } else if (oldItem.qty !== newItem.qty) {
        changes.push(`Đổi ${oldItem.name}: ${oldItem.qty} -> ${newItem.qty}`);
      }
    });

    editCart.forEach(newItem => {
      const oldItem = oldItems.find(i => i.id === newItem.id);
      if (!oldItem) {
        changes.push(`Thêm ${newItem.qty}x ${newItem.name}`);
      }
    });

    if (editingOrder.method !== editMethod) {
      changes.push(`Đổi TT: ${editingOrder.method === 'cash' ? 'Tiền mặt' : 'CK'} -> ${editMethod === 'cash' ? 'Tiền mặt' : 'CK'}`);
    }
    if ((editingOrder.note || '') !== editNote.trim()) {
      changes.push(`Đổi ghi chú`);
    }

    if (changes.length === 0) {
      setEditingOrder(null);
      return;
    }

    const newTotal = editCart.reduce((sum, item) => sum + (item.price * item.qty), 0);
    const author = currentUser === 'admin' ? 'Admin' : 'Thu Ngân';

    try {
      const freshProducts = await loadFreshProductsData();
      const freshProductsMap = {};
      freshProducts.forEach(p => {
        freshProductsMap[p.id] = p;
      });

      const negativeItems = [];
      const affectedIds = new Set([
        ...oldItems.map(item => item.id),
        ...editCart.map(item => item.id)
      ]);

      for (const pid of affectedIds) {
        const product = freshProductsMap[pid];
        if (product && !product.isService) {
          const oldItem = oldItems.find(i => i.id === pid);
          const newItem = editCart.find(i => i.id === pid);
          const oldQty = oldItem ? oldItem.qty : 0;
          const newQty = newItem ? newItem.qty : 0;
          const currentStock = product.stockQty || 0;
          const finalStock = currentStock + oldQty - newQty;
          if (finalStock < 0) {
            negativeItems.push({
              id: pid,
              name: product.name,
              available: currentStock + oldQty,
              requested: newQty
            });
          }
        }
      }

      if (negativeItems.length > 0) {
        alert(`Khong du ton kho de sua don:\n${formatStockProblems(negativeItems)}`);
        return;
      }

      await setDoc(doc(getCol('orders'), editingOrder.id), {
        items: editCart,
        total: newTotal,
        method: editMethod,
        note: editNote.trim(),
        history: [...(editingOrder.history || []), {
          time: formatDateTimeVN(new Date()),
          user: author,
          action: changes.join(', ')
        }]
      }, { merge: true });

      // Tính chênh lệch kho cho từng sản phẩm
      const diffMap = {};
      oldItems.forEach(item => {
        if (!item.isService) {
          diffMap[item.id] = (diffMap[item.id] || 0) - item.qty;
        }
      });
      editCart.forEach(item => {
        if (!item.isService) {
          diffMap[item.id] = (diffMap[item.id] || 0) + item.qty;
        }
      });
      for (const id of Object.keys(diffMap)) {
        const qtyDiff = diffMap[id];
        if (qtyDiff !== 0) {
          await setDoc(doc(getCol('products'), id), {
            stockQty: increment(-qtyDiff)
          }, { merge: true });
        }
      }

      alert('Đã cập nhật đơn hàng thành công!');
      setEditingOrder(null);
    } catch (err) {
      console.error(err);
      alert("Lỗi hệ thống khi sửa đơn.");
    }
  };

  const filteredOrders = useMemo(() => {
    let result = orders;
    if (filterDate) result = result.filter(o => o.date === filterDate);
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter(o =>
        (o.id && o.id.toLowerCase().includes(q)) ||
        (o.dailyOrderNumber && o.dailyOrderNumber.toString().toLowerCase().includes(q)) ||
        (o.items && o.items.some(item => item.name && item.name.toLowerCase().includes(q)))
      );
    }
    return result;
  }, [orders, filterDate, searchQuery]);

  return (
    <div className="bg-white rounded-xl shadow-sm border h-full flex flex-col relative">
      <div className="p-4 border-b bg-slate-50 font-bold text-slate-800 flex flex-col gap-3">
        <div className="flex justify-between items-center">
          <span>Danh Sách Đơn Hàng</span>
          <div className="flex items-center gap-2 font-normal">
            <Calendar className="w-4 h-4 text-slate-500" />
            <input
              type="date"
              value={filterDate}
              onChange={e => setFilterDate(e.target.value)}
              className="border p-2 rounded outline-none focus:ring-2 focus:ring-blue-500 text-sm"
            />
            <button
              onClick={() => setFilterDate('')}
              className={`text-sm px-3 py-1.5 rounded-lg transition-colors ${filterDate === '' ? 'bg-blue-600 text-white font-bold' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'}`}
            >
              Toàn bộ
            </button>
          </div>
        </div>
        <div className="relative font-normal">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Tìm theo mã đơn hoặc tên sản phẩm..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-sm bg-white"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-auto p-4">
        {filteredOrders.length === 0 ? (
          <div className="text-center text-slate-400 py-10">{searchQuery ? `Không tìm thấy đơn hàng nào khớp "${searchQuery}"` : 'Chưa có đơn hàng nào'}</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredOrders.map(order => (
              <div key={order.id} className={`border rounded-xl p-4 flex flex-col ${order.status === 'deleted' ? 'bg-red-50 border-red-200' : 'bg-white hover:shadow-md transition-shadow'}`}>
                <div className="flex justify-between items-start mb-3 border-b pb-3">
                  <div>
                    <div className="font-bold text-slate-800 text-lg flex items-center">
                      <span className="text-blue-600 mr-2">{order.dailyOrderNumber || 'Đơn cũ'}</span>
                      <span className="text-sm font-medium text-slate-500">{order.id}</span>
                      {order.status === 'deleted' && <span className="ml-2 px-2 py-0.5 bg-red-500 text-white text-xs rounded-full">ĐÃ HỦY</span>}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex items-center">
                      <Clock className="w-3 h-3 mr-1" /> {formatDateVN(order.date)} | {order.time}
                    </div>
                    <div className="text-sm mt-1">
                      Thanh toán: <span className={`font-semibold ${order.method === 'cash' ? 'text-emerald-600' : 'text-blue-600'}`}>{order.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}</span>
                    </div>
                    {order.note && (
                      <div className="text-xs mt-1 text-amber-600 bg-amber-50 px-2 py-1 rounded w-fit italic border border-amber-100">
                        Ghi chú: {order.note}
                      </div>
                    )}
                  </div>
                  <div className="text-right flex flex-col items-end">
                    <div className="font-bold text-xl text-slate-800">{formatMoney(order.total)}</div>
                  </div>
                </div>

                <div className="text-sm text-slate-600 space-y-1 mb-4 flex-1">
                  {order.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between">
                      <span><span className="font-bold text-slate-800">{item.qty}</span>x {item.name}</span>
                      <span>{formatMoney(item.price * item.qty)}</span>
                    </div>
                  ))}
                </div>

                {order.history && order.history.length > 1 && (
                  <div className="bg-slate-50 rounded p-2 mb-4 text-xs text-slate-500 space-y-1 border border-slate-100">
                    <div className="font-bold text-slate-600 mb-1 flex items-center"><History className="w-3 h-3 mr-1" /> Lịch sử chỉnh sửa:</div>
                    {order.history.slice(1).map((log, idx) => (
                      <div key={idx} className="flex flex-col">
                        <span className="font-medium text-slate-700">[{log.time}] {log.user}:</span>
                        <span className="italic pl-2">- {log.action}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t flex flex-wrap gap-2 justify-end mt-auto">
                  <button onClick={() => setViewReceipt(order)} className="px-3 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded text-sm font-medium flex items-center transition-colors">
                    <Printer className="w-4 h-4 mr-1.5" /> In Bill
                  </button>
                  {order.status !== 'deleted' && (
                    <>
                      <button onClick={() => startEdit(order)} className="px-3 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded text-sm font-medium flex items-center transition-colors">
                        <Edit className="w-4 h-4 mr-1.5" /> Sửa
                      </button>
                      <button onClick={() => handleDelete(order)} className="px-3 py-1.5 bg-red-50 text-red-600 hover:bg-red-100 rounded text-sm font-medium flex items-center transition-colors">
                        <Trash2 className="w-4 h-4 mr-1.5" /> Hủy
                      </button>
                    </>
                  )}
                  {currentUser === 'admin' && (
                    <button onClick={() => handlePermanentDelete(order)} className="px-3 py-1.5 bg-red-600 text-white hover:bg-red-700 rounded text-sm font-medium flex items-center transition-colors">
                      <Trash2 className="w-4 h-4 mr-1.5" /> Xóa vĩnh viễn
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {editingOrder && (
        <div className="absolute inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-full flex flex-col overflow-hidden">
            <div className="p-4 border-b bg-blue-600 text-white flex justify-between items-center">
              <h3 className="font-bold text-lg">Chỉnh sửa đơn {editingOrder.id}</h3>
              <button onClick={() => setEditingOrder(null)} className="hover:bg-blue-700 p-1 rounded"><X className="w-6 h-6" /></button>
            </div>

            <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
              <div className="flex-1 p-4 border-r overflow-y-auto bg-slate-50">
                <h4 className="font-bold text-slate-700 mb-3 text-sm uppercase">Menu</h4>
                <div className="grid grid-cols-2 gap-2">
                  {Object.values(inventory).filter(p => (p.imported || p.isService) && p.isActive !== false).map(p => {
                    const available = getAvailableStockForEdit(p);
                    const isOutOfStock = available <= 0;
                    return (
                      <button
                        key={p.id} disabled={isOutOfStock} onClick={() => updateEditCartQty(p, 1)}
                        className={`p-2 bg-white border rounded text-left ${isOutOfStock ? 'opacity-50' : 'hover:border-blue-500'}`}
                      >
                        <div className="font-bold text-sm truncate">{p.name}</div>
                        <div className="text-blue-600 text-xs font-semibold">{formatMoney(p.price)}</div>
                        <div className="text-[10px] text-slate-500 mt-1">{p.isService ? 'Dịch vụ' : `Khả dụng: ${available}`}</div>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="w-full md:w-[350px] p-4 flex flex-col bg-white">
                <h4 className="font-bold text-slate-700 mb-3 text-sm uppercase">Giỏ hàng</h4>
                <div className="flex-1 overflow-y-auto space-y-3 pr-2">
                  {editCart.map(item => (
                    <div key={item.id} className="flex justify-between items-center border-b pb-2">
                      <div className="flex-1 pr-2">
                        <div className="font-semibold text-sm">{item.name}</div>
                        <div className="text-xs text-slate-500">{formatMoney(item.price)}</div>
                      </div>
                      <div className="flex items-center gap-2 bg-slate-100 rounded p-1">
                        <button onClick={() => updateEditCartQty(item, -1)} className="p-1 bg-white rounded shadow-sm"><Minus className="w-3 h-3" /></button>
                        <span className="w-4 text-center text-sm font-bold">{item.qty}</span>
                        <button onClick={() => updateEditCartQty(item, 1)} className="p-1 bg-white rounded shadow-sm"><Plus className="w-3 h-3" /></button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-3">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Ghi chú đơn hàng</label>
                  <input
                    type="text"
                    className="w-full p-2 text-sm border rounded outline-none focus:border-blue-500 bg-slate-50"
                    value={editNote}
                    onChange={e => setEditNote(e.target.value)}
                    placeholder="Ghi chú..."
                  />
                </div>

                <div className="pt-4 mt-4 border-t border-dashed">
                  <div className="flex justify-between mb-4 font-bold text-lg">
                    <span>Tổng cộng:</span>
                    <span className="text-blue-600">{formatMoney(editCart.reduce((sum, i) => sum + i.price * i.qty, 0))}</span>
                  </div>
                  <div className="mb-4">
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Hình thức thanh toán</label>
                    <div className="flex gap-2">
                      <button onClick={() => setEditMethod('cash')} className={`flex-1 py-2 rounded font-bold text-sm border-2 ${editMethod === 'cash' ? 'bg-emerald-50 border-emerald-500 text-emerald-700' : 'border-slate-200 text-slate-500'}`}>Tiền mặt</button>
                      <button onClick={() => setEditMethod('transfer')} className={`flex-1 py-2 rounded font-bold text-sm border-2 ${editMethod === 'transfer' ? 'bg-blue-50 border-blue-500 text-blue-700' : 'border-slate-200 text-slate-500'}`}>Chuyển khoản</button>
                    </div>
                  </div>
                  <button onClick={saveEdit} className="w-full bg-blue-600 text-white font-bold py-3 rounded-lg hover:bg-blue-700">Lưu Thay Đổi</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {viewReceipt && (
        <div className="absolute inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded w-full max-w-sm flex flex-col relative shadow-2xl animate-in fade-in zoom-in duration-200">
            <button onClick={() => setViewReceipt(null)} className="absolute -right-3 -top-3 bg-red-500 text-white rounded-full p-1 shadow-lg hover:bg-red-600">
              <X className="w-5 h-5" />
            </button>

            <div className="p-6 font-mono text-sm text-slate-800">
              <div className="text-center mb-4 border-b-2 border-dashed pb-4">
                <h2 className="text-xl font-bold uppercase mb-1">POS KINH TẾ SỐ</h2>
                <p className="text-xs">Học viện Chính sách và phát triển</p>
                <p className="text-xs">Số điện thoại: 0343.784.718</p>
              </div>

              <div className="mb-4 border-b-2 border-dashed pb-4 space-y-1">
                <div className="flex justify-between text-xs"><span className="uppercase">Hóa đơn:</span> <span>{viewReceipt.id} {viewReceipt.dailyOrderNumber ? `(${viewReceipt.dailyOrderNumber})` : ''}</span></div>
                <div className="flex justify-between text-xs"><span className="uppercase">Ngày:</span> <span>{formatDateVN(viewReceipt.date)} {viewReceipt.time}</span></div>
                <div className="flex justify-between text-xs"><span className="uppercase">Thu ngân:</span> <span>{viewReceipt.history?.[0]?.user || 'N/A'}</span></div>
                {viewReceipt.note && (
                  <div className="text-xs pt-1 italic border-t border-dashed mt-1"><span className="uppercase">Ghi chú:</span> {viewReceipt.note}</div>
                )}
              </div>

              <div className="mb-4 border-b-2 border-dashed pb-4">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-dashed"><th className="text-left pb-1">MÓN</th><th className="text-center pb-1">Số lượng</th><th className="text-right pb-1">T.TIỀN</th></tr>
                  </thead>
                  <tbody>
                    {viewReceipt.items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-1 pr-2 truncate max-w-[150px]">{item.name}</td>
                        <td className="py-1 text-center">{item.qty}</td>
                        <td className="py-1 text-right">{new Intl.NumberFormat('vi-VN').format(item.price * item.qty)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mb-4">
                <div className="flex justify-between font-bold text-base">
                  <span>TỔNG CỘNG:</span>
                  <span>{formatMoney(viewReceipt.total)}</span>
                </div>
                <div className="flex justify-between text-xs mt-1">
                  <span>Thanh toán:</span>
                  <span className="uppercase">{viewReceipt.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}</span>
                </div>
              </div>

              <div className="text-center text-xs pt-4 border-t-2 border-dashed">
                <p className="mb-1 font-bold">XIN CHÂN THÀNH CẢM ƠN VÀ HẸN GẶP LẠI!</p>
                <p className="opacity-50 italic">Powered by POS Kinh Tế Số</p>
              </div>
            </div>
            <div className="h-3 w-full bg-[radial-gradient(circle,transparent_4px,#fff_5px)] bg-[length:10px_10px] bg-bottom relative -top-1"></div>
          </div>
        </div>
      )}

    </div>
  );
}

// --- INVENTORY SCREEN (Nhập hàng) ---
function InventoryScreen({ products, imports, inventory }) {
  // State tạo phiếu nhập
  const [receiptDate, setReceiptDate] = useState(new Date().toISOString().split('T')[0]);
  const [receiptTime, setReceiptTime] = useState(new Date().toTimeString().slice(0, 5));
  const [receiptNote, setReceiptNote] = useState('');
  const [receiptItems, setReceiptItems] = useState([]);
  const [selProduct, setSelProduct] = useState('');
  const [selQty, setSelQty] = useState('');
  const [selCost, setSelCost] = useState('');

  // State sửa phiếu
  const [editingReceipt, setEditingReceipt] = useState(null);
  const [editItems, setEditItems] = useState([]);
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editSelProduct, setEditSelProduct] = useState('');
  const [editSelQty, setEditSelQty] = useState('');
  const [editSelCost, setEditSelCost] = useState('');


  const goodProducts = products.filter(p => !p.isService);

  // Thêm món vào phiếu đang tạo
  const addItemToReceipt = () => {
    if (!selProduct || !selQty || !selCost) return;
    const product = products.find(p => p.id === selProduct);
    if (!product) return;
    const existing = receiptItems.find(i => i.productId === selProduct);
    if (existing) {
      setReceiptItems(receiptItems.map(i => i.productId === selProduct
        ? { ...i, qty: i.qty + parseInt(selQty), cost: parseInt(selCost) }
        : i
      ));
    } else {
      setReceiptItems([...receiptItems, {
        productId: selProduct,
        productName: product.name,
        qty: parseInt(selQty),
        cost: parseInt(selCost)
      }]);
    }
    setSelQty(''); setSelCost(''); setSelProduct('');
  };

  const removeItemFromReceipt = (productId) => {
    setReceiptItems(receiptItems.filter(i => i.productId !== productId));
  };

  // Lưu phiếu nhập mới
  const saveReceipt = async () => {
    if (receiptItems.length === 0) { alert('Chưa có món nào trong phiếu!'); return; }
    const newId = `REC${Date.now()}`;
    if (!isValidReceiptItems(receiptItems)) { alert('So luong phai lon hon 0 va gia von khong duoc am.'); return; }
    const receipt = {
      id: newId,
      date: receiptDate,
      time: receiptTime,
      note: receiptNote.trim(),
      timestamp: Date.now(),
      items: receiptItems
    };
    try {
      await setDoc(doc(getCol('imports'), newId), receipt);

      // Cập nhật tồn kho và tổng nhập vào sản phẩm
      for (const item of receiptItems) {
        await setDoc(doc(getCol('products'), item.productId), {
          stockQty: increment(item.qty),
          totalImportQty: increment(item.qty),
          totalImportCost: increment(item.qty * item.cost)
        }, { merge: true });
      }

      setReceiptItems([]); setReceiptNote('');
      setReceiptDate(new Date().toISOString().split('T')[0]);
      setReceiptTime(new Date().toTimeString().slice(0, 5));
      alert('Đã lưu phiếu nhập hàng thành công!');
    } catch (err) {
      console.error(err); alert('Lỗi! Không lưu được phiếu nhập.');
    }
  };

  // Mở modal sửa phiếu
  const startEditReceipt = (receipt) => {
    setEditingReceipt(receipt);
    setEditItems([...receipt.items]);
    setEditDate(receipt.date);
    setEditTime(receipt.time || '');
    setEditNote(receipt.note || '');
  };

  const addEditItem = () => {
    if (!editSelProduct || !editSelQty || !editSelCost) return;
    const product = products.find(p => p.id === editSelProduct);
    if (!product) return;
    const existing = editItems.find(i => i.productId === editSelProduct);
    if (existing) {
      setEditItems(editItems.map(i => i.productId === editSelProduct
        ? { ...i, qty: i.qty + parseInt(editSelQty), cost: parseInt(editSelCost) }
        : i
      ));
    } else {
      setEditItems([...editItems, {
        productId: editSelProduct,
        productName: product.name,
        qty: parseInt(editSelQty),
        cost: parseInt(editSelCost)
      }]);
    }
    setEditSelQty(''); setEditSelCost(''); setEditSelProduct('');
  };

  const removeEditItem = (productId) => {
    setEditItems(editItems.filter(i => i.productId !== productId));
  };

  const updateEditItemField = (productId, field, value) => {
    setEditItems(editItems.map(i => i.productId === productId ? { ...i, [field]: parseInt(value) || 0 } : i));
  };

  const saveEditReceipt = async () => {
    if (editItems.length === 0) { alert('Phiếu nhập không được trống!'); return; }
    if (!isValidReceiptItems(editItems)) { alert('So luong phai lon hon 0 va gia von khong duoc am.'); return; }
    try {
      // Tính chênh lệch kho và giá vốn giữa phiếu cũ và phiếu mới
      const oldItemsMap = {};
      editingReceipt.items.forEach(i => {
        oldItemsMap[i.productId] = { qty: i.qty, cost: i.cost };
      });
      const newItemsMap = {};
      editItems.forEach(i => {
        newItemsMap[i.productId] = { qty: i.qty, cost: i.cost };
      });

      const freshProducts = await loadFreshProductsData();
      const freshProductsMap = {};
      freshProducts.forEach(p => {
        freshProductsMap[p.id] = p;
      });

      const negativeItems = [];
      const affectedIds = new Set([
        ...editingReceipt.items.map(item => item.productId),
        ...editItems.map(item => item.productId)
      ]);

      for (const pid of affectedIds) {
        const product = freshProductsMap[pid];
        if (product && !product.isService) {
          const oldItem = editingReceipt.items.find(i => i.productId === pid);
          const newItem = editItems.find(i => i.productId === pid);
          const oldQty = oldItem ? oldItem.qty : 0;
          const newQty = newItem ? newItem.qty : 0;
          const currentStock = product.stockQty || 0;
          const finalStock = currentStock - oldQty + newQty;
          if (finalStock < 0) {
            negativeItems.push({
              id: pid,
              name: product.name,
              available: currentStock,
              requested: oldQty - newQty
            });
          }
        }
      }

      if (negativeItems.length > 0) {
        alert(`Khong the cap nhat phieu nhap vi se lam ton kho am:\n${formatStockProblems(negativeItems)}`);
        return;
      }

      await setDoc(doc(getCol('imports'), editingReceipt.id), {
        date: editDate,
        time: editTime,
        note: editNote.trim(),
        items: editItems
      }, { merge: true });

      // Cập nhật chênh lệch tồn kho và giá vốn lên sản phẩm
      const allProductIds = new Set([
        ...Object.keys(oldItemsMap),
        ...Object.keys(newItemsMap)
      ]);

      for (const pid of allProductIds) {
        const oldQty = oldItemsMap[pid]?.qty || 0;
        const oldCost = oldItemsMap[pid]?.cost || 0;
        const newQty = newItemsMap[pid]?.qty || 0;
        const newCost = newItemsMap[pid]?.cost || 0;

        const qtyDiff = newQty - oldQty;
        const costDiff = (newQty * newCost) - (oldQty * oldCost);

        if (qtyDiff !== 0 || costDiff !== 0) {
          await setDoc(doc(getCol('products'), pid), {
            stockQty: increment(qtyDiff),
            totalImportQty: increment(qtyDiff),
            totalImportCost: increment(costDiff)
          }, { merge: true });
        }
      }

      alert('Đã cập nhật phiếu nhập!');
      setEditingReceipt(null);
    } catch (err) {
      console.error(err); alert('Lỗi khi cập nhật phiếu nhập!');
    }
  };

  const deleteReceipt = async (receipt) => {
    if (window.confirm('Bạn có chắc muốn xóa phiếu nhập này? Tồn kho sẽ bị trừ đi.')) {
      try {
        const freshProducts = await loadFreshProductsData();
        const freshProductsMap = {};
        freshProducts.forEach(p => {
          freshProductsMap[p.id] = p;
        });

        const negativeItems = [];
        for (const item of (receipt.items || [])) {
          const product = freshProductsMap[item.productId];
          if (product && !product.isService) {
            const currentStock = product.stockQty || 0;
            const finalStock = currentStock - item.qty;
            if (finalStock < 0) {
              negativeItems.push({
                id: item.productId,
                name: product.name,
                available: currentStock,
                requested: item.qty
              });
            }
          }
        }

        if (negativeItems.length > 0) {
          alert(`Khong the xoa phieu nhap vi se lam ton kho am:\n${formatStockProblems(negativeItems)}`);
          return;
        }

        await deleteDoc(doc(getCol('imports'), receipt.id));

        // Trừ tồn kho và giá vốn của các mặt hàng trong phiếu nhập bị xóa
        for (const item of (receipt.items || [])) {
          await setDoc(doc(getCol('products'), item.productId), {
            stockQty: increment(-item.qty),
            totalImportQty: increment(-item.qty),
            totalImportCost: increment(-(item.qty * item.cost))
          }, { merge: true });
        }
      } catch (err) {
        console.error(err); alert('Lỗi khi xóa phiếu nhập!');
      }
    }
  };


  // Lọc chỉ phiếu mới (có items[]), nhóm theo ngày
  const receiptImports = imports.filter(imp => imp.items && Array.isArray(imp.items));
  const groupedByDate = receiptImports.reduce((acc, r) => {
    const d = r.date || 'Không rõ ngày';
    if (!acc[d]) acc[d] = [];
    acc[d].push(r);
    return acc;
  }, {});
  const sortedDates = Object.keys(groupedByDate).sort((a, b) => b.localeCompare(a));

  return (
    <div className="space-y-6">
      {/* === TẠO PHIẾU NHẬP === */}
      <div className="bg-white p-6 rounded-xl shadow-sm border">
        <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center"><Plus className="w-5 h-5 mr-2" /> Tạo Phiếu Nhập Kho</h2>

        {/* Ngày, Giờ, Ghi chú */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          <div>
            <label className="block text-sm text-slate-600 mb-1">Ngày nhập</label>
            <input type="date" className="w-full border p-2 rounded outline-none focus:ring-2 focus:ring-blue-500" value={receiptDate} onChange={e => setReceiptDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-sm text-slate-600 mb-1">Giờ nhập</label>
            <input type="time" className="w-full border p-2 rounded outline-none focus:ring-2 focus:ring-blue-500" value={receiptTime} onChange={e => setReceiptTime(e.target.value)} />
          </div>
          <div>
            <label className="block text-sm text-slate-600 mb-1">Ghi chú phiếu</label>
            <input type="text" className="w-full border p-2 rounded outline-none focus:ring-2 focus:ring-blue-500" placeholder="VD: Nhập hàng buổi sáng" value={receiptNote} onChange={e => setReceiptNote(e.target.value)} />
          </div>
        </div>

        {/* Thêm món vào phiếu */}
        <div className="bg-slate-50 p-4 rounded-lg border border-dashed mb-4">
          <h3 className="text-sm font-bold text-slate-700 mb-3">Thêm món vào phiếu</h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Món hàng</label>
              <select className="w-full border p-2 rounded text-sm outline-none focus:ring-2 focus:ring-blue-500" value={selProduct} onChange={e => setSelProduct(e.target.value)}>
                <option value="">-- Chọn món --</option>
                {goodProducts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Số lượng</label>
              <input type="number" min="1" className="w-full border p-2 rounded text-sm outline-none focus:ring-2 focus:ring-blue-500" value={selQty} onChange={e => setSelQty(e.target.value)} placeholder="VD: 10" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Giá vốn / đơn vị</label>
              <input type="number" min="0" className="w-full border p-2 rounded text-sm outline-none focus:ring-2 focus:ring-blue-500" value={selCost} onChange={e => setSelCost(e.target.value)} placeholder="VD: 5000" />
            </div>
            <button type="button" onClick={addItemToReceipt} disabled={goodProducts.length === 0} className="bg-slate-700 disabled:bg-slate-300 text-white font-bold p-2 rounded hover:bg-slate-800 transition-colors text-sm flex items-center justify-center">
              <Plus className="w-4 h-4 mr-1" /> Thêm
            </button>
          </div>
          {goodProducts.length === 0 && <p className="text-xs text-red-500 mt-2">Vui lòng vào Menu thêm hàng hóa trước!</p>}
        </div>

        {/* Danh sách món trong phiếu đang tạo */}
        {receiptItems.length > 0 && (
          <div className="mb-4">
            <table className="w-full text-sm">
              <thead className="bg-slate-100 text-slate-600">
                <tr><th className="p-2 text-left">Món</th><th className="p-2 text-center">Số lượng</th><th className="p-2 text-right">Giá vốn/đvị</th><th className="p-2 text-right">Thành tiền</th><th className="p-2"></th></tr>
              </thead>
              <tbody>
                {receiptItems.map(item => (
                  <tr key={item.productId} className="border-b">
                    <td className="p-2 font-medium">{item.productName}</td>
                    <td className="p-2 text-center">{item.qty}</td>
                    <td className="p-2 text-right">{formatMoney(item.cost)}</td>
                    <td className="p-2 text-right font-semibold">{formatMoney(item.cost * item.qty)}</td>
                    <td className="p-2 text-center">
                      <button onClick={() => removeItemFromReceipt(item.productId)} className="p-1 bg-red-100 text-red-600 rounded hover:bg-red-200"><Trash2 className="w-3 h-3" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-blue-50 font-bold">
                  <td className="p-2" colSpan="3">Tổng giá vốn phiếu nhập</td>
                  <td className="p-2 text-right text-blue-700">{formatMoney(receiptItems.reduce((s, i) => s + i.cost * i.qty, 0))}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        <button onClick={saveReceipt} disabled={receiptItems.length === 0} className="bg-blue-600 disabled:bg-slate-300 text-white font-bold px-6 py-2.5 rounded-lg hover:bg-blue-700 transition-colors flex items-center">
          <Save className="w-4 h-4 mr-2" /> Lưu Phiếu Nhập Kho ({receiptItems.length} món)
        </button>
      </div>

      {/* === LỊCH SỬ PHIẾU NHẬP THEO NGÀY === */}
      <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
        <div className="p-4 border-b bg-slate-50 font-bold text-slate-800 flex items-center">
          <Receipt className="w-5 h-5 mr-2 text-slate-500" /> Lịch Sử Phiếu Nhập Kho
        </div>
        <div className="p-4">
          {sortedDates.length === 0 ? (
            <p className="text-center text-slate-400 py-6">Chưa có phiếu nhập nào</p>
          ) : (
            <div className="space-y-6">
              {sortedDates.map(date => (
                <div key={date}>
                  <div className="flex items-center gap-2 mb-3">
                    <Calendar className="w-4 h-4 text-blue-500" />
                    <span className="font-bold text-slate-700 text-sm">{formatDateVN(date)}</span>
                    <span className="text-xs text-slate-400">({groupedByDate[date].length} phiếu)</span>
                  </div>
                  <div className="space-y-3 pl-2 border-l-2 border-blue-100 ml-2">
                    {groupedByDate[date].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).map(receipt => (
                      <div key={receipt.id} className="bg-slate-50 rounded-lg p-4 border">
                        <div className="flex justify-between items-start mb-3">
                          <div>
                            <div className="font-bold text-slate-800 flex items-center gap-2">
                              <span className="text-sm">{receipt.id}</span>
                              {receipt.time && <span className="text-xs text-slate-500 bg-white px-2 py-0.5 rounded border"><Clock className="w-3 h-3 inline mr-1" />{receipt.time}</span>}
                            </div>
                            {receipt.note && <p className="text-xs text-amber-600 mt-1 italic">Ghi chú: {receipt.note}</p>}
                          </div>
                          <div className="flex gap-2">
                            <button onClick={() => startEditReceipt(receipt)} className="px-2 py-1 bg-blue-100 text-blue-600 rounded text-xs font-medium hover:bg-blue-200 flex items-center">
                              <Edit className="w-3 h-3 mr-1" /> Sửa
                            </button>
                            <button onClick={() => deleteReceipt(receipt)} className="px-2 py-1 bg-red-100 text-red-600 rounded text-xs font-medium hover:bg-red-200 flex items-center">
                              <Trash2 className="w-3 h-3 mr-1" /> Xóa
                            </button>
                          </div>
                        </div>
                        <table className="w-full text-xs">
                          <thead><tr className="text-slate-500 border-b"><th className="pb-1 text-left">Món</th><th className="pb-1 text-center">Số lượng</th><th className="pb-1 text-right">Giá vốn</th><th className="pb-1 text-right">Thành tiền</th></tr></thead>
                          <tbody>
                            {receipt.items.map((item, idx) => (
                              <tr key={idx} className="border-b border-dashed border-slate-200">
                                <td className="py-1 font-medium">{item.productName || item.productId}</td>
                                <td className="py-1 text-center">{item.qty}</td>
                                <td className="py-1 text-right">{formatMoney(item.cost)}</td>
                                <td className="py-1 text-right font-semibold">{formatMoney(item.cost * item.qty)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="font-bold text-blue-700">
                              <td className="pt-1" colSpan="3">Tổng</td>
                              <td className="pt-1 text-right">{formatMoney(receipt.items.reduce((s, i) => s + i.cost * i.qty, 0))}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* === BẢNG TỒN KHO === */}
      <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
        <div className="p-4 border-b bg-slate-50 font-bold text-slate-800 flex items-center justify-between">
          <span>Tồn Kho Hiện Tại</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-slate-100 text-slate-600">
              <tr>
                <th className="p-3">Sản phẩm</th>
                <th className="p-3">Tồn kho</th>
                <th className="p-3">Tổng Nhập</th>
                <th className="p-3">Giá vốn BQ</th>
                <th className="p-3">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(inventory).filter(p => !p.isService).map(p => (
                <tr key={p.id} className="border-b hover:bg-slate-50">
                  <td className="p-3 font-medium">{p.name}</td>
                  <td className="p-3">
                    <span className={`px-2 py-1 rounded text-xs font-bold border ${p.stockQty > 0 ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                      {p.stockQty}
                    </span>
                  </td>
                  <td className="p-3 text-slate-600">{p.totalImportQty}</td>
                  <td className="p-3 text-blue-600 font-semibold">{p.totalImportQty > 0 ? formatMoney(Math.round(p.totalImportCost / p.totalImportQty)) : '—'}</td>
                  <td className="p-3">
                    {p.imported
                      ? <span className="text-emerald-600 font-medium text-xs flex items-center"><CheckCircle2 className="w-3 h-3 mr-1 text-emerald-500" />Đã kích hoạt</span>
                      : <span className="text-slate-400 font-medium text-xs">Chưa kích hoạt</span>}
                  </td>
                </tr>
              ))}
              {Object.values(inventory).filter(p => !p.isService).length === 0 && (
                <tr><td colSpan="5" className="p-6 text-center text-slate-500">Chưa có hàng hóa nào</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>



      {/* === MODAL SỬA PHIẾU === */}
      {editingReceipt && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b bg-blue-600 text-white flex justify-between items-center">
              <h3 className="font-bold text-lg">Sửa phiếu nhập: {editingReceipt.id}</h3>
              <button onClick={() => setEditingReceipt(null)} className="hover:bg-blue-700 p-1 rounded"><X className="w-6 h-6" /></button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Ngày/Giờ/Ghi chú */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Ngày nhập</label>
                  <input type="date" className="w-full border p-2 rounded text-sm" value={editDate} onChange={e => setEditDate(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Giờ nhập</label>
                  <input type="time" className="w-full border p-2 rounded text-sm" value={editTime} onChange={e => setEditTime(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Ghi chú</label>
                  <input type="text" className="w-full border p-2 rounded text-sm" value={editNote} onChange={e => setEditNote(e.target.value)} />
                </div>
              </div>

              {/* Danh sách món hiện tại */}
              <div>
                <h4 className="font-bold text-sm text-slate-700 mb-2">Danh sách món trong phiếu</h4>
                <table className="w-full text-sm">
                  <thead className="bg-slate-100 text-slate-600"><tr><th className="p-2 text-left">Món</th><th className="p-2 text-center w-24">Số lượng</th><th className="p-2 text-center w-32">Giá vốn/đvị</th><th className="p-2 text-right">Thành tiền</th><th className="p-2 w-10"></th></tr></thead>
                  <tbody>
                    {editItems.map(item => (
                      <tr key={item.productId} className="border-b">
                        <td className="p-2 font-medium">{item.productName}</td>
                        <td className="p-2"><input type="number" min="1" className="w-full border p-1 rounded text-center text-sm" value={item.qty} onChange={e => updateEditItemField(item.productId, 'qty', e.target.value)} /></td>
                        <td className="p-2"><input type="number" min="0" className="w-full border p-1 rounded text-center text-sm" value={item.cost} onChange={e => updateEditItemField(item.productId, 'cost', e.target.value)} /></td>
                        <td className="p-2 text-right font-semibold">{formatMoney(item.cost * item.qty)}</td>
                        <td className="p-2"><button onClick={() => removeEditItem(item.productId)} className="p-1 bg-red-100 text-red-600 rounded hover:bg-red-200"><Trash2 className="w-3 h-3" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-blue-50 font-bold">
                      <td className="p-2" colSpan="3">Tổng</td>
                      <td className="p-2 text-right text-blue-700">{formatMoney(editItems.reduce((s, i) => s + i.cost * i.qty, 0))}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Thêm món mới vào phiếu */}
              <div className="bg-slate-50 p-3 rounded-lg border border-dashed">
                <h4 className="text-xs font-bold text-slate-600 mb-2">Thêm món mới</h4>
                <div className="grid grid-cols-4 gap-2 items-end">
                  <select className="border p-1.5 rounded text-sm" value={editSelProduct} onChange={e => setEditSelProduct(e.target.value)}>
                    <option value="">-- Chọn --</option>
                    {goodProducts.filter(p => !editItems.some(i => i.productId === p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <input type="number" min="1" placeholder="SL" className="border p-1.5 rounded text-sm" value={editSelQty} onChange={e => setEditSelQty(e.target.value)} />
                  <input type="number" min="0" placeholder="Giá vốn" className="border p-1.5 rounded text-sm" value={editSelCost} onChange={e => setEditSelCost(e.target.value)} />
                  <button onClick={addEditItem} className="bg-slate-700 text-white p-1.5 rounded text-sm font-bold hover:bg-slate-800"><Plus className="w-4 h-4 mx-auto" /></button>
                </div>
              </div>
            </div>

            <div className="p-4 border-t bg-slate-50 flex gap-3 justify-end">
              <button onClick={() => setEditingReceipt(null)} className="px-4 py-2 bg-slate-200 text-slate-700 rounded-lg font-medium hover:bg-slate-300">Hủy</button>
              <button onClick={saveEditReceipt} className="px-6 py-2 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700">Lưu Thay Đổi</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
// --- DASHBOARD SCREEN ---
const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white/95 backdrop-blur-sm p-3 border border-slate-100 rounded-xl shadow-xl">
        <p className="font-bold text-slate-800 mb-2 border-b pb-1">{label}</p>
        {payload.map((entry, index) => (
          <p key={index} style={{ color: entry.color || entry.fill }} className="text-sm font-semibold flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color || entry.fill }}></span>
            {entry.name}: {new Intl.NumberFormat('vi-VN').format(entry.value)} đ
          </p>
        ))}
      </div>
    );
  }
  return null;
};

function DashboardScreen({ orders, inventory, currentUser }) {
  const [filterDate, setFilterDate] = useState(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const [viewingShift, setViewingShift] = useState(null);
  const [recharts, setRecharts] = useState(null);

  useEffect(() => {
    // Load recharts cho cả admin - cashier chỉ xem bảng ca trực không cần chart
    if (currentUser === 'admin') {
      import('recharts').then(mod => {
        setRecharts(mod);
      }).catch(err => {
        console.error('Không thể tải recharts:', err);
      });
    }
  }, [currentUser]);

  const {
    BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
    ResponsiveContainer, PieChart, Pie, Cell
  } = recharts || {};


  const formatFullDateVN = (dateStr) => {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dateStr;
  };

  const shiftReports = useMemo(() => {
    let dates = [];
    const validOrders = orders.filter(o => o.status !== 'deleted');
    if (filterDate) {
      dates = [filterDate];
    } else {
      const uniqueDates = Array.from(new Set(validOrders.map(o => o.date))).filter(Boolean);
      dates = uniqueDates.sort((a, b) => b.localeCompare(a));
    }

    const reports = [];

    dates.forEach(date => {
      const dateOrders = validOrders.filter(o => o.date === date);
      let shiftsForDate = [];
      if (filterDate) {
        const standard = ["Ca 1 (08:00 - 09:10)", "Ca 2 (09:10 - 13:00)", "Ca 3 (13:00 - 14:50)", "Ca 4 (14:50 - 17:30)"];
        const occurring = Array.from(new Set(dateOrders.map(o => o.shift))).filter(s => s && !standard.includes(s));
        shiftsForDate = [...standard, ...occurring];
      } else {
        shiftsForDate = Array.from(new Set(dateOrders.map(o => o.shift))).filter(Boolean);
        const standardOrder = {
          "Ca 1 (08:00 - 09:10)": 1,
          "Ca 2 (09:10 - 13:00)": 2,
          "Ca 3 (13:00 - 14:50)": 3,
          "Ca 4 (14:50 - 17:30)": 4
        };
        shiftsForDate.sort((a, b) => {
          const orderA = standardOrder[a] || 99;
          const orderB = standardOrder[b] || 99;
          return orderA - orderB;
        });
      }

      shiftsForDate.forEach(shiftName => {
        const shiftOrders = dateOrders.filter(o => o.shift === shiftName);
        const cash = shiftOrders.filter(o => o.method === 'cash').reduce((sum, o) => sum + o.total, 0);
        const transfer = shiftOrders.filter(o => o.method === 'transfer').reduce((sum, o) => sum + o.total, 0);
        const total = cash + transfer;
        const count = shiftOrders.length;

        if (count > 0 || filterDate) {
          reports.push({
            date,
            shift: shiftName,
            cash,
            transfer,
            total,
            count
          });
        }
      });
    });

    return reports;
  }, [orders, filterDate]);

  const renderShiftModal = () => {
    if (!viewingShift) return null;
    return (
      <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
        <div className="bg-white rounded-2xl w-full max-w-2xl flex flex-col max-h-[85vh] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
          {/* Header */}
          <div className="p-4 border-b bg-slate-50 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-lg text-slate-800 flex items-center gap-2">
                <Receipt className="w-5 h-5 text-blue-600" />
                <span>Chi tiết ca trực</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {viewingShift.shift} — Ngày {formatFullDateVN(viewingShift.date)}
              </p>
            </div>
            <button
              onClick={() => setViewingShift(null)}
              className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-1.5 rounded-full transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          {/* Shift Summary KPI */}
          <div className="grid grid-cols-3 gap-2 p-4 bg-slate-50/50 border-b border-slate-100 text-sm">
            <div className="bg-white p-3 rounded-xl border text-center shadow-xs">
              <span className="block text-xs text-slate-500 font-medium">Số đơn hàng</span>
              <span className="block text-lg font-bold text-blue-600 mt-0.5">{viewingShift.orders.length}</span>
            </div>
            <div className="bg-white p-3 rounded-xl border text-center shadow-xs">
              <span className="block text-xs text-slate-500 font-medium">Tiền mặt</span>
              <span className="block text-lg font-bold text-emerald-600 mt-0.5">
                {formatMoney(viewingShift.orders.filter(o => o.method === 'cash').reduce((sum, o) => sum + o.total, 0))}
              </span>
            </div>
            <div className="bg-white p-3 rounded-xl border text-center shadow-xs">
              <span className="block text-xs text-slate-500 font-medium">Chuyển khoản</span>
              <span className="block text-lg font-bold text-indigo-600 mt-0.5">
                {formatMoney(viewingShift.orders.filter(o => o.method === 'transfer').reduce((sum, o) => sum + o.total, 0))}
              </span>
            </div>
          </div>

          {/* Orders List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {viewingShift.orders.map((order, idx) => (
              <div key={order.id || idx} className="bg-slate-50/50 rounded-xl border border-slate-100 p-4 hover:border-slate-200 transition-colors">
                {/* Order header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-dashed border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-700">
                      {order.dailyOrderNumber ? (order.dailyOrderNumber.toString().toLowerCase().startsWith('đơn') ? order.dailyOrderNumber : `Đơn ${order.dailyOrderNumber.toString().padStart(3, '0')}`) : 'Đơn hàng'}
                    </span>
                    <span className="text-xs text-slate-400 font-mono">
                      ({order.id ? order.id.slice(-6).toUpperCase() : ''})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <div className="flex items-center gap-1 text-slate-500 font-medium">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{order.time}</span>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full font-bold uppercase tracking-wider text-[10px] ${order.method === 'cash' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-indigo-50 text-indigo-700 border border-indigo-100'}`}>
                      {order.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}
                    </span>
                  </div>
                </div>

                {/* Items list */}
                <div className="py-2.5 space-y-1.5 text-sm">
                  {order.items.map((item, itemIdx) => (
                    <div key={itemIdx} className="flex justify-between items-center text-slate-600">
                      <div className="flex items-center gap-2">
                        <span className="bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-xs font-bold font-mono">
                          x{item.qty}
                        </span>
                        <span>{item.name}</span>
                      </div>
                      <span className="font-medium text-slate-700">{formatMoney(item.price * item.qty)}</span>
                    </div>
                  ))}
                </div>

                {/* Note & total */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 mt-1">
                  {order.note ? (
                    <div className="text-xs text-slate-500 italic bg-amber-50 text-amber-800 px-2 py-1 rounded border border-amber-100 max-w-sm truncate">
                      Ghi chú: {order.note}
                    </div>
                  ) : (
                    <div />
                  )}
                  <div className="flex items-baseline justify-end gap-2 text-right">
                    <span className="text-xs text-slate-500 font-medium">Tổng tiền:</span>
                    <span className="font-bold text-slate-800 text-base">{formatMoney(order.total)}</span>
                  </div>
                </div>
              </div>
            ))}

            {viewingShift.orders.length === 0 && (
              <div className="text-center text-slate-400 py-8 font-medium">
                Không có đơn hàng nào trong ca trực này
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="p-4 border-t bg-slate-50 flex justify-end">
            <button
              onClick={() => setViewingShift(null)}
              className="px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors shadow-sm text-sm"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderShiftRevenueTable = () => {
    return (
      <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
        <div className="p-4 border-b bg-slate-50 font-bold text-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-blue-600" />
            <span>Doanh thu chi tiết theo Ca trực</span>
          </div>
          <span className="text-xs text-slate-500 bg-blue-50 text-blue-700 px-2.5 py-1 rounded-full font-semibold">
            Đơn vị: VNĐ
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-slate-100 text-slate-600">
              <tr>
                <th className="p-4 font-semibold">Ngày</th>
                <th className="p-4 font-semibold">Ca trực</th>
                <th className="p-4 font-semibold text-center">Số đơn</th>
                <th className="p-4 font-semibold text-right">Tiền mặt</th>
                <th className="p-4 font-semibold text-right">Chuyển khoản</th>
                <th className="p-4 font-semibold text-right">Tổng doanh thu</th>
                <th className="p-4 font-semibold text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shiftReports.map((row, idx) => (
                <tr key={`${row.date}-${row.shift}-${idx}`} className="hover:bg-slate-50 transition-colors">
                  <td className="p-4 font-medium text-slate-600">{formatFullDateVN(row.date)}</td>
                  <td className="p-4 font-semibold text-slate-800">{row.shift}</td>
                  <td className="p-4 text-center">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${row.count > 0 ? 'bg-blue-50 text-blue-700 border border-blue-100' : 'bg-slate-100 text-slate-400'}`}>
                      {row.count} đơn
                    </span>
                  </td>
                  <td className="p-4 text-right font-medium text-emerald-600">{formatMoney(row.cash)}</td>
                  <td className="p-4 text-right font-medium text-indigo-600">{formatMoney(row.transfer)}</td>
                  <td className="p-4 text-right font-bold text-blue-600">{formatMoney(row.total)}</td>
                  <td className="p-4 text-center">
                    {row.count > 0 ? (
                      <button
                        onClick={() => {
                          const shiftOrders = orders.filter(o => o.status !== 'deleted' && o.date === row.date && o.shift === row.shift);
                          setViewingShift({ date: row.date, shift: row.shift, orders: shiftOrders });
                        }}
                        className="px-3 py-1.5 bg-blue-50 text-blue-600 rounded-lg text-xs font-bold hover:bg-blue-100 transition-colors"
                      >
                        Xem chi tiết
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400 font-medium">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {shiftReports.length === 0 && (
                <tr>
                  <td colSpan="7" className="p-8 text-center text-slate-500 font-medium">
                    Không có dữ liệu ca trực nào trong thời gian này
                  </td>
                </tr>
              )}
            </tbody>
            {shiftReports.length > 0 && (
              <tfoot className="bg-slate-50 font-bold border-t-2 border-slate-200">
                <tr>
                  <td colSpan="2" className="p-4 text-slate-800 text-base">Tổng cộng</td>
                  <td className="p-4 text-center text-slate-800">
                    {shiftReports.reduce((sum, r) => sum + r.count, 0)} đơn
                  </td>
                  <td className="p-4 text-right text-emerald-700">
                    {formatMoney(shiftReports.reduce((sum, r) => sum + r.cash, 0))}
                  </td>
                  <td className="p-4 text-right text-indigo-700">
                    {formatMoney(shiftReports.reduce((sum, r) => sum + r.transfer, 0))}
                  </td>
                  <td className="p-4 text-right text-blue-700 text-base">
                    {formatMoney(shiftReports.reduce((sum, r) => sum + r.total, 0))}
                  </td>
                  <td className="p-4"></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    );
  };

  if (currentUser === 'cashier') {
    return (
      <div className="space-y-6 pb-20">
        <div className="flex justify-between items-center bg-white p-4 rounded-xl shadow-sm border">
          <div>
            <h2 className="text-xl font-bold text-slate-800">Thống kê doanh thu theo ca trực</h2>
            <p className="text-xs text-slate-400 mt-0.5">Chỉ hiển thị đơn hàng của ngày đang chọn</p>
          </div>
          <div className="flex items-center gap-2 border p-1 rounded-lg bg-slate-50">
            <Calendar className="w-4 h-4 text-slate-500 ml-2" />
            <input
              type="date"
              value={filterDate}
              onChange={e => setFilterDate(e.target.value)}
              className="p-1 rounded outline-none text-sm bg-transparent"
            />
          </div>
        </div>

        {renderShiftRevenueTable()}
        {renderShiftModal()}
      </div>
    );
  }

  const activeOrders = orders.filter(o => o.status !== 'deleted' && (!filterDate || o.date === filterDate));

  const totalRevenue = activeOrders.reduce((sum, o) => sum + o.total, 0);
  const cashRevenue = activeOrders.filter(o => o.method === 'cash').reduce((sum, o) => sum + o.total, 0);
  const transferRevenue = activeOrders.filter(o => o.method === 'transfer').reduce((sum, o) => sum + o.total, 0);
  const totalInBox = FLOAT_MONEY + cashRevenue;

  let totalCostOfGoodsSold = 0;
  activeOrders.forEach(o => {
    o.items.forEach(item => {
      const invData = inventory[item.id];
      if (invData && invData.totalImportQty > 0) {
        const avgCost = invData.totalImportCost / invData.totalImportQty;
        totalCostOfGoodsSold += (avgCost * item.qty);
      }
    });
  });

  const profit = totalRevenue - totalCostOfGoodsSold;
  const margin = totalRevenue > 0 ? (profit / totalRevenue) * 100 : 0;

  // Biểu đồ Data Analytics
  const validOrders = orders.filter(o => o.status !== 'deleted');

  // Chart 1: Doanh thu theo ca (trung bình)
  const shiftGroups = {};
  validOrders.forEach(o => {
    if (!shiftGroups[o.shift]) shiftGroups[o.shift] = { total: 0 };
    shiftGroups[o.shift].total += o.total;
  });
  const uniqueDays = new Set(validOrders.map(o => o.date)).size || 1;
  const revenueByShiftData = Object.keys(shiftGroups).map(shift => ({
    name: shift.split(' (')[0],
    'Doanh thu TB': Math.round(shiftGroups[shift].total / uniqueDays)
  })).sort((a, b) => b['Doanh thu TB'] - a['Doanh thu TB']);

  // Helper
  const getOrderProfit = (order) => {
    let cost = 0;
    order.items.forEach(item => {
      const invData = inventory[item.id];
      if (invData && invData.totalImportQty > 0) cost += (invData.totalImportCost / invData.totalImportQty) * item.qty;
    });
    return order.total - cost;
  };

  // Chart 2: Ngày
  const dateGroups = {};
  validOrders.forEach(o => {
    if (!dateGroups[o.date]) dateGroups[o.date] = { revenue: 0, profit: 0 };
    dateGroups[o.date].revenue += o.total;
    dateGroups[o.date].profit += getOrderProfit(o);
  });
  const formatDateVN = (dateStr) => {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
    return dateStr;
  };
  const revenueProfitByDateData = Object.keys(dateGroups).sort().map(d => ({
    name: formatDateVN(d),
    'Doanh thu': dateGroups[d].revenue,
    'Lợi nhuận': dateGroups[d].profit
  }));

  // Chart 3: Thứ trong tuần
  const dayNames = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  const dayGroups = {};
  validOrders.forEach(o => {
    const day = dayNames[new Date(o.date).getDay()];
    if (!dayGroups[day]) dayGroups[day] = { revenue: 0, profit: 0 };
    dayGroups[day].revenue += o.total;
    dayGroups[day].profit += getOrderProfit(o);
  });
  const sortedDays = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
  const revenueProfitByDayOfWeekData = sortedDays.map(day => ({
    name: day,
    'Doanh thu': dayGroups[day]?.revenue || 0,
    'Lợi nhuận': dayGroups[day]?.profit || 0
  })).filter(d => d['Doanh thu'] > 0);

  // Chart 4: Top Lợi nhuận sản phẩm
  const itemProfits = {};
  validOrders.forEach(o => {
    o.items.forEach(item => {
      const invData = inventory[item.id];
      let unitCost = 0;
      if (invData && invData.totalImportQty > 0) unitCost = invData.totalImportCost / invData.totalImportQty;
      if (!itemProfits[item.name]) itemProfits[item.name] = 0;
      itemProfits[item.name] += (item.price - unitCost) * item.qty;
    });
  });
  const topProfitItemsData = Object.keys(itemProfits)
    .map(name => ({ name, 'Lợi nhuận': itemProfits[name] }))
    .sort((a, b) => b['Lợi nhuận'] - a['Lợi nhuận']);

  // Chart 5: Tỷ trọng
  const methodGroups = { cash: 0, transfer: 0 };
  validOrders.forEach(o => methodGroups[o.method] += o.total);
  const paymentMethodData = [
    { name: 'Tiền mặt', value: methodGroups.cash },
    { name: 'Chuyển khoản', value: methodGroups.transfer }
  ].filter(d => d.value > 0);
  const PIE_COLORS = ['#10b981', '#6366f1'];

  return (
    <div className="space-y-6 pb-20">
      <div className="flex justify-between items-center bg-white p-4 rounded-xl shadow-sm border">
        <h2 className="text-xl font-bold text-slate-800">Báo cáo Tổng quan</h2>
        <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 font-normal">
          <div className="flex items-center gap-2 border p-1 rounded-lg bg-slate-50">
            <Calendar className="w-4 h-4 text-slate-500 ml-2" />
            <input
              type="date"
              value={filterDate}
              onChange={e => setFilterDate(e.target.value)}
              className="p-1 rounded outline-none text-sm bg-transparent"
            />
          </div>
          <button
            onClick={() => setFilterDate('')}
            className={`text-sm px-4 py-2 rounded-lg transition-colors shadow-sm ${filterDate === '' ? 'bg-blue-600 text-white font-bold' : 'bg-white border text-slate-700 hover:bg-slate-50'}`}
          >
            Tất cả
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard title="Tổng Doanh Thu" amount={formatMoney(totalRevenue)} color="blue" />
        <KPICard title="Lợi Nhuận" amount={formatMoney(profit)} subtext={`Biên LN: ${margin.toFixed(1)}%`} color="green" />
        <KPICard title="Tiền Mặt" amount={formatMoney(totalInBox)} subtext={`Gồm 300k Quỹ + ${formatMoney(cashRevenue)}`} color="emerald" />
        <KPICard title="Chuyển Khoản" amount={formatMoney(transferRevenue)} color="indigo" />
      </div>

      {renderShiftRevenueTable()}

      {/* RECHARTS UI */}
      {recharts ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-8">

        {/* Chart 1: Doanh thu trung bình ca */}
        <div className="bg-white p-5 rounded-xl shadow-sm border">
          <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-6 flex items-center"><BarChart3 className="w-4 h-4 mr-2" /> Doanh thu TB theo Ca</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenueByShiftData} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                <YAxis axisLine={false} tickLine={false} tickFormatter={(val) => `${val / 1000}k`} tick={{ fill: '#64748b', fontSize: 12 }} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="Doanh thu TB" fill="#3b82f6" radius={[6, 6, 0, 0]} maxBarSize={40} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 5: Pie Chart Tiền mặt vs CK */}
        <div className="bg-white p-5 rounded-xl shadow-sm border">
          <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-6 flex items-center"><Wallet className="w-4 h-4 mr-2" /> Tỷ trọng Thanh toán</h3>
          <div className="h-64 flex justify-center items-center">
            {paymentMethodData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={paymentMethodData} cx="50%" cy="50%" innerRadius={65} outerRadius={95} paddingAngle={5} dataKey="value" stroke="none">
                    {paymentMethodData.map((entry, index) => <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip content={<CustomTooltip />} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '12px' }} verticalAlign="bottom" />
                </PieChart>
              </ResponsiveContainer>
            ) : <span className="text-slate-400">Chưa có giao dịch</span>}
          </div>
        </div>

        {/* Chart 4: Lợi nhuận Sản phẩm */}
        <div className="bg-white p-5 rounded-xl shadow-sm border">
          <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-6 flex items-center"><Package className="w-4 h-4 mr-2" /> Top Lãi / Sản phẩm</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topProfitItemsData.slice(0, 5)} layout="vertical" margin={{ top: 0, right: 0, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                <XAxis type="number" axisLine={false} tickLine={false} tickFormatter={(val) => `${val / 1000}k`} tick={{ fill: '#64748b', fontSize: 12 }} />
                <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#475569', fontSize: 12, fontWeight: 600 }} width={80} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="Lợi nhuận" fill="#f59e0b" radius={[0, 6, 6, 0]} barSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Doanh thu/Lợi nhuận Ngày */}
        <div className="bg-white p-5 rounded-xl shadow-sm border lg:col-span-3">
          <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-6 flex items-center"><BarChart3 className="w-4 h-4 mr-2" /> Xu hướng Theo Ngày</h3>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={revenueProfitByDateData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                <YAxis axisLine={false} tickLine={false} tickFormatter={(val) => `${val / 1000}k`} tick={{ fill: '#64748b', fontSize: 12 }} />
                <Tooltip content={<CustomTooltip />} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '13px' }} />
                <Line type="monotone" name="Doanh thu" dataKey="Doanh thu" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} />
                <Line type="monotone" name="Lợi nhuận" dataKey="Lợi nhuận" stroke="#10b981" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 3: Theo Thứ */}
        <div className="bg-white p-5 rounded-xl shadow-sm border lg:col-span-3">
          <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-6 flex items-center"><Calendar className="w-4 h-4 mr-2" /> Thống kê Theo Thứ Trong Tuần</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenueProfitByDayOfWeekData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                <YAxis axisLine={false} tickLine={false} tickFormatter={(val) => `${val / 1000}k`} tick={{ fill: '#64748b', fontSize: 12 }} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: '#f8fafc' }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '13px' }} />
                <Bar name="Doanh thu" dataKey="Doanh thu" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={40} />
                <Bar name="Lợi nhuận" dataKey="Lợi nhuận" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={40} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        {/* Chart 6: Top sản phẩm bán chạy nhất (theo số lượng) */}
        <div className="bg-white p-5 rounded-xl shadow-sm border lg:col-span-3">
          <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-6 flex items-center"><ShoppingCart className="w-4 h-4 mr-2" /> Top Sản Phẩm Bán Chạy Nhất (Số lượng)</h3>
          <div className="h-80">
            {(() => {
              const itemQtys = {};
              validOrders.forEach(o => {
                o.items.forEach(item => {
                  if (!itemQtys[item.name]) itemQtys[item.name] = 0;
                  itemQtys[item.name] += item.qty;
                });
              });
              const topQtyData = Object.keys(itemQtys)
                .map(name => ({ name, 'Số lượng bán': itemQtys[name] }))
                .sort((a, b) => b['Số lượng bán'] - a['Số lượng bán']);
              if (topQtyData.length === 0) return <span className="text-slate-400 flex items-center justify-center h-full">Chưa có giao dịch</span>;
              return (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topQtyData} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                    <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#475569', fontSize: 11, fontWeight: 600 }} width={120} />
                    <Tooltip content={<CustomTooltip />} cursor={{ fill: '#f8fafc' }} />
                    <Bar dataKey="Số lượng bán" fill="#f97316" radius={[0, 6, 6, 0]} barSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              );
            })()}
          </div>
        </div>

        {/* Chart 7: Top sản phẩm doanh thu cao nhất */}
        <div className="bg-white p-5 rounded-xl shadow-sm border lg:col-span-3">
          <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-6 flex items-center"><Wallet className="w-4 h-4 mr-2" /> Top Sản Phẩm Doanh Thu Cao Nhất</h3>
          <div className="h-80">
            {(() => {
              const itemRevenues = {};
              validOrders.forEach(o => {
                o.items.forEach(item => {
                  if (!itemRevenues[item.name]) itemRevenues[item.name] = 0;
                  itemRevenues[item.name] += item.price * item.qty;
                });
              });
              const topRevenueData = Object.keys(itemRevenues)
                .map(name => ({ name, 'Doanh thu': itemRevenues[name] }))
                .sort((a, b) => b['Doanh thu'] - a['Doanh thu']);
              if (topRevenueData.length === 0) return <span className="text-slate-400 flex items-center justify-center h-full">Chưa có giao dịch</span>;
              return (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topRevenueData} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" axisLine={false} tickLine={false} tickFormatter={(val) => `${val / 1000}k`} tick={{ fill: '#64748b', fontSize: 12 }} />
                    <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#475569', fontSize: 11, fontWeight: 600 }} width={120} />
                    <Tooltip content={<CustomTooltip />} cursor={{ fill: '#f8fafc' }} />
                    <Bar dataKey="Doanh thu" fill="#3b82f6" radius={[0, 6, 6, 0]} barSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              );
            })()}
          </div>
        </div>
        </div>
      ) : (
        <div className="bg-white p-12 rounded-2xl shadow-sm border text-center text-slate-500 font-medium mt-8">
          <div className="w-8 h-8 border-4 border-slate-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-3"></div>
          Đang tải dữ liệu biểu đồ phân tích...
        </div>
      )}
      {renderShiftModal()}
    </div>
  )
}

function KPICard({ title, amount, subtext, color }) {
  const colors = {
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    green: 'bg-green-50 text-green-700 border-green-200',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200'
  };
  return (
    <div className={`p-5 rounded-xl border ${colors[color]} flex flex-col justify-center`}>
      <div className="text-sm font-semibold opacity-80 mb-1">{title}</div>
      <div className="text-2xl font-bold">{amount}</div>
      {subtext && <div className="text-xs mt-1 opacity-70 font-medium">{subtext}</div>}
    </div>
  );
}
