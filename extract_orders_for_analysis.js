import 'dotenv/config';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { writeFileSync } from 'fs';

const myFirebaseConfig = {
  apiKey: process.env.VITE_FIREBASE_API_KEY,
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.VITE_FIREBASE_APP_ID
};

const app = initializeApp(myFirebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const getCol = (name) => collection(db, 'artifacts', 'gianhangkts', 'public', 'data', name);

async function run() {
  console.log("🔐 Authenticating...");
  await signInAnonymously(auth);
  console.log("✅ Auth success!");

  console.log("📦 Fetching all orders...");
  const ordersSnap = await getDocs(getCol('orders'));
  const orders = ordersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  console.log(`✅ Found ${orders.length} orders`);

  console.log("🍽️ Fetching products...");
  const productsSnap = await getDocs(getCol('products'));
  const products = productsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  console.log(`✅ Found ${products.length} products`);

  // Filter out deleted orders
  const validOrders = orders.filter(o => o.status !== 'deleted');
  console.log(`📊 Valid orders (non-deleted): ${validOrders.length}`);

  // Save raw data for analysis
  const exportData = {
    extractedAt: new Date().toISOString(),
    summary: {
      totalOrders: orders.length,
      validOrders: validOrders.length,
      totalProducts: products.length,
    },
    orders: validOrders.map(o => ({
      id: o.id,
      date: o.date,
      time: o.time,
      shift: o.shift,
      total: o.total,
      method: o.method,
      timestamp: o.timestamp,
      items: (o.items || []).map(item => ({
        id: item.id,
        name: item.name,
        price: item.price,
        qty: item.qty,
        isService: item.isService || false
      }))
    })),
    products: products.map(p => ({
      id: p.id,
      name: p.name,
      price: p.price,
      isService: p.isService || false,
      isActive: p.isActive !== false
    }))
  };

  writeFileSync('orders_export.json', JSON.stringify(exportData, null, 2), 'utf-8');
  console.log("💾 Data saved to orders_export.json");
  console.log("\n📈 Quick Summary:");
  console.log(`   - Total valid orders: ${validOrders.length}`);

  // Date range
  const dates = validOrders.map(o => o.date).filter(Boolean).sort();
  if (dates.length > 0) {
    console.log(`   - Date range: ${dates[0]} to ${dates[dates.length - 1]}`);
  }

  // Total revenue
  const totalRevenue = validOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  console.log(`   - Total revenue: ${totalRevenue.toLocaleString('vi-VN')} VND`);

  process.exit(0);
}

run().catch(err => {
  console.error("❌ Error:", err);
  process.exit(1);
});
