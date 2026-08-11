import { readFileSync, writeFileSync } from 'fs';

// Load data
const raw = JSON.parse(readFileSync('orders_export.json', 'utf-8'));
const { orders, products } = raw;

// =============================================
// SECTION 1: BASIC SALES STATS
// =============================================

console.log("\n========== 📊 PHÂN TÍCH BÁN HÀNG ==========\n");

// Revenue by date
const byDate = {};
orders.forEach(o => {
  if (!byDate[o.date]) byDate[o.date] = { revenue: 0, orders: 0, items: 0 };
  byDate[o.date].revenue += o.total || 0;
  byDate[o.date].orders += 1;
  byDate[o.date].items += (o.items || []).reduce((s, i) => s + i.qty, 0);
});

console.log("📅 Doanh thu theo ngày:");
Object.entries(byDate).sort((a, b) => a[0].localeCompare(b[0])).forEach(([date, d]) => {
  const [y, m, day] = date.split('-');
  console.log(`   ${day}/${m}/${y}: ${d.revenue.toLocaleString('vi-VN')}đ | ${d.orders} đơn | AOV: ${Math.round(d.revenue / d.orders).toLocaleString('vi-VN')}đ`);
});

// Revenue by shift
const byShift = {};
orders.forEach(o => {
  const s = o.shift || 'Không rõ';
  if (!byShift[s]) byShift[s] = { revenue: 0, orders: 0 };
  byShift[s].revenue += o.total || 0;
  byShift[s].orders += 1;
});
console.log("\n🕐 Doanh thu theo ca:");
Object.entries(byShift).sort((a, b) => b[1].revenue - a[1].revenue).forEach(([shift, d]) => {
  console.log(`   ${shift}: ${d.revenue.toLocaleString('vi-VN')}đ | ${d.orders} đơn`);
});

// Revenue by payment method
const byMethod = {};
orders.forEach(o => {
  const m = o.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản';
  if (!byMethod[m]) byMethod[m] = { revenue: 0, orders: 0 };
  byMethod[m].revenue += o.total || 0;
  byMethod[m].orders += 1;
});
console.log("\n💳 Phương thức thanh toán:");
Object.entries(byMethod).forEach(([method, d]) => {
  const pct = (d.orders / orders.length * 100).toFixed(1);
  console.log(`   ${method}: ${d.revenue.toLocaleString('vi-VN')}đ | ${d.orders} đơn (${pct}%)`);
});

// =============================================
// SECTION 2: PRODUCT PERFORMANCE
// =============================================
console.log("\n========== 🛒 HIỆU SUẤT SẢN PHẨM ==========\n");

const productStats = {};
orders.forEach(o => {
  (o.items || []).forEach(item => {
    const key = item.name || item.id;
    if (!productStats[key]) productStats[key] = { name: key, qty: 0, revenue: 0, orderCount: 0, id: item.id, isService: item.isService };
    productStats[key].qty += item.qty;
    productStats[key].revenue += item.price * item.qty;
    productStats[key].orderCount += 1;
  });
});

const topByQty = Object.values(productStats).sort((a, b) => b.qty - a.qty);
console.log("🏆 Top sản phẩm theo SỐ LƯỢNG bán:");
topByQty.slice(0, 15).forEach((p, i) => {
  console.log(`   ${i + 1}. ${p.name}: ${p.qty} cái | ${p.revenue.toLocaleString('vi-VN')}đ`);
});

const topByRevenue = Object.values(productStats).sort((a, b) => b.revenue - a.revenue);
console.log("\n💰 Top sản phẩm theo DOANH THU:");
topByRevenue.slice(0, 15).forEach((p, i) => {
  console.log(`   ${i + 1}. ${p.name}: ${p.revenue.toLocaleString('vi-VN')}đ | ${p.qty} cái`);
});

// Cart size distribution
const cartSizes = {};
orders.forEach(o => {
  const uniqueItems = new Set((o.items || []).map(i => i.name));
  const size = uniqueItems.size;
  cartSizes[size] = (cartSizes[size] || 0) + 1;
});
console.log("\n🛍️ Phân bố số sản phẩm trong đơn hàng:");
Object.entries(cartSizes).sort((a, b) => Number(a[0]) - Number(b[0])).forEach(([size, count]) => {
  const pct = (count / orders.length * 100).toFixed(1);
  const bar = '█'.repeat(Math.round(count / orders.length * 30));
  console.log(`   ${size} món: ${count} đơn (${pct}%) ${bar}`);
});

// =============================================
// SECTION 3: ASSOCIATION RULE MINING (Apriori-like FP-Growth)
// =============================================
console.log("\n========== 🔗 PHÂN TÍCH LUẬT KẾT HỢP ==========\n");

// Build transaction list - group by order, using product names
const transactions = orders
  .map(o => {
    const names = [...new Set((o.items || []).map(i => i.name))].filter(Boolean);
    return names;
  })
  .filter(t => t.length >= 2); // Only orders with 2+ items

console.log(`📊 Transactions với ≥2 items: ${transactions.length}/${orders.length}`);
const totalTransactions = transactions.length;

// Count item frequencies
const itemFreq = {};
transactions.forEach(t => {
  t.forEach(item => {
    itemFreq[item] = (itemFreq[item] || 0) + 1;
  });
});

// Min support: 3% (hàng xuất hiện ít nhất 3% giao dịch)
const MIN_SUPPORT = 0.03;
const MIN_CONFIDENCE = 0.2;
const MIN_LIFT = 1.2;

// Filter frequent single items
const freqItems = Object.entries(itemFreq)
  .map(([name, count]) => ({ name, count, support: count / totalTransactions }))
  .filter(i => i.support >= MIN_SUPPORT)
  .sort((a, b) => b.count - a.count);

console.log(`\n📦 Sản phẩm thường xuất hiện (support ≥ ${(MIN_SUPPORT*100).toFixed(0)}%):`);
freqItems.forEach(i => {
  console.log(`   ${i.name}: ${i.count} lần (${(i.support * 100).toFixed(1)}%)`);
});

// Generate pair counts
const pairFreq = {};
transactions.forEach(t => {
  const freqInT = t.filter(item => freqItems.some(fi => fi.name === item));
  for (let i = 0; i < freqInT.length; i++) {
    for (let j = i + 1; j < freqInT.length; j++) {
      const pair = [freqInT[i], freqInT[j]].sort().join(' ⟺ ');
      pairFreq[pair] = (pairFreq[pair] || 0) + 1;
    }
  }
});

// Generate triplet counts
const tripletFreq = {};
transactions.forEach(t => {
  const freqInT = t.filter(item => freqItems.some(fi => fi.name === item));
  if (freqInT.length >= 3) {
    for (let i = 0; i < freqInT.length; i++) {
      for (let j = i + 1; j < freqInT.length; j++) {
        for (let k = j + 1; k < freqInT.length; k++) {
          const triplet = [freqInT[i], freqInT[j], freqInT[k]].sort().join(' + ');
          tripletFreq[triplet] = (tripletFreq[triplet] || 0) + 1;
        }
      }
    }
  }
});

// Calculate association rules from pairs
const rules = [];
Object.entries(pairFreq).forEach(([pair, pairCount]) => {
  const pairSupport = pairCount / totalTransactions;
  if (pairSupport < MIN_SUPPORT * 0.5) return;

  const [A, B] = pair.split(' ⟺ ');
  const suppA = (itemFreq[A] || 0) / totalTransactions;
  const suppB = (itemFreq[B] || 0) / totalTransactions;

  // A => B
  const confAB = pairSupport / suppA;
  const liftAB = confAB / suppB;
  if (confAB >= MIN_CONFIDENCE && liftAB >= MIN_LIFT) {
    rules.push({ antecedent: A, consequent: B, support: pairSupport, confidence: confAB, lift: liftAB, pairCount });
  }
  // B => A
  const confBA = pairSupport / suppB;
  const liftBA = confBA / suppA;
  if (confBA >= MIN_CONFIDENCE && liftBA >= MIN_LIFT) {
    rules.push({ antecedent: B, consequent: A, support: pairSupport, confidence: confBA, lift: liftBA, pairCount });
  }
});

rules.sort((a, b) => b.lift - a.lift);

console.log(`\n🔗 Các luật kết hợp mạnh (conf ≥ ${(MIN_CONFIDENCE*100).toFixed(0)}%, lift ≥ ${MIN_LIFT}):`);
rules.slice(0, 20).forEach((r, i) => {
  console.log(`   ${i + 1}. [${r.antecedent}] ⟹ [${r.consequent}]`);
  console.log(`      Support: ${(r.support * 100).toFixed(1)}% | Confidence: ${(r.confidence * 100).toFixed(1)}% | Lift: ${r.lift.toFixed(2)} | Count: ${r.pairCount}`);
});

// Top combos by frequency
console.log("\n🎯 Top combo 2 sản phẩm mua cùng nhau nhất:");
Object.entries(pairFreq)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 15)
  .forEach(([pair, count], i) => {
    const support = (count / totalTransactions * 100).toFixed(1);
    console.log(`   ${i + 1}. ${pair}: ${count} lần (${support}%)`);
  });

console.log("\n🎯 Top combo 3 sản phẩm mua cùng nhau nhất:");
Object.entries(tripletFreq)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 10)
  .forEach(([triplet, count], i) => {
    const support = (count / totalTransactions * 100).toFixed(1);
    console.log(`   ${i + 1}. ${triplet}: ${count} lần (${support}%)`);
  });

// =============================================
// EXPORT ANALYSIS DATA FOR HTML REPORT
// =============================================

// Compute total stats
const totalRevenue = orders.reduce((s, o) => s + (o.total || 0), 0);
const avgOrderValue = totalRevenue / orders.length;
const totalItemsSold = orders.reduce((s, o) => s + (o.items || []).reduce((ss, i) => ss + i.qty, 0), 0);

const analysisData = {
  generatedAt: new Date().toISOString(),
  summary: {
    totalOrders: orders.length,
    totalRevenue,
    avgOrderValue: Math.round(avgOrderValue),
    totalItemsSold,
    dateRange: { from: Object.keys(byDate).sort()[0], to: Object.keys(byDate).sort().reverse()[0] },
    daysOfData: Object.keys(byDate).length,
    transactionsForMBA: totalTransactions
  },
  byDate: Object.entries(byDate).sort((a, b) => a[0].localeCompare(b[0])).map(([date, d]) => ({
    date, ...d, aov: Math.round(d.revenue / d.orders)
  })),
  byShift: Object.entries(byShift).sort((a, b) => {
    const order = { 'Ca 1': 1, 'Ca 2': 2, 'Ca 3': 3, 'Ca 4': 4 };
    const aKey = Object.keys(order).find(k => a[0].startsWith(k)) || 'Z';
    const bKey = Object.keys(order).find(k => b[0].startsWith(k)) || 'Z';
    return (order[aKey] || 5) - (order[bKey] || 5);
  }).map(([shift, d]) => ({ shift, ...d, aov: Math.round(d.revenue / d.orders) })),
  byMethod: Object.entries(byMethod).map(([method, d]) => ({
    method, ...d, pct: (d.orders / orders.length * 100).toFixed(1)
  })),
  topProducts: topByRevenue.slice(0, 20).map(p => ({
    name: p.name,
    qty: p.qty,
    revenue: p.revenue,
    orderCount: p.orderCount,
    avgQtyPerOrder: (p.qty / p.orderCount).toFixed(2),
    isService: p.isService
  })),
  cartSizeDistribution: Object.entries(cartSizes).sort((a, b) => Number(a[0]) - Number(b[0])).map(([size, count]) => ({
    size: Number(size), count, pct: (count / orders.length * 100).toFixed(1)
  })),
  freqItems: freqItems.slice(0, 20),
  associationRules: rules.slice(0, 30),
  topPairs: Object.entries(pairFreq).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([pair, count]) => ({
    pair, count, support: (count / totalTransactions * 100).toFixed(1)
  })),
  topTriplets: Object.entries(tripletFreq).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([triplet, count]) => ({
    triplet, count, support: (count / totalTransactions * 100).toFixed(1)
  }))
};

writeFileSync('sales_analysis.json', JSON.stringify(analysisData, null, 2), 'utf-8');
console.log("\n💾 Analysis data saved to sales_analysis.json");
console.log("✅ Done! Run: node generate_report.js to create the HTML report.");
