import { readFileSync, writeFileSync } from 'fs';
const d = JSON.parse(readFileSync('sales_analysis.json', 'utf-8'));
const fmt = n => new Intl.NumberFormat('vi-VN').format(n);

const rows_prod = d.topProducts.slice(0,12).map((p,i)=>
  `<tr><td>${i+1}</td><td><strong>${p.name}</strong></td><td>${fmt(p.qty)}</td><td class="rev">${fmt(p.revenue)}đ</td><td>${p.orderCount}</td></tr>`
).join('');

const rows_rules = d.associationRules.slice(0,12).map((r,i)=> {
  const liftClass = r.lift >= 2 ? 'lift-high' : 'lift-med';
  return `<tr><td>${i+1}</td><td>${r.antecedent}</td><td class="arrow">⟹</td><td>${r.consequent}</td><td>${(r.confidence*100).toFixed(0)}%</td><td><span class="badge ${liftClass}">${r.lift.toFixed(2)}</span></td><td>${r.pairCount}</td></tr>`;
}).join('');

const rows_pairs = d.topPairs.slice(0,12).map((p,i)=>
  `<tr><td>${i+1}</td><td>${p.pair}</td><td>${p.count}</td><td>${p.support}%</td></tr>`
).join('');

const rows_trip = d.topTriplets.map((t,i)=>
  `<tr><td>${i+1}</td><td>${t.triplet}</td><td>${t.count}</td><td>${t.support}%</td></tr>`
).join('');

const dateLabels = JSON.stringify(d.byDate.map(x=>x.date.slice(5)));
const dateRevs   = JSON.stringify(d.byDate.map(x=>x.revenue/1000));
const dateOrders = JSON.stringify(d.byDate.map(x=>x.orders));

const prodLabels  = JSON.stringify(d.topProducts.slice(0,8).map(x=>x.name.length>14?x.name.slice(0,14)+'…':x.name));
const prodRevs    = JSON.stringify(d.topProducts.slice(0,8).map(x=>x.revenue/1000));

const shiftLabels = JSON.stringify(d.byShift.map(x=>x.shift.slice(0,4)));
const shiftOrders = JSON.stringify(d.byShift.map(x=>x.orders));
const shiftRevs   = JSON.stringify(d.byShift.map(x=>x.revenue/1000));

const cartLabels  = JSON.stringify(d.cartSizeDistribution.map(x=>x.size+' món'));
const cartCounts  = JSON.stringify(d.cartSizeDistribution.map(x=>x.count));

const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Báo Cáo Phân Tích Bán Hàng - KTS</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js"><\/script>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Segoe UI',system-ui,sans-serif;background:#0f172a;color:#e2e8f0}
.header{background:linear-gradient(135deg,#1e3a8a 0%,#4f46e5 50%,#7c3aed 100%);padding:48px 24px;text-align:center}
.header h1{font-size:2.4rem;font-weight:900;color:#fff;letter-spacing:-0.5px}
.header p{color:#c7d2fe;margin-top:8px;font-size:1rem}
.badge-row{display:flex;gap:12px;justify-content:center;margin-top:16px;flex-wrap:wrap}
.hbadge{background:rgba(255,255,255,0.15);color:#e0e7ff;padding:4px 16px;border-radius:999px;font-size:0.8rem;backdrop-filter:blur(4px)}
.wrap{max-width:1280px;margin:0 auto;padding:24px}
.kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px;margin-bottom:24px}
.kpi{background:linear-gradient(135deg,#1e293b,#162032);border:1px solid #334155;border-radius:16px;padding:24px;text-align:center;transition:transform 0.2s}
.kpi:hover{transform:translateY(-4px)}
.kpi .icon{font-size:1.8rem;margin-bottom:8px}
.kpi .val{font-size:1.7rem;font-weight:800;background:linear-gradient(135deg,#60a5fa,#818cf8);-webkit-background-clip:text;-webkit-text-fill-color:transparent}
.kpi .lbl{font-size:0.75rem;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-top:6px}
.kpi .sub{font-size:0.72rem;color:#475569;margin-top:3px}
.sec{background:#1e293b;border:1px solid #334155;border-radius:20px;padding:28px;margin-bottom:24px}
.sec h2{font-size:1.1rem;font-weight:700;color:#f1f5f9;margin-bottom:20px;padding-bottom:14px;border-bottom:1px solid #334155;display:flex;align-items:center;gap:10px}
.chart-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.cbox{background:#0f172a;border-radius:14px;padding:20px}
.cbox h3{font-size:0.82rem;color:#64748b;margin-bottom:14px;text-align:center;text-transform:uppercase;letter-spacing:1px}
table{width:100%;border-collapse:collapse;font-size:0.87rem}
th{background:#0f172a;color:#64748b;padding:10px 14px;text-align:left;font-weight:600;font-size:0.75rem;text-transform:uppercase;letter-spacing:0.5px}
td{padding:11px 14px;border-bottom:1px solid #0f172a;color:#cbd5e1}
tr:nth-child(even) td{background:#ffffff05}
tr:hover td{background:#334155}
.rev{color:#34d399;font-weight:600}
.arrow{color:#818cf8;font-weight:700;text-align:center}
.badge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:0.75rem;font-weight:700}
.lift-high{background:#4c1d95;color:#c4b5fd}
.lift-med{background:#1e3a8a;color:#93c5fd}
.insight{background:linear-gradient(135deg,rgba(30,58,138,0.3),rgba(124,58,237,0.2));border:1px solid #4338ca55;border-radius:14px;padding:20px;margin-bottom:14px}
.insight h4{color:#a5b4fc;font-size:0.95rem;font-weight:700;margin-bottom:8px}
.insight p{color:#cbd5e1;font-size:0.85rem;line-height:1.7}
.combo-card{background:linear-gradient(135deg,rgba(13,78,74,0.6),rgba(30,58,138,0.4));border:1px solid #0d9488;border-radius:14px;padding:20px;margin-bottom:12px}
.combo-card h4{color:#5eead4;font-size:1rem;font-weight:700;margin-bottom:6px}
.combo-card p{color:#a7f3d0;font-size:0.84rem;line-height:1.6}
.two-col{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.method-bar{display:flex;align-items:center;gap:12px;margin-bottom:12px}
.method-bar .name{font-size:0.85rem;color:#94a3b8;width:120px}
.method-bar .bar{flex:1;background:#0f172a;border-radius:4px;height:10px;overflow:hidden}
.method-bar .fill{height:100%;border-radius:4px;background:linear-gradient(90deg,#3b82f6,#8b5cf6)}
.method-bar .pct{font-size:0.85rem;font-weight:700;color:#60a5fa;width:40px;text-align:right}
footer{text-align:center;padding:32px;color:#334155;font-size:0.78rem;border-top:1px solid #1e293b;margin-top:8px}
@media(max-width:768px){.chart-grid,.two-col{grid-template-columns:1fr}}
</style>
</head>
<body>
<div class="header">
  <h1>📊 Báo Cáo Phân Tích Bán Hàng</h1>
  <p>Gian Hàng Kinh Tế Số · Phân Tích Market Basket & Insights Chiến Lược</p>
  <div class="badge-row">
    <span class="hbadge">📅 ${d.summary.dateRange.from} → ${d.summary.dateRange.to}</span>
    <span class="hbadge">📦 ${d.summary.daysOfData} ngày kinh doanh</span>
    <span class="hbadge">🔗 ${d.summary.transactionsForMBA} giao dịch MBA</span>
  </div>
</div>

<div class="wrap">
<div class="kpi-grid">
  <div class="kpi"><div class="icon">💰</div><div class="val">${fmt(d.summary.totalRevenue)}đ</div><div class="lbl">Tổng Doanh Thu</div><div class="sub">~${fmt(Math.round(d.summary.totalRevenue/d.summary.daysOfData))}đ/ngày</div></div>
  <div class="kpi"><div class="icon">🧾</div><div class="val">${fmt(d.summary.totalOrders)}</div><div class="lbl">Tổng Đơn Hàng</div><div class="sub">~${fmt(Math.round(d.summary.totalOrders/d.summary.daysOfData))} đơn/ngày</div></div>
  <div class="kpi"><div class="icon">💳</div><div class="val">${fmt(d.summary.avgOrderValue)}đ</div><div class="lbl">Giá Trị Đơn TB</div><div class="sub">Average Order Value</div></div>
  <div class="kpi"><div class="icon">📦</div><div class="val">${fmt(d.summary.totalItemsSold)}</div><div class="lbl">SP Bán Ra</div><div class="sub">~${(d.summary.totalItemsSold/d.summary.totalOrders).toFixed(1)} sp/đơn</div></div>
  <div class="kpi"><div class="icon">🔗</div><div class="val">89%</div><div class="lbl">Chuyển Khoản</div><div class="sub">922 / 1036 đơn</div></div>
  <div class="kpi"><div class="icon">⭐</div><div class="val">Ca 2</div><div class="lbl">Ca Cao Điểm</div><div class="sub">453 đơn · 14.9M đ</div></div>
</div>

<div class="sec">
  <h2>📈 Xu Hướng Doanh Thu & Đơn Hàng</h2>
  <div class="chart-grid">
    <div class="cbox"><h3>Doanh Thu Theo Ngày (nghìn đ)</h3><canvas id="c1" height="200"></canvas></div>
    <div class="cbox"><h3>Số Đơn Theo Ngày</h3><canvas id="c2" height="200"></canvas></div>
    <div class="cbox"><h3>Phân Bố Theo Ca Làm Việc</h3><canvas id="c3" height="200"></canvas></div>
    <div class="cbox"><h3>Phân Bố Số Món / Đơn Hàng</h3><canvas id="c4" height="200"></canvas></div>
  </div>
</div>

<div class="two-col">
  <div class="sec">
    <h2>💳 Phương Thức Thanh Toán</h2>
    <div class="method-bar"><div class="name">Chuyển khoản</div><div class="bar"><div class="fill" style="width:89%"></div></div><div class="pct">89%</div></div>
    <div class="method-bar"><div class="name">Tiền mặt</div><div class="bar"><div class="fill" style="width:11%;background:linear-gradient(90deg,#f59e0b,#ef4444)"></div></div><div class="pct">11%</div></div>
    <p style="color:#64748b;font-size:0.8rem;margin-top:12px">Khách hàng ưa dùng cashless ở mức rất cao → tiêu biểu khách trẻ, thành thị, quen với QR pay.</p>
  </div>
  <div class="sec">
    <h2>🏆 Top Doanh Thu Theo Ca</h2>
    <div class="cbox" style="padding:0;background:transparent"><canvas id="c5" height="160"></canvas></div>
  </div>
</div>

<div class="sec">
  <h2>🏆 Top 12 Sản Phẩm Bán Chạy Nhất</h2>
  <div class="chart-grid" style="margin-bottom:20px">
    <div class="cbox"><h3>Doanh Thu Top 8 SP (nghìn đ)</h3><canvas id="c6" height="240"></canvas></div>
    <div class="cbox"><h3>Số Lượng Bán Top 8 SP</h3><canvas id="c7" height="240"></canvas></div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Sản Phẩm</th><th>SL Bán</th><th>Doanh Thu</th><th>Số Đơn</th></tr></thead>
    <tbody>${rows_prod}</tbody>
  </table>
</div>

<div class="sec">
  <h2>🔗 Phân Tích Luật Kết Hợp — Association Rules</h2>
  <p style="color:#64748b;font-size:0.82rem;margin-bottom:16px">
    <strong style="color:#a5b4fc">Confidence:</strong> Xác suất mua B khi đã mua A &nbsp;|&nbsp;
    <strong style="color:#a5b4fc">Lift:</strong> Mức độ tương quan (>1 = tương quan dương, càng cao càng mạnh)
  </p>
  <table>
    <thead><tr><th>#</th><th>Nếu mua...</th><th></th><th>Thường mua thêm</th><th>Confidence</th><th>Lift</th><th>Số lần</th></tr></thead>
    <tbody>${rows_rules}</tbody>
  </table>
</div>

<div class="sec">
  <h2>🎯 Top Combo 2 Sản Phẩm Mua Cùng Nhau</h2>
  <table>
    <thead><tr><th>#</th><th>Combo Sản Phẩm</th><th>Số Lần</th><th>Support</th></tr></thead>
    <tbody>${rows_pairs}</tbody>
  </table>
</div>

<div class="sec">
  <h2>🎯 Top Combo 3 Sản Phẩm (Nhóm Mua Chung)</h2>
  <table>
    <thead><tr><th>#</th><th>Bộ 3 Sản Phẩm</th><th>Số Lần</th><th>Support</th></tr></thead>
    <tbody>${rows_trip}</tbody>
  </table>
</div>

<div class="sec">
  <h2>💡 Insights Chiến Lược & Khuyến Nghị</h2>
  <div class="insight">
    <h4>🏷️ INSIGHT 1 — Cay cay & Bim bim tăm là "Anchor Products"</h4>
    <p>Cay cay xuất hiện trong <strong>29.9%</strong> giao dịch combo; Bim bim tăm <strong>28.2%</strong>. Đây là 2 sản phẩm "neo" — được mua kèm nhiều mặt hàng nhất. Combo Bim bim tăm ⟺ Cay cay là phổ biến nhất với 54 lần (8.4% support). <strong>→ Đặt ở vị trí tầm mắt ngay trước quầy thu ngân.</strong></p>
  </div>
  <div class="insight">
    <h4>🥖🥛 INSIGHT 2 — Bánh mì + Sữa Milo: Combo tự nhiên mạnh nhất (Lift 2.05)</h4>
    <p>49 lần mua cùng; 46% khách mua Sữa Milo cũng mua Bánh mì. <strong>→ Tạo combo "Bữa Sáng Ngon" giảm 5-10%. Đặt Sữa Milo cạnh kệ Bánh mì.</strong></p>
  </div>
  <div class="insight">
    <h4>🍵 INSIGHT 3 — Trà chanh & Trà đào bổ trợ nhau (Lift 2.57)</h4>
    <p>27.4% khách mua Trà đào cũng mua Trà chanh. <strong>→ Upsell: "Thêm Trà đào không ạ?" khi khách chọn Trà chanh. Tạo deal 2 ly trà tiết kiệm.</strong></p>
  </div>
  <div class="insight">
    <h4>🍗 INSIGHT 4 — Chân gà đỏ & Chân gà vàng: Lift 5.02 (cao nhất)</h4>
    <p>Khách sành ăn thường mua cả hai loại. <strong>→ Tạo combo "Đôi Chân Gà" (1 vàng + 1 đỏ) với giá bundle, đặt cạnh nhau trên kệ.</strong></p>
  </div>
  <div class="insight">
    <h4>📊 INSIGHT 5 — Ca 2 (09:10-13:00) chiếm 45.8% doanh thu</h4>
    <p>Đây là giờ vàng với 453 đơn, 14.9M doanh thu. Ca 4 (14:50-17:30) cũng quan trọng với 279 đơn. <strong>→ Bổ sung hàng trước 9h và 14h30. Phân bổ nhân lực tập trung vào Ca 2 và Ca 4.</strong></p>
  </div>
  <div class="insight">
    <h4>🛒 INSIGHT 6 — 37.6% đơn hàng chỉ mua 1 món → cơ hội upsell lớn</h4>
    <p>Gần 4 trong 10 khách chỉ mua 1 sản phẩm. Nếu tăng thêm 1 SP/đơn cho nhóm này, doanh thu sẽ tăng ~20-25%. <strong>→ Huấn luyện thu ngân chủ động gợi ý combo; dán biển "Mua thêm X giảm Y".</strong></p>
  </div>

  <h3 style="color:#f1f5f9;margin:24px 0 14px;font-size:1rem">🛍️ Gợi Ý Combo & Cách Bày Hàng</h3>
  <div class="combo-card">
    <h4>🔥 COMBO "BÉ ĂN VẶT" — Bán kèm mạnh nhất</h4>
    <p><strong>Bim bim tăm + Cay cay + Cơm cháy mắm nhỏ</strong> — 17 lần mua cùng. Xếp 3 SP thành 1 kệ riêng với biển "Combo ăn vặt". Đề xuất giá combo tiết kiệm 2.000-3.000đ.</p>
  </div>
  <div class="combo-card">
    <h4>☕ COMBO "BUỔI SÁNG" — Kết hợp tự nhiên cao</h4>
    <p><strong>Bánh mì (Socola/Kem) + Sữa Milo</strong> — 49 lần, Lift 2.05. Đặt cạnh nhau, tạo biển "Combo Sáng Ngon". Thêm lựa chọn Bánh mì Sữa chua + Milo (Lift 3.60).</p>
  </div>
  <div class="combo-card">
    <h4>🍗 COMBO "ĂN VẶT CHUẨN" — Bộ đồ ăn hoàn chỉnh</h4>
    <p><strong>Cay cay + Chân gà Bà Tuyết + Cơm cháy mắm</strong> — 13 lần. Đây là "bộ ăn vặt hoàn chỉnh" — gợi ý combo giảm 5% khi mua cả bộ 3.</p>
  </div>
  <div class="combo-card">
    <h4>🥤 COMBO "CẶP TRÀ" — Bạn bè cùng mua</h4>
    <p><strong>Trà chanh + Trà đào</strong> — Lift 2.57, 17 lần. Gợi ý "Mua 2 ly trà giảm 5%". Phù hợp nhóm học sinh/sinh viên mua cùng nhau.</p>
  </div>
</div>

</div>
<footer>Báo cáo tự động tạo bởi hệ thống phân tích · Dữ liệu: ${d.summary.totalOrders} đơn hàng từ Firebase Firestore · ${new Date().toLocaleString('vi-VN')}</footer>

<script>
const GRID = {x:{ticks:{color:'#64748b',font:{size:11}},grid:{color:'#334155'}},y:{ticks:{color:'#64748b',font:{size:11}},grid:{color:'#1e293b'}}};
const OPTS = (extra={}) => ({responsive:true,plugins:{legend:{display:false}},...extra,scales:GRID});

new Chart(document.getElementById('c1'),{type:'line',data:{labels:${dateLabels},datasets:[{data:${dateRevs},borderColor:'#6366f1',backgroundColor:'rgba(99,102,241,0.1)',borderWidth:2.5,fill:true,tension:0.4,pointBackgroundColor:'#6366f1'}]},options:OPTS()});

new Chart(document.getElementById('c2'),{type:'bar',data:{labels:${dateLabels},datasets:[{data:${dateOrders},backgroundColor:'rgba(16,185,129,0.7)',borderRadius:6}]},options:OPTS()});

new Chart(document.getElementById('c3'),{type:'doughnut',data:{labels:${shiftLabels},datasets:[{data:${shiftOrders},backgroundColor:['#6366f1','#3b82f6','#06b6d4','#8b5cf6'],borderWidth:0}]},options:{responsive:true,plugins:{legend:{labels:{color:'#94a3b8',font:{size:11}}}}}});

new Chart(document.getElementById('c4'),{type:'bar',data:{labels:${cartLabels},datasets:[{data:${cartCounts},backgroundColor:['#f59e0b','#3b82f6','#8b5cf6','#06b6d4','#10b981','#ef4444','#ec4899'],borderRadius:8}]},options:OPTS()});

new Chart(document.getElementById('c5'),{type:'bar',data:{labels:${shiftLabels},datasets:[{label:'Doanh thu (k đ)',data:${shiftRevs},backgroundColor:['rgba(99,102,241,0.8)','rgba(59,130,246,0.8)','rgba(6,182,212,0.8)','rgba(139,92,246,0.8)'],borderRadius:8}]},options:{indexAxis:'y',responsive:true,plugins:{legend:{display:false}},scales:{x:{ticks:{color:'#64748b'},grid:{color:'#1e293b'}},y:{ticks:{color:'#94a3b8'},grid:{color:'#334155'}}}}});

new Chart(document.getElementById('c6'),{type:'bar',data:{labels:${prodLabels},datasets:[{data:${prodRevs},backgroundColor:['#6366f1','#3b82f6','#8b5cf6','#06b6d4','#10b981','#f59e0b','#ef4444','#ec4899'],borderRadius:6}]},options:{indexAxis:'y',responsive:true,plugins:{legend:{display:false}},scales:{x:{ticks:{color:'#64748b'},grid:{color:'#1e293b'}},y:{ticks:{color:'#94a3b8',font:{size:10}},grid:{color:'#334155'}}}}});

const qtys = ${JSON.stringify(d.topProducts.slice(0,8).map(x=>x.qty))};
new Chart(document.getElementById('c7'),{type:'bar',data:{labels:${prodLabels},datasets:[{data:qtys,backgroundColor:['#10b981','#34d399','#6ee7b7','#a7f3d0','#d1fae5','#ecfdf5','#f0fdf4','#f7fef7'],borderRadius:6}]},options:{indexAxis:'y',responsive:true,plugins:{legend:{display:false}},scales:{x:{ticks:{color:'#64748b'},grid:{color:'#1e293b'}},y:{ticks:{color:'#94a3b8',font:{size:10}},grid:{color:'#334155'}}}}});
<\/script>
</body>
</html>`;

writeFileSync('sales_report.html', html, 'utf-8');
console.log('✅ Report saved: sales_report.html');
