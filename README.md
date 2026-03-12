# 🔄 TrackSync — Shopify PayPal & Stripe Tracking Sync

> Automatically push order tracking numbers to PayPal and Stripe when orders are fulfilled — prevent account holds, reserves, and chargebacks.

## The Problem

PayPal randomly freezes/holds funds when they can't confirm shipment. Stripe can flag disputes when tracking isn't attached. Merchants lose money and time fighting these.

**TrackSync fixes it automatically** — the moment Shopify marks an order as fulfilled with a tracking number, it syncs to PayPal and Stripe.

## How It Works

1. Merchant installs the app from Shopify App Store
2. Enters PayPal Client ID/Secret + Stripe Secret Key in the dashboard
3. That's it — every fulfilled order automatically syncs tracking to both processors

## Setup

### Prerequisites
- Node.js 18+
- PostgreSQL database
- Shopify Partner account + app created

### Install
```bash
git clone https://github.com/MartynasCirvinskas/ShopifyTrackingSync
cd ShopifyTrackingSync
npm install
cp .env.example .env
# Fill in .env with your Shopify App credentials
```

### Database setup
```bash
npm run setup-db
```

### Run locally
```bash
npm run dev
```

### Deploy to Fly.io
```bash
fly launch
fly secrets set SHOPIFY_API_KEY=xxx SHOPIFY_API_SECRET=xxx DATABASE_URL=xxx HOST=https://your-app.fly.dev
fly deploy
```

## Shopify App Setup

1. Go to [Shopify Partners](https://partners.shopify.com) → Apps → Create app
2. Set App URL: `https://your-app.fly.dev`
3. Set Allowed redirect URLs: `https://your-app.fly.dev/auth/callback`
4. Copy API key + secret to `.env`
5. Create webhooks in Shopify Partners:
   - `orders/fulfilled` → `https://your-app.fly.dev/webhooks/fulfillment`
   - `app/uninstalled` → `https://your-app.fly.dev/webhooks/uninstall`

## Monetization

| Plan | Price | Features |
|------|-------|---------|
| Free | $0 | Up to 50 syncs/month |
| Starter | $9/mo | Unlimited syncs, 1 PayPal + 1 Stripe |
| Pro | $19/mo | Multiple accounts, priority support |

Use [Shopify Billing API](https://shopify.dev/docs/api/admin-rest/2024-01/resources/recurringapplicationcharge) to charge subscriptions.

## Tech Stack

- **Backend:** Node.js + Express
- **Database:** PostgreSQL
- **Hosting:** Fly.io (Amsterdam region)
- **APIs:** PayPal Trackers Batch API, Stripe Charges API

## Revenue Potential

At 400 paying merchants × $9/mo = **$3,600/mo**. Shopify takes 20% → **$2,880/mo net**.

## License

MIT
