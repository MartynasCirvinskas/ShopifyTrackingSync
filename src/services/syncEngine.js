const { db } = require('../db');
const paypalService = require('./paypal');
const stripeService = require('./stripe');

/**
 * Core sync engine — called when a fulfillment webhook fires.
 * Extracts tracking info and pushes to PayPal and/or Stripe.
 */
async function syncFulfillment(shopDomain, order, fulfillment) {
  const shop = await db.getShop(shopDomain);
  if (!shop) {
    console.log(`[sync] Shop not found or inactive: ${shopDomain}`);
    return;
  }

  const trackingNumber = fulfillment.tracking_number;
  const carrier = fulfillment.tracking_company;

  if (!trackingNumber) {
    console.log(`[sync] Order ${order.name}: no tracking number, skipping`);
    return;
  }

  console.log(`[sync] ${shopDomain} / ${order.name} — ${trackingNumber} via ${carrier}`);

  const results = [];

  // --- PayPal sync ---
  if (shop.sync_paypal && shop.paypal_client_id && shop.paypal_client_secret) {
    try {
      // Try to find PayPal transaction for this order
      const accessToken = await paypalService.getAccessToken(
        shop.paypal_client_id, shop.paypal_client_secret
      );

      // First check if the order has a PayPal transaction in its gateway data
      const paypalTxId = order.payment_details?.payment_id ||
        extractPaypalTxFromOrder(order);

      if (paypalTxId) {
        await paypalService.addTracking({
          clientId: shop.paypal_client_id,
          clientSecret: shop.paypal_client_secret,
          transactionId: paypalTxId,
          trackingNumber,
          carrier,
        });

        await db.logSync({
          shopDomain,
          orderId: order.id,
          orderName: order.name,
          trackingNumber,
          carrier,
          processor: 'paypal',
          processorTransactionId: paypalTxId,
          status: 'success',
        });

        results.push({ processor: 'paypal', status: 'success' });
        console.log(`[sync] ✅ PayPal synced for ${order.name}`);
      } else {
        await db.logSync({
          shopDomain, orderId: order.id, orderName: order.name,
          trackingNumber, carrier, processor: 'paypal',
          status: 'skipped', errorMessage: 'No PayPal transaction found for order',
        });
        results.push({ processor: 'paypal', status: 'skipped' });
      }
    } catch (err) {
      console.error(`[sync] ❌ PayPal error for ${order.name}:`, err.message);
      await db.logSync({
        shopDomain, orderId: order.id, orderName: order.name,
        trackingNumber, carrier, processor: 'paypal',
        status: 'failed', errorMessage: err.message,
      });
      results.push({ processor: 'paypal', status: 'failed', error: err.message });
    }
  }

  // --- Stripe sync ---
  if (shop.sync_stripe && shop.stripe_secret_key) {
    try {
      const chargeId = extractStripeChargeFromOrder(order);

      if (chargeId) {
        await stripeService.updateChargeShipping({
          stripeSecretKey: shop.stripe_secret_key,
          chargeId,
          trackingNumber,
          carrier,
          customerName: order.shipping_address?.name,
          address: order.shipping_address,
        });

        await db.logSync({
          shopDomain, orderId: order.id, orderName: order.name,
          trackingNumber, carrier, processor: 'stripe',
          processorTransactionId: chargeId, status: 'success',
        });

        results.push({ processor: 'stripe', status: 'success' });
        console.log(`[sync] ✅ Stripe synced for ${order.name}`);
      } else {
        await db.logSync({
          shopDomain, orderId: order.id, orderName: order.name,
          trackingNumber, carrier, processor: 'stripe',
          status: 'skipped', errorMessage: 'No Stripe charge ID found for order',
        });
        results.push({ processor: 'stripe', status: 'skipped' });
      }
    } catch (err) {
      console.error(`[sync] ❌ Stripe error for ${order.name}:`, err.message);
      await db.logSync({
        shopDomain, orderId: order.id, orderName: order.name,
        trackingNumber, carrier, processor: 'stripe',
        status: 'failed', errorMessage: err.message,
      });
      results.push({ processor: 'stripe', status: 'failed', error: err.message });
    }
  }

  return results;
}

// Extract PayPal transaction ID from Shopify order payment data
function extractPaypalTxFromOrder(order) {
  // Shopify stores PayPal capture IDs in payment_gateway_names + payment_details
  if (order.payment_gateway_names?.some(g => g.toLowerCase().includes('paypal'))) {
    // Often stored in order attributes or note_attributes by checkout
    const noteAttr = order.note_attributes?.find(a =>
      a.name?.toLowerCase().includes('paypal') || a.name?.toLowerCase().includes('transaction')
    );
    if (noteAttr) return noteAttr.value;
  }
  return null;
}

// Extract Stripe charge ID from Shopify order
function extractStripeChargeFromOrder(order) {
  if (order.payment_gateway_names?.some(g =>
    g.toLowerCase().includes('stripe') || g.toLowerCase() === 'shopify_payments'
  )) {
    // Stripe/Shopify Payments charge IDs sometimes stored in attributes
    const attr = order.note_attributes?.find(a =>
      a.name?.toLowerCase().includes('stripe') || a.name?.toLowerCase().includes('charge')
    );
    if (attr) return attr.value;

    // Shopify Payments stores payment_id as ch_xxx or pi_xxx
    if (order.payment_details?.payment_id?.startsWith('ch_') ||
        order.payment_details?.payment_id?.startsWith('pi_')) {
      return order.payment_details.payment_id;
    }
  }
  return null;
}

module.exports = { syncFulfillment };
