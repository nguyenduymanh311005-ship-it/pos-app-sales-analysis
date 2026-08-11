import 'dotenv/config';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, query, where } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';
import fs from 'fs';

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
  await signInAnonymously(auth);
  const q = query(getCol('orders'), where('date', '==', '2026-07-01'));
  const snap = await getDocs(q);
  
  const orders = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  orders.sort((a, b) => b.timestamp - a.timestamp);
  
  let output = `Total orders found for 2026-07-01: ${orders.length}\n\n`;
  orders.forEach(o => {
    output += `- Order ID: ${o.id}, Time: ${o.time}, Total: ${o.total}, Status: ${o.status}\n`;
    o.items.forEach(item => {
      output += `  * ${item.qty}x ${item.name} (${item.price} VND) - Image size: ${item.image ? item.image.length : 0}\n`;
    });
  });
  
  fs.writeFileSync('C:\\Users\\DELL-587K9L3\\pos-app\\today_orders_debug.txt', output);
  console.log("File written successfully!");
  process.exit(0);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
