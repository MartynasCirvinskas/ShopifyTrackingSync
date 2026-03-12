const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { syncFulfillment } = require('../services/syncEngine');

// Verify Shopify webhook signature
function verifyWebhook(req) {
  const hmac = req.headers['x-shopify-hmac-sha256'];
  const secret = process.env.SHOPIFY_API_SECRET;
  if (!hmac || !secret) return false;

  const digest = crypto
    .createHmac('sha256', secret)
    .update(req.rawBody || '')
    .digest('base64');

  return crypto.timingSafeEqual(Buffer.from(digest), Buffer.from(hmac));
}

// POST /webhooks/fulfillment — fires when an order is fulfilled
router.post('/fulfillment', express.raw({ type: 'application/json' }), async (req, res) => {
  // Verify signature
  if (!verifyWebhook(req)) {
    console.warn('Webhook HMAC mismatch');
    return res.status(401).send('Unauthorized');
  }

  const shopDomain = req.headers['x-shopify-shop-domain'];
  let payload;

  try {
    payload = JSON.parse(req.body.toString());
  } catch {
    return res.status(400).send('Invalid JSON');
  }

  // Respond to Shopify immediately (must respond within 5s)
  res.status(200).send('ok');

  // Process async so we don't timeout
  setImmediate(async () => {
    try {
      // Shopify sends the Order object in fulfillment webhooks
      // The fulfillment is nested in the order
      const fulfillments = payload.fulfillments || [];
      for (const fulfillment of fulfillments) {
        if (fulfillment.status === 'success' && fulfillment.tracking_number) {
          await syncFulfillment(shopDomain, payload, fulfillment);
        }
      }
    } catch (err) {
      console.error(`[webhook] Error processing fulfillment for ${shopDomain}:`, err.message);
    }
  });
});

// POST /webhooks/uninstall — clean up when merchant uninstalls
router.post('/uninstall', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!verifyWebhook(req)) return res.status(401).send('Unauthorized');

  const shopDomain = req.headers['x-shopify-shop-domain'];
  res.status(200).send('ok');

  setImmediate(async () => {
    try {
      const { db } = require('../db');
      await db.deactivateShop(shopDomain);
      console.log(`🗑 Uninstalled: ${shopDomain}`);
    } catch (err) {
      console.error(`Error deactivating shop ${shopDomain}:`, err.message);
    }
  });
});

module.exports = router;
