const fs = require('fs');
const path = require('path');
const net = require('net');
const axios = require('axios');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { sql, connectDB } = require('./db');
const { loadConfig } = require('./config_manager');
const { resolveStoreIdentity } = require('./store_identity');

const LOCK_PORT = 47200;
const SENT_BILLS_FILE = path.join(__dirname, 'sent_bills.txt');
const DISPATCHES_FILE = path.join(__dirname, 'automation_dispatches.json');
const ENGINE_LOG_FILE = path.join(__dirname, 'automation_engine.log');
const CUSTOMER_NUMBERS_FILE = path.join(__dirname, 'customer_numbers.txt');
const WHATSAPP_SERVER_URL = process.env.WHATSAPP_GATEWAY_URL || 'http://localhost:3000/send';
const ENABLE_CUSTOMER_EXCHANGE_WHATSAPP = false;

const cfg = loadConfig();
const storeMeta = resolveStoreIdentity({ env: process.env, config: cfg });
const STORE_NAME = storeMeta.isLite
  ? storeMeta.storeName
  : storeMeta.isNigdhu
    ? storeMeta.storeName
    : (!storeMeta.storeName || /urban threads|goyal - house of fashion/i.test(storeMeta.storeName) ? 'Cobb Pundri' : storeMeta.storeName);
const STORE_ADDRESS = storeMeta.isLite
  ? storeMeta.storeLocation
  : (!storeMeta.isNigdhu && (!storeMeta.storeLocation || /^pundri$/i.test(storeMeta.storeLocation)))
    ? 'Opp DAV School, Habri Rd, Pundri'
    : storeMeta.storeLocation;
const STORE_MANAGER = storeMeta.isLite
  ? storeMeta.managerName
  : (storeMeta.isNigdhu ? 'Pardeep Goyal' : 'Parbhat Goyal');
const SHOWROOM_HEADER = storeMeta.isLite
  ? storeMeta.showroomHeader
  : (storeMeta.isNigdhu ? 'COBB APPARELS — NIGDHU SHOWROOM' : 'COBB PUNDRI');
const STORE_HELPLINE = storeMeta.storeHelpline || '';

function logEngine(msg) {
  const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
  console.log(line);
  try {
    let lines = [];
    if (fs.existsSync(ENGINE_LOG_FILE)) {
      lines = fs.readFileSync(ENGINE_LOG_FILE, 'utf8').split('\n').filter(Boolean);
    }
    lines.push(line);
    fs.writeFileSync(ENGINE_LOG_FILE, lines.slice(-150).join('\n') + '\n', 'utf8');
  } catch (_) {}
}

function recordDispatchEvent(billNo, cmId, customerName, phone, reason, status, detail) {
  try {
    let events = [];
    if (fs.existsSync(DISPATCHES_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(DISPATCHES_FILE, 'utf8'));
        if (Array.isArray(parsed)) events = parsed;
      } catch (_) {}
    }
    const now = new Date();
    const record = {
      timestamp: now.toISOString(),
      date: now.toISOString().split('T')[0],
      time: now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
      billNo: String(billNo || '').trim(),
      cmId: String(cmId || '').trim(),
      customerName: String(customerName || 'Walk-in').trim(),
      phone: String(phone || '').trim(),
      reason,
      status,
      detail
    };
    const idx = events.findIndex((e) => e.cmId === record.cmId && e.reason === record.reason);
    if (idx !== -1) events[idx] = record;
    else events.push(record);
    const { writeJsonAtomic } = require('./json_storage');
    writeJsonAtomic(DISPATCHES_FILE, events.slice(-200));
  } catch (e) {
    logEngine(`[DISPATCH LOG ERROR] ${e.message}`);
  }
}

function normalizePhoneNumber(rawPhone) {
  if (!rawPhone) return null;
  let digits = String(rawPhone).replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits.length >= 10 ? digits : null;
}

function loadSentIds() {
  const sent = new Set();
  if (fs.existsSync(SENT_BILLS_FILE)) {
    try {
      fs.readFileSync(SENT_BILLS_FILE, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .forEach((id) => sent.add(id));
    } catch (_) {}
  }
  return sent;
}

function appendSentId(cmId, cleanPhone, wasSent) {
  try {
    fs.appendFileSync(SENT_BILLS_FILE, `${cmId}\n`, 'utf8');
    if (wasSent && cleanPhone && cleanPhone.length >= 10) {
      fs.appendFileSync(CUSTOMER_NUMBERS_FILE, `${cleanPhone}\n`, 'utf8');
    }
  } catch (e) {
    logEngine(`[LOG FILE WRITE ERROR] ${e.message}`);
  }
}

async function sendCustomerReceipt(cleanPhone, customerName, cmId, billNo, amount) {
  const displayMobile = cleanPhone.slice(-10);
  const custName = String(customerName || 'Valued Customer').trim() || 'Valued Customer';
  const billDisplay = String(billNo || 'Counter').trim();
  const amountText = Number.isFinite(Number(amount)) && Number(amount) > 0
    ? `₹${Math.round(Number(amount)).toLocaleString('en-IN')}`
    : 'Paid at Counter';
  const addressLine = STORE_ADDRESS ? `📍 *Showroom:* ${STORE_ADDRESS}\n` : '';
  const helplineLine = STORE_HELPLINE ? `📞 *Store Helpline:* ${STORE_HELPLINE}\n` : '';
  const billSummaryLine = storeMeta.isLite ? `🧾 *Bill:* #${billDisplay} • *Amount:* ${amountText}\n` : '';
  const messageText =
    `✨ *${SHOWROOM_HEADER}* ✨\n` +
    `━━━━━━━━━━━━━━━━━━━━━━━━\n` +
    `Hello *${custName}* 🙏\n` +
    `Thank you for visiting *${STORE_NAME}*!\n\n` +
    billSummaryLine +
    addressLine +
    helplineLine +
    `\nLooking forward to styling you again soon! 👔\n` +
    `Warm Regards,\n` +
    `*${STORE_MANAGER}*`;

  try {
    const resp = await axios.post(
      WHATSAPP_SERVER_URL,
      {
        number: cleanPhone,
        message: messageText,
        billNo: String(billNo || '').trim(),
        customerName: custName,
        dedupeKey: cmId ? `checkout:${cmId}` : undefined
      },
      { timeout: 15000, validateStatus: () => true }
    );

    const data = resp.data || {};
    const bodyText = typeof data === 'string' ? data : JSON.stringify(data);
    if (resp.status === 200 && data.success === true) {
      logEngine(`[SUCCESS] Regular Bill sent to ${cleanPhone} (${custName})`);
      return { status: 'sent', detail: 'Digital bill & review link sent' };
    }
    if (data.skipped || /not registered|no lid/i.test(bodyText)) {
      logEngine(`[SKIPPED] ${cleanPhone} is not on WhatsApp. Marking as processed.`);
      return { status: 'not_on_whatsapp', detail: 'Phone number is not registered on WhatsApp' };
    }
    if (resp.status === 503 || /reconnecting|not ready/i.test(bodyText)) {
      logEngine(`[WAITING] WhatsApp client is reconnecting/initializing (503). Will retry.`);
      return { status: 'client_not_ready', detail: 'WhatsApp client is reconnecting/unready' };
    }
    logEngine(`[FAILED] Sender responded (${resp.status}): ${bodyText}`);
    return { status: 'failed', detail: `Sender responded ${resp.status}` };
  } catch (err) {
    logEngine(`[ERROR] Connecting to WhatsApp sender (port 3000): ${err.message}`);
    return { status: 'client_not_ready', detail: err.message };
  }
}

async function pollLoop(sentIds) {
  try {
    const billsRes = await sql.query(`
      SELECT
        m.CM_ID, m.CM_NO, m.CM_TIME, m.CUSTOMER_CODE, m.CUSTOMER_FNAME, m.NET_AMOUNT,
        ISNULL(cust.MOBILE, m.CUSTOMER_CODE) AS Phone
      FROM VW_CASHMEMO_PRINT_MST m WITH (NOLOCK)
      LEFT JOIN CUSTDYM cust WITH (NOLOCK) ON m.CUSTOMER_CODE = cust.CUSTOMER_CODE
      WHERE m.CM_TIME >= DATEADD(day, -2, GETDATE()) AND m.CANCELLED = 0
      ORDER BY m.CM_TIME ASC
    `);

    const bills = billsRes.recordset || [];
    for (const bill of bills) {
      const cmIdStr = String(bill.CM_ID || '').trim();
      if (!cmIdStr || sentIds.has(cmIdStr)) continue;

      const billNo = String(bill.CM_NO || '').trim();
      const custName = String(bill.CUSTOMER_FNAME || 'Valued Customer').trim();
      const amount = Number(bill.NET_AMOUNT || 0);
      const cleanPhone = normalizePhoneNumber(bill.Phone);
      const displayPhone = cleanPhone ? cleanPhone.slice(-10) : String(bill.Phone || '');

      const req = new sql.Request();
      req.input('cmId', sql.VarChar, cmIdStr);
      const itemsRes = await req.query(`
        SELECT QUANTITY FROM CMD01106 WITH (NOLOCK) WHERE RTRIM(CM_ID) = RTRIM(@cmId)
      `);
      const isExchange = (itemsRes.recordset || []).some((r) => Number(r.QUANTITY || 0) < 0);

      let processed = false;
      let wasSent = false;

      if (!cleanPhone || cleanPhone.length < 10) {
        logEngine(`[SKIPPED] No valid phone attached to bill #${billNo}`);
        recordDispatchEvent(billNo, cmIdStr, custName, bill.Phone, isExchange ? 'exchange' : 'checkout', 'no_phone', 'No valid phone attached to invoice');
        processed = true;
      } else if (isExchange && !ENABLE_CUSTOMER_EXCHANGE_WHATSAPP) {
        logEngine(`[EXCHANGE DETECTED - SUPPRESSED] Bill #${billNo} | Customer exchange messages disabled by store policy.`);
        recordDispatchEvent(billNo, cmIdStr, custName, displayPhone, 'exchange', 'skipped', 'Customer exchange messages disabled by store policy');
        processed = true;
      } else {
        logEngine(`[NEW BILL DETECTED] Bill #${billNo} | Rs.${amount} | Phone: ${cleanPhone}`);
        const res = await sendCustomerReceipt(cleanPhone, custName, cmIdStr, billNo, amount);
        if (res.status === 'client_not_ready') {
          logEngine(`[GATEWAY WAITING] WhatsApp Client is unready/unpaired. Will retry Bill #${billNo} automatically.`);
          break;
        }
        recordDispatchEvent(billNo, cmIdStr, custName, displayPhone, isExchange ? 'exchange' : 'checkout', res.status, res.detail);
        processed = res.status === 'sent' || res.status === 'not_on_whatsapp';
        wasSent = res.status === 'sent';
      }

      if (processed) {
        sentIds.add(cmIdStr);
        appendSentId(cmIdStr, cleanPhone, wasSent);
      }
    }
  } catch (err) {
    logEngine(`[LISTENER POLL ERROR] ${err.message}`);
    try { await connectDB(); } catch (_) {}
  }
}

async function main() {
  const lockServer = net.createServer();
  lockServer.once('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log('Another instance of the POS listener is already running.');
      process.exit(0);
    }
  });

  lockServer.listen(LOCK_PORT, '127.0.0.1', async () => {
    const sentIds = loadSentIds();
    logEngine(`Cobb POS Node Listener started for ${STORE_NAME} (${STORE_ADDRESS}). Loaded ${sentIds.size} baseline bills.`);
    await connectDB();
    await pollLoop(sentIds);
    setInterval(() => {
      pollLoop(sentIds).catch(() => {});
    }, 15000);
  });
}

main().catch((err) => {
  console.error('POS Listener fatal error:', err.message);
  process.exit(1);
});
