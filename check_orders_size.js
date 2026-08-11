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

const appId = 'gianhangkts';
const getCol = (name) => collection(db, 'artifacts', appId, 'public', 'data', name);

async function run() {
  await signInAnonymously(auth);
  console.log("Auth success. Fetching 1 order...");
  const q = query(getCol('orders'), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) {
    console.log("No orders found");
  } else {
    const doc = snap.docs[0];
    const data = doc.data();
    const jsonStr = JSON.stringify(data);
    console.log("Order ID:", doc.id);
    console.log("Total length of document JSON:", jsonStr.length, "bytes");
    data.items.forEach((item, idx) => {
      console.log(`Item ${idx}: ${item.name}, has image: ${!!item.image}`);
      if (item.image) {
        console.log(`  image length: ${item.image.length} chars`);
      }
    });
  }
  process.exit(0);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
