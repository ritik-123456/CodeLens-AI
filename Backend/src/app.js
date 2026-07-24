const express = require('express');
const cors = require('cors');
const session = require('express-session');
const passport = require('passport');

const aiRoutes = require('./routes/ai.routes');
const userRoutes = require('./routes/user.route');
const authRoutes = require('./routes/auth.routes');
const githubRoutes = require('./routes/github.routes');

const app = express();

const frontendUrl = process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173';
const isProduction = process.env.NODE_ENV === 'production';

if (isProduction) {
  app.set('trust proxy', 1);
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (
        origin === frontendUrl ||
        origin.includes('localhost') ||
        origin.includes('vercel.app') ||
        origin.includes('onrender.com')
      ) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    credentials: true
  })
);

// Capture raw body for GitHub Webhook signature verification & support large payloads (up to 50MB)
app.use(
  express.json({
    limit: '50mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    }
  })
);

app.use(express.urlencoded({ limit: '50mb', extended: true }));

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'codelens-secret-key-12345',
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: isProduction,
      sameSite: isProduction ? 'none' : 'lax',
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000
    }
  })
);

app.use(passport.initialize());
app.use(passport.session());

app.get('/', (req, res) => {
  res.send('CodeLens AI Reviewer API Server Running');
});

app.use('/auth', authRoutes);
app.use('/api/github', githubRoutes);
app.use('/ai', aiRoutes);
app.use('/users', userRoutes);

module.exports = app;