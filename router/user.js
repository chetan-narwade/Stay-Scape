const express        = require('express');
const router         = express.Router();
const passport       = require('passport');
const wrapAsync      = require('../utils/wrapAsync');
const userController = require("../controllers/user");
const { saveRedirectUrl } = require("../middleware");

const googleEnabled = Boolean(
  process.env.GOOGLE_CLIENT_ID &&
  process.env.GOOGLE_CLIENT_SECRET &&
  (process.env.GOOGLE_CALLBACK_URL || process.env.BASE_URL)
);

// ── Local auth ─────────────────────────────────────────────
router.get('/login',   userController.renderLogin);
router.get('/signup',  userController.renderSignup);
router.post('/logout', userController.logout);
router.get('/forgot-password', userController.renderForgotPassword);
router.post('/forgot-password', wrapAsync(userController.sendPasswordResetOTP));
router.post('/verify-reset-otp', wrapAsync(userController.verifyPasswordResetOTP));
router.post('/reset-password', wrapAsync(userController.resetPassword));

if (googleEnabled) {
  router.get('/auth/google', passport.authenticate('google', { scope: ['email', 'profile'] }));
  router.get('/auth/google/callback',
    passport.authenticate('google', {
      failureRedirect: '/login',
      failureFlash: true
    }),
    userController.googleLogin
  );
}

router.post('/signup', wrapAsync(userController.signup));
router.post('/login',
  saveRedirectUrl,
  passport.authenticate('local', {
    failureRedirect: '/login',
    failureFlash:    true
  }),
  userController.login
);

module.exports = router;