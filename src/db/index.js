const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Shop operations
const db = {
  async getShop(shopDomain) {
    const { rows } = await pool.query(
      'SELECT * FROM shops WHERE shop_domain = $1 AND active = true',
      [shopDomain]
    );
    return rows[0] || null;
  },

  async upsertShop(shopDomain, accessToken) {
    const { rows } = await pool.query(`
      INSERT INTO shops (shop_domain, access_token)
      VALUES ($1, $2)
      ON CONFLICT (shop_domain) DO UPDATE SET
        access_token = EXCLUDED.access_token,
        active = true,
        uninstalled_at = NULL
      RETURNING *
    `, [shopDomain, accessToken]);
    return rows[0];
  },

  async updateShopCredentials(shopDomain, { paypalClientId, paypalClientSecret, stripeSecretKey, syncPaypal, syncStripe }) {
    const { rows } = await pool.query(`
      UPDATE shops SET
        paypal_client_id = COALESCE($2, paypal_client_id),
        paypal_client_secret = COALESCE($3, paypal_client_secret),
        stripe_secret_key = COALESCE($4, stripe_secret_key),
        sync_paypal = COALESCE($5, sync_paypal),
        sync_stripe = COALESCE($6, sync_stripe)
      WHERE shop_domain = $1
      RETURNING *
    `, [shopDomain, paypalClientId, paypalClientSecret, stripeSecretKey, syncPaypal, syncStripe]);
    return rows[0];
  },

  async deactivateShop(shopDomain) {
    await pool.query(`
      UPDATE shops SET active = false, uninstalled_at = NOW()
      WHERE shop_domain = $1
    `, [shopDomain]);
  },

  async logSync({ shopDomain, orderId, orderName, trackingNumber, carrier, processor, processorTransactionId, status, errorMessage }) {
    await pool.query(`
      INSERT INTO sync_log
        (shop_domain, order_id, order_name, tracking_number, carrier, processor, processor_transaction_id, status, error_message)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    `, [shopDomain, orderId, orderName, trackingNumber, carrier, processor, processorTransactionId, status, errorMessage]);
  },

  async getSyncHistory(shopDomain, limit = 50) {
    const { rows } = await pool.query(`
      SELECT * FROM sync_log
      WHERE shop_domain = $1
      ORDER BY synced_at DESC
      LIMIT $2
    `, [shopDomain, limit]);
    return rows;
  },

  async getSyncStats(shopDomain) {
    const { rows } = await pool.query(`
      SELECT
        processor,
        status,
        COUNT(*) as count
      FROM sync_log
      WHERE shop_domain = $1 AND synced_at > NOW() - INTERVAL '30 days'
      GROUP BY processor, status
    `, [shopDomain]);
    return rows;
  },
};

module.exports = { db, pool };
