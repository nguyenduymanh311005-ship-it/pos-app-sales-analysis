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

async function fetchAll(collectionName, idToken) {
  let documents = [];
  let nextPageToken = null;
  do {
    let url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/artifacts/${appId}/public/data/${collectionName}?pageSize=1000`;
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
    }
    nextPageToken = data.nextPageToken;
  } while (nextPageToken);
  return documents;
}

async function patchProduct(idToken, productId, updateData) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/artifacts/${appId}/public/data/products/${productId}?updateMask.fieldPaths=stockQty&updateMask.fieldPaths=totalImportQty&updateMask.fieldPaths=totalImportCost`;
  const body = {
    fields: {
      stockQty: { integerValue: updateData.stockQty },
      totalImportQty: { integerValue: updateData.totalImportQty },
      totalImportCost: { integerValue: updateData.totalImportCost }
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
    throw new Error(`Failed to patch product ${productId}: ${await res.text()}`);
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

  console.log("📦 Loading products...");
  const rawProducts = await fetchAll('products', idToken);
  const products = rawProducts.map(parseDocument);
  console.log(`   Found ${products.length} products`);

  console.log("📥 Loading imports...");
  const rawImports = await fetchAll('imports', idToken);
  const imports = rawImports.map(parseDocument);
  console.log(`   Found ${imports.length} import records`);

  console.log("🧾 Loading orders...");
  const rawOrders = await fetchAll('orders', idToken);
  const orders = rawOrders.map(parseDocument);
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
    if (ord.items && Array.isArray(ord.items)) {
      ord.items.forEach(item => {
        if (calc[item.id]) {
          calc[item.id].stockQty -= item.qty;
        }
      });
    }
  });

  console.log("🔄 Migrating stock data to product documents...\n");

  let updateCount = 0;
  for (const pid of Object.keys(calc)) {
    const data = calc[pid];
    console.log(`  📝 ${data.name}: stockQty=${data.stockQty}, totalImportQty=${data.totalImportQty}, totalImportCost=${data.totalImportCost}`);

    await patchProduct(idToken, pid, data);
    updateCount++;
  }

  console.log(`\n✅ Migration complete! Updated ${updateCount} product documents.`);
  process.exit(0);
}

run().catch(err => {
  console.error("❌ Migration failed:", err);
  process.exit(1);
});
