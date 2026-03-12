const express = require('express');
const router = express.Router();
const { db } = require('../db');

// Middleware: verify the shop session (simplified — in production use session tokens)
async function requireShop(req, res, next) {
  const shop = req.query.shop || req.body?.shop;
  if (!shop) return res.status(400).json({ error: 'Missing shop' });

  const shopRecord = await db.getShop(shop);
  if (!shopRecord) return res.status(401).json({ error: 'Shop not installed' });

  req.shop = shopRecord;
  next();
}

// GET /dashboard — serve the embedded app UI
router.get('/', requireShop, (req, res) => {
  const shop = req.shop;
  res.send(renderDashboard(shop));
});

// GET /api/stats — sync statistics
router.get('/api/stats', requireShop, async (req, res) => {
  try {
    const [history, stats] = await Promise.all([
      db.getSyncHistory(req.shop.shop_domain, 20),
      db.getSyncStats(req.shop.shop_domain),
    ]);
    res.json({ history, stats });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/settings — save PayPal / Stripe credentials
router.post('/api/settings', requireShop, express.json(), async (req, res) => {
  try {
    const {
      paypalClientId, paypalClientSecret,
      stripeSecretKey,
      syncPaypal, syncStripe,
    } = req.body;

    // Validate PayPal credentials if provided
    if (paypalClientId && paypalClientSecret) {
      const paypal = require('../services/paypal');
      try {
        await paypal.getAccessToken(paypalClientId, paypalClientSecret);
      } catch {
        return res.status(400).json({ error: 'Invalid PayPal credentials — could not authenticate' });
      }
    }

    // Validate Stripe key if provided
    if (stripeSecretKey) {
      const axios = require('axios');
      try {
        await axios.get('https://api.stripe.com/v1/charges?limit=1', {
          auth: { username: stripeSecretKey, password: '' },
        });
      } catch (err) {
        if (err.response?.status === 401) {
          return res.status(400).json({ error: 'Invalid Stripe secret key' });
        }
      }
    }

    const updated = await db.updateShopCredentials(req.shop.shop_domain, {
      paypalClientId, paypalClientSecret, stripeSecretKey, syncPaypal, syncStripe,
    });

    res.json({ ok: true, shop: { ...updated, paypal_client_secret: '***', stripe_secret_key: '***' } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Simple HTML dashboard (Shopify Polaris via CDN)
function renderDashboard(shop) {
  const hasPaypal = !!(shop.paypal_client_id);
  const hasStripe = !!(shop.stripe_secret_key);

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>TrackSync — ${shop.shop_domain}</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="https://unpkg.com/@shopify/polaris@12.0.0/build/esm/styles.css">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f6f6f7; margin: 0; padding: 20px; }
    .card { background: white; border-radius: 8px; padding: 20px; margin-bottom: 16px; box-shadow: 0 1px 3px rgba(0,0,0,.1); }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 12px; font-weight: 600; }
    .badge-success { background: #d4edda; color: #155724; }
    .badge-failed { background: #f8d7da; color: #721c24; }
    .badge-skipped { background: #fff3cd; color: #856404; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th { text-align: left; padding: 8px 12px; background: #f1f1f1; font-weight: 600; }
    td { padding: 8px 12px; border-bottom: 1px solid #eee; }
    .status-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; margin-right: 6px; }
    .dot-ok { background: #28a745; }
    .dot-warn { background: #ffc107; }
    h1 { font-size: 24px; margin: 0 0 20px; }
    h2 { font-size: 18px; margin: 0 0 12px; }
    .flex { display: flex; gap: 16px; flex-wrap: wrap; }
    .stat-box { flex: 1; min-width: 120px; background: #f8f9fa; border-radius: 8px; padding: 16px; text-align: center; }
    .stat-num { font-size: 32px; font-weight: 700; color: #333; }
    .stat-label { font-size: 13px; color: #666; margin-top: 4px; }
    input[type=text], input[type=password] { width: 100%; padding: 8px 12px; border: 1px solid #ccc; border-radius: 6px; font-size: 14px; box-sizing: border-box; margin-bottom: 12px; }
    label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 4px; color: #444; }
    button { background: #008060; color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-weight: 600; font-size: 14px; }
    button:hover { background: #006b4f; }
    .section-title { font-size: 13px; text-transform: uppercase; letter-spacing: .5px; color: #999; font-weight: 600; margin-bottom: 12px; }
  </style>
</head>
<body>
  <h1>🔄 TrackSync</h1>
  <p style="color:#666;margin-top:-12px;margin-bottom:20px;">Automatically sync order tracking to PayPal & Stripe — prevent holds and chargebacks.</p>

  <div class="card">
    <h2>Connection Status</h2>
    <div class="flex">
      <div class="stat-box">
        <div class="stat-num">${hasPaypal ? '✅' : '⚠️'}</div>
        <div class="stat-label">PayPal ${hasPaypal ? 'Connected' : 'Not set'}</div>
      </div>
      <div class="stat-box">
        <div class="stat-num">${hasStripe ? '✅' : '⚠️'}</div>
        <div class="stat-label">Stripe ${hasStripe ? 'Connected' : 'Not set'}</div>
      </div>
    </div>
  </div>

  <div class="card" id="history-card">
    <h2>Recent Syncs</h2>
    <div id="history-table"><p style="color:#999">Loading…</p></div>
  </div>

  <div class="card">
    <h2>⚙️ Settings</h2>
    <p class="section-title">PayPal Credentials</p>
    <label>Client ID</label>
    <input type="text" id="paypalClientId" placeholder="AaBbCc..." value="${shop.paypal_client_id || ''}">
    <label>Client Secret</label>
    <input type="password" id="paypalClientSecret" placeholder="••••••••">

    <p class="section-title" style="margin-top:16px">Stripe Credentials</p>
    <label>Secret Key (sk_live_...)</label>
    <input type="password" id="stripeSecretKey" placeholder="sk_live_...">

    <button onclick="saveSettings()">Save & Verify Credentials</button>
    <span id="save-msg" style="margin-left:12px;font-size:13px;color:#666"></span>
  </div>

  <script>
    const shop = '${shop.shop_domain}';

    async function loadHistory() {
      const resp = await fetch('/api/stats?shop=' + shop);
      const data = await resp.json();
      const rows = (data.history || []).map(r =>
        '<tr>' +
        '<td>' + r.order_name + '</td>' +
        '<td>' + (r.tracking_number || '—') + '</td>' +
        '<td>' + r.processor.toUpperCase() + '</td>' +
        '<td><span class="badge badge-' + r.status + '">' + r.status + '</span></td>' +
        '<td style="color:#999;font-size:12px">' + new Date(r.synced_at).toLocaleString() + '</td>' +
        '</tr>'
      ).join('');
      document.getElementById('history-table').innerHTML = rows.length
        ? '<table><thead><tr><th>Order</th><th>Tracking</th><th>Processor</th><th>Status</th><th>Time</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<p style="color:#999">No syncs yet. Tracking will sync automatically when orders are fulfilled.</p>';
    }

    async function saveSettings() {
      const msg = document.getElementById('save-msg');
      msg.textContent = 'Saving…';
      const body = {
        paypalClientId: document.getElementById('paypalClientId').value || null,
        paypalClientSecret: document.getElementById('paypalClientSecret').value || null,
        stripeSecretKey: document.getElementById('stripeSecretKey').value || null,
        syncPaypal: true,
        syncStripe: true,
      };
      const resp = await fetch('/api/settings?shop=' + shop, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await resp.json();
      if (data.ok) {
        msg.textContent = '✅ Saved & verified!';
        msg.style.color = '#28a745';
      } else {
        msg.textContent = '❌ ' + data.error;
        msg.style.color = '#dc3545';
      }
    }

    loadHistory();
    setInterval(loadHistory, 30000);
  </script>
</body>
</html>`;
}

module.exports = router;
