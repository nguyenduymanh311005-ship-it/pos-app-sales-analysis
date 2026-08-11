export function calculateInventory(products, imports, orders) {
  const stock = {};

  products.forEach(p => {
    stock[p.id] = {
      ...p,
      stockQty: 0,
      totalImportQty: 0,
      totalImportCost: 0,
      imported: false
    };
  });

  imports.forEach(imp => {
    if (imp.items && Array.isArray(imp.items)) {
      imp.items.forEach(item => {
        if (stock[item.productId]) {
          stock[item.productId].stockQty += item.qty;
          stock[item.productId].totalImportQty += item.qty;
          stock[item.productId].totalImportCost += (item.cost * item.qty);
          stock[item.productId].imported = true;
        }
      });
    } else if (imp.productId && stock[imp.productId]) {
      stock[imp.productId].stockQty += imp.qty;
      stock[imp.productId].totalImportQty += imp.qty;
      stock[imp.productId].totalImportCost += (imp.cost * imp.qty);
      stock[imp.productId].imported = true;
    }
  });

  orders.filter(o => o.status !== 'deleted').forEach(ord => {
    if (ord.items && Array.isArray(ord.items)) {
      ord.items.forEach(item => {
        if (stock[item.id]) {
          stock[item.id].stockQty -= item.qty;
        }
      });
    }
  });

  return stock;
}

export function getShortageItems(cartItems, inventory) {
  return cartItems
    .filter(item => {
      const product = inventory[item.id];
      return product && !product.isService && item.qty > product.stockQty;
    })
    .map(item => ({
      id: item.id,
      name: item.name,
      requested: item.qty,
      available: inventory[item.id].stockQty
    }));
}

export function getNegativeStockItems(inventory) {
  return Object.values(inventory)
    .filter(item => !item.isService && item.stockQty < 0)
    .map(item => ({
      id: item.id,
      name: item.name,
      stockQty: item.stockQty
    }));
}

export function replaceImport(imports, updatedReceipt) {
  return imports.map(imp => imp.id === updatedReceipt.id ? { ...imp, ...updatedReceipt } : imp);
}

export function removeImport(imports, receiptId) {
  return imports.filter(imp => imp.id !== receiptId);
}
