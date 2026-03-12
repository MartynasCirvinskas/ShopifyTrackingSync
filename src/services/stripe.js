const axios = require('axios');

/**
 * Stripe shipping tracking is attached to the PaymentIntent or Charge.
 * We update the charge's shipping field with tracking details.
 *
 * Alternatively, for Stripe Radar dispute prevention, we add metadata
 * with carrier + tracking so Stripe counts it as "shipped" evidence.
 */

async function findStripeChargeForOrder(order, stripeSecretKey) {
  // Search Stripe charges by order metadata or amount
  try {
    const resp = await axios.get('https://api.stripe.com/v1/charges', {
      auth: { username: stripeSecretKey, password: '' },
      params: {
        limit: 20,
        // If order has Stripe payment intent ID in gateway_names or note_attributes, use it
      },
    });

    const charges = resp.data.data || [];
    const orderAmount = Math.round(parseFloat(order.total_price) * 100); // cents

    // Match by amount and created_at window
    const orderTime = new Date(order.created_at).getTime() / 1000;
    const match = charges.find(c => {
      const timeDiff = Math.abs(c.created - orderTime);
      return c.amount === orderAmount && timeDiff < 86400; // within 24h
    });

    return match?.id || null;
  } catch {
    return null;
  }
}

/**
 * Update a Stripe charge with shipping/tracking info.
 * This helps with dispute resolution — Stripe sees it as delivered.
 */
async function updateChargeShipping({ stripeSecretKey, chargeId, trackingNumber, carrier, customerName, address }) {
  const params = new URLSearchParams();

  if (trackingNumber) {
    params.append('shipping[tracking_number]', trackingNumber);
    params.append('shipping[carrier]', carrier || 'Unknown');
  }
  if (customerName) params.append('shipping[name]', customerName);
  if (address?.address1) params.append('shipping[address][line1]', address.address1);
  if (address?.address2) params.append('shipping[address][line2]', address.address2 || '');
  if (address?.city) params.append('shipping[address][city]', address.city);
  if (address?.province_code) params.append('shipping[address][state]', address.province_code);
  if (address?.zip) params.append('shipping[address][postal_code]', address.zip);
  if (address?.country_code) params.append('shipping[address][country]', address.country_code);

  // Also add to metadata for easy searching
  params.append('metadata[tracking_number]', trackingNumber || '');
  params.append('metadata[carrier]', carrier || '');
  params.append('metadata[tracking_synced_at]', new Date().toISOString());

  const resp = await axios.post(
    `https://api.stripe.com/v1/charges/${chargeId}`,
    params.toString(),
    {
      auth: { username: stripeSecretKey, password: '' },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }
  );

  return resp.data;
}

/**
 * Update a PaymentIntent with shipping metadata (alternative path).
 */
async function updatePaymentIntentMetadata({ stripeSecretKey, paymentIntentId, trackingNumber, carrier }) {
  const params = new URLSearchParams();
  params.append('metadata[tracking_number]', trackingNumber);
  params.append('metadata[carrier]', carrier || '');
  params.append('metadata[shipped_at]', new Date().toISOString());

  const resp = await axios.post(
    `https://api.stripe.com/v1/payment_intents/${paymentIntentId}`,
    params.toString(),
    {
      auth: { username: stripeSecretKey, password: '' },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }
  );

  return resp.data;
}

module.exports = { findStripeChargeForOrder, updateChargeShipping, updatePaymentIntentMetadata };
