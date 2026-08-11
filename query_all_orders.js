import 'dotenv/config';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, limit, query } from 'firebase/firestore';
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

const getCol = (name) => collection(db, 'artifacts', 'gianhangkts', 'public', 'data', name);

async function run() {
  console.log("Authenticating anonymously...");
  await signInAnonymously(auth);
  console.log("Auth success! Querying last 20 orders...");
  
  const q = query(getCol('orders'), limit(20));
  const snap = await getDocs(q);
  console.log(`Found ${snap.docs.length} orders:`);
  
  const orders = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  orders.sort((a, b) => b.timestamp - a.timestamp);
  
  orders.forEach(o => {
    console.log(`- Order ID: ${o.id}, Date: ${o.date}, Time: ${o.time}, Total: ${o.total}, Status: ${o.status}`);
    o.items.forEach(item => {
      console.log(`  * ${item.qty}x ${item.name} (${item.price} VND)`);
    });
  });
  
  process.exit(0);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
