import 'dotenv/config';
const apiKey = process.env.VITE_FIREBASE_API_KEY;
const projectId = process.env.VITE_FIREBASE_PROJECT_ID;
const appId = process.env.VITE_FIREBASE_PROJECT_ID || 'gianhangkts';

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

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: val.toString() };
    return { doubleValue: val };
  }
  if (typeof val === 'boolean') return { booleanValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map(toFirestoreValue)
      }
    };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const key of Object.keys(val)) {
      fields[key] = toFirestoreValue(val[key]);
    }
    return {
      mapValue: {
        fields
      }
    };
  }
  return { nullValue: null };
}

async function fetchAll(collectionName, idToken) {
  let documents = [];
  let nextPageToken = null;
  let pageCount = 1;
  do {
    let url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/artifacts/${appId}/public/data/${collectionName}?pageSize=40`;
    if (nextPageToken) {
      url += `&pageToken=${nextPageToken}`;
    }
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${idToken}` }
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch ${collectionName}: ${await res.text()}`);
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

async function patchOrderItems(idToken, orderId, cleanedItems) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/artifacts/${appId}/public/data/orders/${orderId}?updateMask.fieldPaths=items`;
  const body = {
    fields: {
      items: toFirestoreValue(cleanedItems)
    }
  };
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${idToken}`
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    throw new Error(`Failed to patch order ${orderId}: ${await res.text()}`);
  }
  return res.json();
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
  const rawOrders = await fetchAll('orders', idToken);
  const orders = rawOrders.map(parseDocument);
  console.log(`   Successfully loaded ${orders.length} orders.\n`);

  console.log("🔄 Cleaning up base64 images from historical orders...");
  let totalCleaned = 0;
  let totalBytesSaved = 0;

  for (let i = 0; i < orders.length; i++) {
    const order = orders[i];
    if (i === 0) {
      console.log("DEBUG: First order parsed items:", JSON.stringify(order.items));
    }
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

        // Cập nhật qua REST PATCH
        await patchOrderItems(idToken, order.id, cleanedItems);
        console.log(`   [${totalCleaned}] Cleaned order ${order.id} (${(origSize/1024).toFixed(1)} KB -> ${(newSize/1024).toFixed(1)} KB, saved ${(saved/1024).toFixed(1)} KB)`);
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
