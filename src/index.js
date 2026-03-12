require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');

const authRouter = require('./routes/auth');
const webhooksRouter = require('./routes/webhooks');
const dashboardRouter = require('./routes/dashboard');

const app = express();
const PORT = process.env.PORT || 3000;

// Raw body for webhook HMAC verification
app.use((req, res, next) => {
  if (req.path.startsWith('/webhooks')) {
    let data = '';
    req.on('data', chunk => { data += chunk; });
    req.on('end', () => {
      req.rawBody = data;
      next();
    });
  } else {
    next();
  }
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Health check
app.get('/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

// Routes
app.use('/auth', authRouter);
app.use('/webhooks', webhooksRouter);
app.use('/', dashboardRouter);

// Error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`🚀 TrackSync running on port ${PORT}`);
  console.log(`   App URL: ${process.env.HOST || 'http://localhost:' + PORT}`);
});
