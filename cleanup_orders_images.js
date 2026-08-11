import 'dotenv/config';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, doc, setDoc } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';

const apiKey = process.env.VITE_FIREBASE_API_KEY;
const projectId = process.env.VITE_FIREBASE_PROJECT_ID;
const appId = process.env.VITE_FIREBASE_PROJECT_ID || 'gianhangkts';

const myFirebaseConfig = {
  apiKey,
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId,
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.VITE_FIREBASE_APP_ID
};

const app = initializeApp(myFirebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const getCol = (name) => collection(db, 'artifacts', appId, 'public', 'data', name);

function parseValue(val) {
  if (!val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return parseFloat(val.doubleValue);
  if ('booleanValue' in val) return val.booleanValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(parseValue);
  }
  if ('mapValue' in val) {
    const obj = {};
    const fields = val.mapValue.fields || {};
    for (const key of Object.keys(fields)) {
      obj[key] = parseValue(fields[key]);
    }
    return obj;
  }
  return null;
}

function parseDocument(doc) {
  const nameParts = doc.name.split('/');
  const id = nameParts[nameParts.length - 1];
  const fields = doc.fields || {};
  const data = { id };
  for (const key of Object.keys(fields)) {
    data[key] = parseValue(fields[key]);
  }
  return data;
}

async function fetchAllOrders(idToken) {
  let documents = [];
  let nextPageToken = null;
  let pageCount = 1;
  do {
    let url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/artifacts/${appId}/public/data/orders?pageSize=40`;
    if (nextPageToken) {
      url += `&pageToken=${nextPageToken}`;
    }
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${idToken}` }
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch orders: ${await res.text()}`);
    }
    const data = await res.json();
    if (data.documents) {
      documents = documents.concat(data.documents);
      console.log(`   Fetch Page ${pageCount}: Loaded ${data.documents.length} raw orders. Total: ${documents.length}`);
    }
    nextPageToken = data.nextPageToken;
    pageCount++;
  } while (nextPageToken);
  return documents;
}

async function run() {
  console.log("🔐 Authenticating anonymously via REST...");
  const authUrl = `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`;
  const authRes = await fetch(authUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true })
  });
  
  if (!authRes.ok) {
    throw new Error(`Auth failed: ${await authRes.text()}`);
  }
  
  const authData = await authRes.json();
  const idToken = authData.idToken;
  console.log("✅ Authenticated! ID Token obtained.\n");

  console.log("📥 Fetching all orders via REST API...");
  const rawOrders = await fetchAllOrders(idToken);
  const orders = rawOrders.map(parseDocument);
  console.log(`   Successfully loaded ${orders.length} orders.\n`);

  console.log("🔄 Cleaning up base64 images from historical orders...");
  let totalCleaned = 0;
  let totalBytesSaved = 0;

  for (let i = 0; i < orders.length; i++) {
    const order = orders[i];
    let needsUpdate = false;
    const origSize = JSON.stringify(order).length;

    if (order.items && Array.isArray(order.items)) {
      const cleanedItems = order.items.map(item => {
        if (item.image) {
          needsUpdate = true;
          const { image, ...rest } = item;
          return rest;
        }
        return item;
      });

      if (needsUpdate) {
        const cleanedOrder = { ...order, items: cleanedItems };
        const newSize = JSON.stringify(cleanedOrder).length;
        const saved = origSize - newSize;
        totalBytesSaved += saved;
        totalCleaned++;

        // Cập nhật lên Firestore bằng SDK (chỉ setDoc phần items)
        await setDoc(doc(getCol('orders'), order.id), { items: cleanedItems }, { merge: true });
        console.log(`   [${totalCleaned}/${orders.length}] Cleaned order ${order.id} (Saved ${(saved/1024).toFixed(1)} KB)`);
      }
    }
  }

  console.log(`\n🎉 Cleanup complete!`);
  console.log(`Total orders processed: ${orders.length}`);
  console.log(`Total orders cleaned: ${totalCleaned}`);
  console.log(`Total storage space saved: ${(totalBytesSaved / (1024 * 1024)).toFixed(2)} MB`);
  process.exit(0);
}

run().catch(err => {
  console.error("❌ Cleanup failed:", err);
  process.exit(1);
});
