import 'dotenv/config';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getCountFromServer } from 'firebase/firestore';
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
  console.log("Auth success. Getting count...");
  const snap = await getCountFromServer(getCol('orders'));
  console.log("Count:", snap.data().count);
  process.exit(0);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
