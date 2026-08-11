import 'dotenv/config';
const apiKey = process.env.VITE_FIREBASE_API_KEY;
const projectId = process.env.VITE_FIREBASE_PROJECT_ID;
const appId = process.env.VITE_FIREBASE_PROJECT_ID || 'gianhangkts';

async function testREST() {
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
  console.log("✅ Authenticated! ID Token obtained.");

  console.log("📦 Fetching products via REST...");
  const productsUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/artifacts/${appId}/public/data/products?pageSize=100`;
  const productsRes = await fetch(productsUrl, {
    headers: { 'Authorization': `Bearer ${idToken}` }
  });

  if (!productsRes.ok) {
    throw new Error(`Fetch products failed: ${await productsRes.text()}`);
  }

  const productsData = await productsRes.json();
  console.log(`✅ Success! Fetched ${productsData.documents ? productsData.documents.length : 0} products.`);
  process.exit(0);
}

testREST().catch(err => {
  console.error(err);
  process.exit(1);
});
