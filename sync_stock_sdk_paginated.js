import 'dotenv/config';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, setDoc, query, limit, startAfter, orderBy } from 'firebase/firestore';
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

async function run() {
  console.log("🔐 Authenticating...");
  await signInAnonymously(auth);
  console.log("✅ Authenticated!\n");

  console.log("📦 Loading products...");
  const productsSnap = await getDocs(getCol('products'));
  const products = productsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`   Found ${products.length} products`);

  console.log("📥 Loading imports...");
  const importsSnap = await getDocs(getCol('imports'));
  const imports = importsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`   Found ${imports.length} imports`);

  console.log("🧾 Loading orders paginated...");
  let orders = [];
  let lastDoc = null;
  let hasMore = true;
  let page = 1;

  while (hasMore) {
    let q;
    if (lastDoc) {
      q = query(getCol('orders'), orderBy('timestamp'), startAfter(lastDoc), limit(100));
    } else {
      q = query(getCol('orders'), orderBy('timestamp'), limit(100));
    }

    const snap = await getDocs(q);
    if (snap.empty) {
      hasMore = false;
    } else {
      snap.docs.forEach(d => orders.push({ id: d.id, ...d.data() }));
      lastDoc = snap.docs[snap.docs.length - 1];
      console.log(`   Page ${page}: Loaded ${snap.docs.length} orders. Total: ${orders.length}`);
      page++;
      if (snap.docs.length < 100) {
        hasMore = false;
      }
    }
  }

  // Khởi tạo tính toán
  const calc = {};
  products.forEach(p => {
    calc[p.id] = {
      name: p.name,
      stockQty: 0,
      totalImportQty: 0,
      totalImportCost: 0,
      imported: false
    };
  });

  // Tính từ nhập kho
  imports.forEach(imp => {
    if (imp.items && Array.isArray(imp.items)) {
      imp.items.forEach(item => {
        if (calc[item.productId]) {
          calc[item.productId].stockQty += item.qty;
          calc[item.productId].totalImportQty += item.qty;
          calc[item.productId].totalImportCost += (item.cost * item.qty);
          calc[item.productId].imported = true;
        }
      });
    } else if (imp.productId && calc[imp.productId]) {
      calc[imp.productId].stockQty += imp.qty;
      calc[imp.productId].totalImportQty += imp.qty;
      calc[imp.productId].totalImportCost += (imp.cost * imp.qty);
      calc[imp.productId].imported = true;
    }
  });

  // Tính từ đơn hàng
  orders.filter(o => o.status !== 'deleted').forEach(ord => {
    if (ord.items && Array.isArray(ord.items)) {
      ord.items.forEach(item => {
        if (calc[item.id]) {
          calc[item.id].stockQty -= item.qty;
        }
      });
    }
  });

  console.log("\n🔄 Updating product documents on Firestore...");
  let updateCount = 0;
  for (const pid of Object.keys(calc)) {
    const data = calc[pid];
    console.log(`  📝 ${data.name}: stockQty=${data.stockQty}, totalImportQty=${data.totalImportQty}, totalImportCost=${data.totalImportCost}, imported=${data.imported}`);
    await setDoc(doc(getCol('products'), pid), {
      stockQty: data.stockQty,
      totalImportQty: data.totalImportQty,
      totalImportCost: data.totalImportCost,
      imported: data.imported
    }, { merge: true });
    updateCount++;
  }

  console.log(`\n✅ Done! Updated ${updateCount} products.`);
  process.exit(0);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
