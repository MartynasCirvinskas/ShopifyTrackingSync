const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const axios = require('axios');
const { db } = require('../db');

const { SHOPIFY_API_KEY, SHOPIFY_API_SECRET, SHOPIFY_SCOPES, HOST } = process.env;

// Step 1: Start OAuth — merchant clicks "Install" in App Store
router.get('/install', (req, res) => {
  const { shop } = req.query;
  if (!shop) return res.status(400).send('Missing shop parameter');

  const state = crypto.randomBytes(16).toString('hex');
  const redirectUri = `${HOST}/auth/callback`;
  const scopes = SHOPIFY_SCOPES || 'read_orders,write_orders';

  const authUrl = `https://${shop}/admin/oauth/authorize` +
    `?client_id=${SHOPIFY_API_KEY}` +
    `&scope=${scopes}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${state}`;

  // Store state in cookie for CSRF check
  res.cookie('shopify_state', state, { httpOnly: true, secure: true });
  res.redirect(authUrl);
});

// Step 2: OAuth callback — Shopify redirects here with code
router.get('/callback', async (req, res) => {
  const { shop, code, state, hmac } = req.query;

  // CSRF check
  const savedState = req.cookies?.shopify_state;
  if (state !== savedState) {
    return res.status(403).send('State mismatch — possible CSRF');
  }

  // HMAC validation
  const params = Object.entries(req.query)
    .filter(([k]) => k !== 'hmac')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  const digest = crypto.createHmac('sha256', SHOPIFY_API_SECRET).update(params).digest('hex');
  if (digest !== hmac) return res.status(403).send('HMAC validation failed');

  try {
    // Exchange code for access token
    const tokenResp = await axios.post(
      `https://${shop}/admin/oauth/access_token`,
      { client_id: SHOPIFY_API_KEY, client_secret: SHOPIFY_API_SECRET, code }
    );
    const { access_token } = tokenResp.data;

    // Save shop to DB
    await db.upsertShop(shop, access_token);

    // Register fulfillment webhook
    await registerWebhook(shop, access_token);

    console.log(`✅ Installed: ${shop}`);
    res.redirect(`${HOST}/dashboard?shop=${shop}`);
  } catch (err) {
    console.error('Auth callback error:', err.message);
    res.status(500).send('Installation failed. Please try again.');
  }
});

async function registerWebhook(shop, accessToken) {
  try {
    await axios.post(
      `https://${shop}/admin/api/2024-01/webhooks.json`,
      {
        webhook: {
          topic: 'orders/fulfilled',
          address: `${HOST}/webhooks/fulfillment`,
          format: 'json',
        },
      },
      { headers: { 'X-Shopify-Access-Token': accessToken } }
    );
    console.log(`📡 Webhook registered for ${shop}`);
  } catch (err) {
    // 422 = already exists, that's fine
    if (err.response?.status !== 422) {
      console.warn(`Webhook registration warning for ${shop}:`, err.message);
    }
  }
}

module.exports = router;
