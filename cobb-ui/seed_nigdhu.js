import { initializeApp } from "firebase/app";
import { getFirestore, collection, doc, setDoc } from "firebase/firestore";
import { getAuth, signInAnonymously } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyDabxrr3v81IWbRI-u27a2bUa5DOGmDu78",
  authDomain: "cobb-store.firebaseapp.com",
  projectId: "cobb-store",
  storageBucket: "cobb-store.firebasestorage.app",
  messagingSenderId: "1010797128815",
  appId: "1:1010797128815:web:2adc68eef43a09d004719a"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

async function seedData() {
  console.log("Authenticating anonymously...");
  await signInAnonymously(auth);
  console.log("Authentication successful.");

  const storeId = "STORE_NIGDHU_002";
  const storeRef = doc(db, 'stores', storeId);
  
  console.log(`Setting store root document for ${storeId}...`);
  await setDoc(storeRef, {
    id: storeId,
    name: 'Cobb Nigdhu',
    shortName: 'Cobb Nigdhu',
    brand: 'Cobb',
    code: 'NIGDHU',
    location: 'Main Market, Nigdhu',
    status: 'online',
    currentRevenue: 48500,
    previousRevenue: 39200,
    walkins: 24,
    inventoryAlerts: 1,
    coordinates: { lat: 29.8500, lng: 76.9200 },
    lastUpdated: new Date().toISOString()
  }, { merge: true });

  console.log("Setting sales_overview data doc...");
  await setDoc(doc(db, 'stores', storeId, 'data', 'sales_overview'), {
    today: {
      TotalSales: 48500,
      BillCount: 24,
      CashAmount: 19500,
      DigitalAmount: 29000,
      AverageOrderValue: 2021,
      Target: 50000,
      progress: 97
    },
    yesterday: {
      TotalSales: 39200,
      BillCount: 19,
      CashAmount: 16000
    },
    status: 'Cloud Synced',
    lastSync: 'Just now',
    lastUpdated: new Date().toISOString()
  }, { merge: true });

  console.log("Setting store_config data doc...");
  await setDoc(doc(db, 'stores', storeId, 'data', 'store_config'), {
    configured: true,
    firmBrand: 'Cobb',
    storeProfile: {
      storeName: 'Cobb Nigdhu',
      branch: 'Nigdhu Branch',
      city: 'Nigdhu',
      code: 'NIGDHU',
      storeId: 'STORE_NIGDHU_002',
      firmBrand: 'Cobb',
      location: 'Main Market, Nigdhu',
      address: 'Main Market, Nigdhu, Haryana',
      currency: '₹',
      helplinePhone: '9138122820',
      ownerPhones: ['9138122820', '8708788707', '9034522000', '9466422821']
    },
    operatingExpenses: {
      rent: 25000,
      staffSalaries: 30000,
      electricity: 6000,
      miscExpenses: 4000,
      franchiseRoyalty: 0,
      totalExpenses: 65000,
      dailyExpense: 2167,
      dailyOpEx: 2167,
      dailyAmortizedExpense: 2167,
      targetMarginPct: 25,
      dailyTargetSales: 40000,
      monthlyTargetSales: 1000000,
      dailyBreakEvenSales: 8668,
      monthlyBreakEvenSales: 260000
    },
    lastUpdated: new Date().toISOString()
  }, { merge: true });

  console.log("Setting system_status data doc...");
  await setDoc(doc(db, 'stores', storeId, 'data', 'system_status'), {
    status: 'online',
    storeId: storeId,
    storeName: 'Cobb Nigdhu',
    lastPing: new Date().toISOString(),
    lastUpdated: new Date().toISOString()
  }, { merge: true });

  console.log("Setting automation_status data doc...");
  await setDoc(doc(db, 'stores', storeId, 'data', 'automation_status'), {
    status: 'active',
    storeId: storeId,
    storeName: 'Cobb Nigdhu',
    lastRun: new Date().toISOString(),
    lastUpdated: new Date().toISOString()
  }, { merge: true });

  console.log("Setting inventory data doc...");
  const inventoryItems = [
    { sku: 'CN-SH-01', barcode: '2001', name: 'Cobb Slim Fit Cotton Shirt (White 40)', stock: 32, price: '₹1,499', status: 'Healthy', isUnknown: false },
    { sku: 'CN-DN-02', barcode: '2002', name: 'Cobb Stretch Denim Jeans (32)', stock: 18, price: '₹2,199', status: 'Healthy', isUnknown: false },
    { sku: 'CN-TS-03', barcode: '2003', name: 'Cobb Round Neck Graphic Tee (L)', stock: 45, price: '₹799', status: 'Healthy', isUnknown: false },
    { sku: 'CN-TR-04', barcode: '2004', name: 'Cobb Formal Trousers (Dark Grey 34)', stock: 6, price: '₹1,799', status: 'Low Stock', isUnknown: false },
    { sku: 'CN-JK-05', barcode: '2005', name: 'Cobb Bomber Jacket (Olive Green M)', stock: 12, price: '₹3,299', status: 'Healthy', isUnknown: false },
    { sku: 'CN-BL-06', barcode: '2006', name: 'Cobb Genuine Leather Belt (Reversible)', stock: 15, price: '₹999', status: 'Healthy', isUnknown: false }
  ];

  await setDoc(doc(db, 'stores', storeId, 'data', 'inventory'), {
    items: inventoryItems,
    lastUpdated: new Date().toISOString()
  }, { merge: true });

  // Also seed collection inventory items
  const invCol = collection(db, 'stores', storeId, 'inventory');
  for (const item of inventoryItems) {
    await setDoc(doc(invCol, item.sku), item, { merge: true });
  }

  console.log("✅ Cobb Nigdhu (STORE_NIGDHU_002) successfully synced to Cloud Firestore!");
  process.exit(0);
}

seedData().catch((e) => {
  console.error("❌ Seed error:", e);
  process.exit(1);
});
