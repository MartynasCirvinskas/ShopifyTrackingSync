const axios = require('axios');

const PAYPAL_BASE = 'https://api-m.paypal.com';
const PAYPAL_SANDBOX = 'https://api-m.sandbox.paypal.com';

// Maps common carrier names to PayPal's carrier codes
const CARRIER_MAP = {
  'ups': 'UPS',
  'usps': 'USPS',
  'fedex': 'FEDEX',
  'dhl': 'DHL',
  'dhl_express': 'DHL',
  'canada_post': 'CANADA_POST',
  'royal_mail': 'ROYAL_MAIL',
  'australia_post': 'AUSTRALIA_POST',
  'dpd': 'DPD',
  'gls': 'GLS',
  'hermes': 'HERMES_UK',
  'evri': 'HERMES_UK',
  'dpd_local': 'DPD_LOCAL_UK',
  'parcelforce': 'PARCELFORCE',
  'tnt': 'TNT',
  'amazon_logistics_us': 'AMAZON',
  'other': 'OTHER',
};

function normalizeCarrier(carrier) {
  if (!carrier) return 'OTHER';
  return CARRIER_MAP[carrier.toLowerCase().replace(/\s/g, '_')] || 'OTHER';
}

async function getAccessToken(clientId, clientSecret, sandbox = false) {
  const base = sandbox ? PAYPAL_SANDBOX : PAYPAL_BASE;
  const resp = await axios.post(
    `${base}/v1/oauth2/token`,
    'grant_type=client_credentials',
    {
      auth: { username: clientId, password: clientSecret },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }
  );
  return resp.data.access_token;
}

/**
 * Find the PayPal transaction ID for an order by searching recent transactions.
 * In production, merchants should link their PayPal account and we can look up
 * by Shopify order reference or capture ID stored at checkout.
 */
async function findTransactionForOrder(order, accessToken, sandbox = false) {
  const base = sandbox ? PAYPAL_SANDBOX : PAYPAL_BASE;

  // Try to extract PayPal capture ID from order payment gateway data
  const paypalGatewayTx = order.payment_gateway_names?.find(g =>
    g.toLowerCase().includes('paypal')
  );

  if (!paypalGatewayTx) return null;

  // Search transactions by invoice ID (Shopify order name maps to PayPal invoice)
  try {
    const resp = await axios.get(`${base}/v1/reporting/transactions`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: {
        start_date: new Date(order.created_at).toISOString(),
        end_date: new Date(Date.now() + 86400000).toISOString(),
        fields: 'transaction_info',
        page_size: 100,
      },
    });

    const txns = resp.data.transaction_details || [];
    // Match by amount and approximate date
    const orderAmount = parseFloat(order.total_price);
    const match = txns.find(tx => {
      const txAmount = Math.abs(parseFloat(tx.transaction_info.transaction_amount?.value || 0));
      return Math.abs(txAmount - orderAmount) < 0.01;
    });

    return match?.transaction_info?.transaction_id || null;
  } catch {
    return null;
  }
}

/**
 * Add tracking info to a PayPal transaction.
 * transactionId: PayPal capture/transaction ID
 */
async function addTracking({ clientId, clientSecret, transactionId, trackingNumber, carrier, sandbox = false }) {
  const base = sandbox ? PAYPAL_SANDBOX : PAYPAL_BASE;
  const accessToken = await getAccessToken(clientId, clientSecret, sandbox);

  const payload = {
    trackers: [{
      transaction_id: transactionId,
      tracking_number: trackingNumber,
      status: 'SHIPPED',
      carrier: normalizeCarrier(carrier),
    }],
  };

  const resp = await axios.post(
    `${base}/v1/shipping/trackers-batch`,
    payload,
    { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } }
  );

  const result = resp.data?.tracker_identifiers?.[0];
  if (result?.errors?.length > 0) {
    throw new Error(result.errors.map(e => e.message).join(', '));
  }

  return result;
}

module.exports = { addTracking, findTransactionForOrder, getAccessToken, normalizeCarrier };
