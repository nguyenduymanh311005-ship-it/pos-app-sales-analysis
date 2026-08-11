import assert from 'node:assert/strict';
import {
  calculateInventory,
  getNegativeStockItems,
  getShortageItems,
  removeImport,
  replaceImport
} from '../src/stockUtils.js';

const products = [
  { id: 'P1', name: 'Banh mi', price: 12000, isService: false },
  { id: 'P2', name: 'Tra da', price: 5000, isService: false },
  { id: 'S1', name: 'In tai lieu', price: 1000, isService: true }
];

const imports = [
  {
    id: 'REC1',
    items: [
      { productId: 'P1', productName: 'Banh mi', qty: 10, cost: 7000 },
      { productId: 'P2', productName: 'Tra da', qty: 20, cost: 2000 }
    ]
  },
  { id: 'OLD1', productId: 'P1', qty: 5, cost: 8000 }
];

const orders = [
  {
    id: 'ORD1',
    status: 'completed',
    items: [
      { id: 'P1', name: 'Banh mi', qty: 4, price: 12000 },
      { id: 'S1', name: 'In tai lieu', qty: 3, price: 1000 }
    ]
  },
  {
    id: 'ORD2',
    status: 'deleted',
    items: [
      { id: 'P1', name: 'Banh mi', qty: 99, price: 12000 }
    ]
  }
];

const inventory = calculateInventory(products, imports, orders);

assert.equal(inventory.P1.stockQty, 11, 'new + legacy imports minus active orders');
assert.equal(inventory.P1.totalImportQty, 15, 'total import qty includes legacy import');
assert.equal(inventory.P1.totalImportCost, 110000, 'total import cost is qty * unit cost');
assert.equal(inventory.P2.stockQty, 20, 'untouched stock stays at imported quantity');
assert.equal(inventory.S1.stockQty, -3, 'current baseline subtracts service orders from the derived stock object');

const shortages = getShortageItems([
  { id: 'P1', name: 'Banh mi', qty: 12 },
  { id: 'S1', name: 'In tai lieu', qty: 999 }
], inventory);
assert.deepEqual(shortages, [{ id: 'P1', name: 'Banh mi', requested: 12, available: 11 }]);

const editedImports = replaceImport(imports, {
  id: 'REC1',
  items: [{ productId: 'P1', productName: 'Banh mi', qty: 2, cost: 7000 }]
});
const editedInventory = calculateInventory(products, editedImports, orders);
assert.equal(editedInventory.P1.stockQty, 3, 'replaceImport supports edit simulation');
assert.equal(inventory.P1.stockQty, 11, 'simulation does not mutate baseline inventory');

const deletedImports = removeImport(imports, 'REC1');
const deletedInventory = calculateInventory(products, deletedImports, orders);
assert.deepEqual(
  getNegativeStockItems(deletedInventory),
  [],
  'unaffected products are not reported as negative'
);
assert.equal(deletedInventory.P1.stockQty, 1, 'removeImport supports delete simulation');

console.log('stockUtils tests passed');
