const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Shops table — installed merchants
    await client.query(`
      CREATE TABLE IF NOT EXISTS shops (
        id SERIAL PRIMARY KEY,
        shop_domain VARCHAR(255) UNIQUE NOT NULL,
        access_token TEXT NOT NULL,
        plan VARCHAR(50) DEFAULT 'free',
        paypal_client_id TEXT,
        paypal_client_secret TEXT,
        stripe_secret_key TEXT,
        sync_paypal BOOLEAN DEFAULT true,
        sync_stripe BOOLEAN DEFAULT true,
        installed_at TIMESTAMPTZ DEFAULT NOW(),
        uninstalled_at TIMESTAMPTZ,
        active BOOLEAN DEFAULT true
      );
    `);

    // Sync log — every sync attempt
    await client.query(`
      CREATE TABLE IF NOT EXISTS sync_log (
        id SERIAL PRIMARY KEY,
        shop_domain VARCHAR(255) NOT NULL,
        order_id BIGINT NOT NULL,
        order_name VARCHAR(50),
        tracking_number VARCHAR(255),
        carrier VARCHAR(100),
        processor VARCHAR(20) NOT NULL,  -- 'paypal' | 'stripe'
        processor_transaction_id VARCHAR(255),
        status VARCHAR(30) NOT NULL,     -- 'success' | 'failed' | 'skipped'
        error_message TEXT,
        synced_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Index for quick lookups
    await client.query(`
      CREATE INDEX IF NOT EXISTS sync_log_shop_idx ON sync_log(shop_domain);
      CREATE INDEX IF NOT EXISTS sync_log_order_idx ON sync_log(order_id);
    `);

    await client.query('COMMIT');
    console.log('✅ Migration complete');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();
