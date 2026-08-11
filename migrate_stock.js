import 'dotenv/config';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, setDoc } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';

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

const appId = 'gianhangkts';
const getCol = (name) => collection(db, 'artifacts', appId, 'public', 'data', name);

async function migrate() {
  console.log("🔐 Authenticating...");
  await signInAnonymously(auth);
  console.log("✅ Auth success!\n");

  console.log("📦 Loading products...");
  const productsSnap = await getDocs(getCol('products'));
  const products = productsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`   Found ${products.length} products`);

  console.log("📥 Loading imports...");
  const importsSnap = await getDocs(getCol('imports'));
  const imports = importsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`   Found ${imports.length} import records`);

  console.log("🧾 Loading orders...");
  const ordersSnap = await getDocs(getCol('orders'));
  const orders = ordersSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`   Found ${orders.length} orders\n`);

  // Tính toán tồn kho theo logic cũ
  const calc = {};
  products.forEach(p => {
    if (!p.isService) {
      calc[p.id] = { name: p.name, stockQty: 0, totalImportQty: 0, totalImportCost: 0 };
    }
  });

  imports.forEach(imp => {
    if (imp.items && Array.isArray(imp.items)) {
      imp.items.forEach(item => {
        if (calc[item.productId]) {
          calc[item.productId].stockQty += item.qty;
          calc[item.productId].totalImportQty += item.qty;
          calc[item.productId].totalImportCost += (item.cost * item.qty);
        }
      });
    } else if (imp.productId && calc[imp.productId]) {
      calc[imp.productId].stockQty += imp.qty;
      calc[imp.productId].totalImportQty += imp.qty;
      calc[imp.productId].totalImportCost += (imp.cost * imp.qty);
    }
  });

  orders.filter(o => o.status !== 'deleted').forEach(ord => {
    ord.items.forEach(item => {
      if (calc[item.id]) {
        calc[item.id].stockQty -= item.qty;
      }
    });
  });

  // Ghi giá trị lên từng product document
  console.log("🔄 Migrating stock data to product documents...\n");

  let updateCount = 0;
  for (const pid of Object.keys(calc)) {
    const data = calc[pid];
    console.log(`  📝 ${data.name}: stockQty=${data.stockQty}, totalImportQty=${data.totalImportQty}, totalImportCost=${data.totalImportCost}`);

    await setDoc(doc(getCol('products'), pid), {
      stockQty: data.stockQty,
      totalImportQty: data.totalImportQty,
      totalImportCost: data.totalImportCost
    }, { merge: true });

    updateCount++;
  }

  console.log(`\n✅ Migration complete! Updated ${updateCount} product documents.`);
  process.exit(0);
}

migrate().catch(err => {
  console.error("❌ Migration failed:", err);
  process.exit(1);
});
