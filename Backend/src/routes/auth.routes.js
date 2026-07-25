const express = require('express');
const passport = require('passport');
const GitHubStrategy = require('passport-github2').Strategy;
const prisma = require('../models/db');

const router = express.Router();

const backendUrl = process.env.BACKEND_URL || (process.env.RAILWAY_STATIC_URL ? `https://${process.env.RAILWAY_STATIC_URL}` : 'http://localhost:3000');
const frontendUrl = process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173';

passport.use(
  new GitHubStrategy(
    {
      clientID: process.env.GITHUB_CLIENT_ID || 'Ov23liFfRc51qTsaMcM2',
      clientSecret: process.env.GITHUB_CLIENT_SECRET || 'c3d88ea8d2eeadf4c8915b24dbc6ff373a8c761c',
      callbackURL: process.env.GITHUB_CALLBACK_URL || `${backendUrl}/auth/github/callback`
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const githubId = profile.id.toString();
        const username = profile.username || profile.displayName || `user-${githubId}`;
        const name = profile.displayName || profile.username;
        const email = (profile.emails && profile.emails[0]) ? profile.emails[0].value : null;

        // 1. Find existing user by githubId
        let user = await prisma.user.findUnique({
          where: { githubId }
        });

        if (user) {
          // Update existing user with latest info and accessToken
          user = await prisma.user.update({
            where: { id: user.id },
            data: {
              username,
              name,
              email: email || user.email,
              accessToken,
              connectedAt: new Date()
            }
          });
        } else if (email) {
          // 2. Check if a user with this email already exists (e.g., registered via email/pass)
          user = await prisma.user.findUnique({
            where: { email }
          });

          if (user) {
            // Link GitHub account to existing user
            user = await prisma.user.update({
              where: { id: user.id },
              data: {
                githubId,
                username: user.username || username,
                name: user.name || name,
                accessToken,
                connectedAt: new Date()
              }
            });
          }
        }

        // 3. Create new user if no match found by githubId or email
        if (!user) {
          user = await prisma.user.create({
            data: {
              githubId,
              username,
              name,
              email,
              accessToken,
              connectedAt: new Date()
            }
          });
        }

        return done(null, user);
      } catch (err) {
        console.error('Error in GitHub Strategy:', err);
        return done(err, null);
      }
    }
  )
);

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const user = await prisma.user.findUnique({ where: { id } });
    done(null, user);
  } catch (err) {
    done(err, null);
  }
});

// Initiate GitHub OAuth Flow
router.get('/github', (req, res, next) => {
  console.log(`[OAuth] Initiating GitHub OAuth flow redirecting to GitHub...`);
  passport.authenticate('github', { scope: ['user:email', 'repo', 'admin:repo_hook'] })(req, res, next);
});

// GitHub OAuth Callback Endpoint
router.get('/github/callback', (req, res, next) => {
  passport.authenticate('github', (err, user, info) => {
    if (err || !user) {
      console.error('[OAuth Callback Error]:', err || info || 'User authorization failed');
      const redirectTarget = new URL(frontendUrl);
      redirectTarget.searchParams.set('error', 'github_oauth_failed');
      return res.redirect(redirectTarget.toString());
    }
    
    req.logIn(user, (loginErr) => {
      if (loginErr) {
        console.error('[OAuth Session Login Error]:', loginErr);
        return res.redirect(frontendUrl);
      }
      console.log(`[OAuth Success] User @${user.username || user.name} authenticated successfully.`);
      return res.redirect(frontendUrl);
    });
  })(req, res, next);
});

// Get Currently Logged In User Status
router.get('/me', (req, res) => {
  if (req.isAuthenticated && req.isAuthenticated()) {
    const isGithubConnected = !!(req.user && req.user.accessToken);
    const safeUser = {
      ...req.user,
      isGithubConnected
    };
    delete safeUser.accessToken;
    delete safeUser.password;
    return res.json({ authenticated: true, user: safeUser });
  }
  return res.json({ authenticated: false, user: null });
});

// Disconnect GitHub Account (Clear accessToken in DB & session)
router.post('/disconnect-github', async (req, res) => {
  try {
    if (req.user && req.user.id) {
      await prisma.user.update({
        where: { id: req.user.id },
        data: { accessToken: null }
      });
      req.user.accessToken = null;
    }
    // Also clear tokens if explicitly requested for all users
    if (req.body && req.body.clearAll) {
      await prisma.user.updateMany({
        data: { accessToken: null }
      });
    }
    if (req.session) {
      delete req.session.accessToken;
    }
    res.json({ success: true, message: 'GitHub account disconnected successfully' });
  } catch (err) {
    console.error('Error disconnecting GitHub account:', err);
    res.status(500).json({ error: 'Failed to disconnect GitHub account' });
  }
});

// Logout Endpoint
router.post('/logout', (req, res) => {
  req.logout((err) => {
    if (err) return res.status(500).json({ error: 'Failed to logout' });
    req.session.destroy();
    res.json({ status: 'logged out' });
  });
});

module.exports = router;
