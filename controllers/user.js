const User = require('../models/user');
const PasswordResetToken = require('../models/passwordResetToken');
const { sendOTP, isConfigured } = require('../utils/mailer');
const { generateOTP } = require('../utils/otp');
const crypto = require('crypto');

const normalizeEmail = email => typeof email === 'string' ? email.trim().toLowerCase() : '';
const otpDigest = otp => crypto
  .createHmac('sha256', process.env.SESSION_SECRET)
  .update(otp)
  .digest('hex');
const validOtp = (providedOtp, savedHash) => {
  if (typeof providedOtp !== 'string' || !/^\d{6}$/.test(providedOtp)) return false;
  const providedHash = Buffer.from(otpDigest(providedOtp), 'hex');
  const expectedHash = Buffer.from(savedHash, 'hex');
  return providedHash.length === expectedHash.length &&
    crypto.timingSafeEqual(providedHash, expectedHash);
};

// ─────────────────────────────────────────────────────────
//  RENDER
// ─────────────────────────────────────────────────────────
module.exports.renderLogin  = (req, res) => res.render('users/login');
module.exports.renderSignup = (req, res) => res.render('users/signup');
module.exports.renderForgotPassword = (req, res) => res.render('users/forgot-password');

// ─────────────────────────────────────────────────────────
//  PASSWORD STRENGTH VALIDATOR
// ─────────────────────────────────────────────────────────
function validatePassword(password) {
  if (!password || password.length < 8)
    return 'Password must be at least 8 characters.';
  if (!/[A-Z]/.test(password))
    return 'Password must contain at least one uppercase letter.';
  if (!/[0-9]/.test(password))
    return 'Password must contain at least one number.';
  if (!/[^A-Za-z0-9]/.test(password))
    return 'Password must contain at least one special character.';
  return null;
}

// ─────────────────────────────────────────────────────────
//  SIGNUP (auto-login after account creation)
// ─────────────────────────────────────────────────────────
module.exports.signup = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const { password } = req.body;

    if (!email || !username || !password) {
      req.flash('error', 'All fields are required.');
      return res.redirect('/signup');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        username.length < 3 || username.length > 30) {
      req.flash('error', 'Enter a valid email address and a username between 3 and 30 characters.');
      return res.redirect('/signup');
    }

    const pwdError = validatePassword(password);
    if (pwdError) {
      req.flash('error', pwdError);
      return res.redirect('/signup');
    }

    const existingUser = await User.findOne({ $or: [{ email }, { username }] });
    if (existingUser) {
      req.flash('error', 'An account with that email or username already exists.');
      return res.redirect('/signup');
    }

    const newUser = new User({ email, username });

    const registeredUser = await User.register(newUser, password);

    req.login(registeredUser, (err) => {
      if (err) {
        return next(err);
      }
      req.flash('success', 'Welcome to StayScape!');
      return res.redirect('/listings');
    });

  } catch (err) {
    if (err.code === 11000) {
      req.flash('error', 'An account with that email or username already exists.');
      return res.redirect('/signup');
    }
    return next(err);
  }
};

// ─────────────────────────────────────────────────────────
//  LOGIN
// ─────────────────────────────────────────────────────────
module.exports.login = (req, res) => {
  req.flash('success', `Welcome back, ${req.user.username || req.user.email}!`);
  const redirectUrl = res.locals.redirectUrl || '/listings';
  delete req.session.redirectUrl;
  res.redirect(redirectUrl);
};

// ─────────────────────────────────────────────────────────
//  LOGOUT
// ─────────────────────────────────────────────────────────
module.exports.logout = (req, res, next) => {
  req.logout(err => {
    if (err) {
      return next(err);
    }
    req.flash('success', 'Logged out successfully');
    res.redirect('/listings');
  });
};

module.exports.googleLogin = (req, res) => {
  req.flash('success', 'Signed in with Google.');
  res.redirect('/listings');
};

module.exports.sendPasswordResetOTP = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
  }
  if (!isConfigured()) {
    return res.status(503).json({ success: false, message: 'Password reset is temporarily unavailable.' });
  }

  const user = await User.findOne({ email }).select('_id');
  if (!user) {
    return res.json({ success: true, message: 'If that account exists, a verification code has been sent.' });
  }

  const now = new Date();
  const existing = await PasswordResetToken.findOne({ email });
  if (existing && now - existing.sentAt < 60_000) {
    return res.json({ success: true, message: 'If that account exists, a verification code has been sent.' });
  }

  const otp = generateOTP();
  await PasswordResetToken.findOneAndUpdate(
    { email },
    {
      $set: {
        otpHash: otpDigest(otp),
        expiresAt: new Date(now.getTime() + 10 * 60_000),
        sentAt: now,
        attempts: 0
      },
      $unset: { verifiedAt: 1 }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  try {
    await sendOTP(email, otp);
  } catch (error) {
    await PasswordResetToken.deleteOne({ email });
    return res.status(503).json({
      success: false,
      message: 'Password reset is temporarily unavailable. Please try again later.'
    });
  }
  return res.json({ success: true, message: 'If that account exists, a verification code has been sent.' });
};

module.exports.verifyPasswordResetOTP = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const token = await PasswordResetToken.findOne({ email });
  if (!token || token.expiresAt <= new Date() || token.attempts >= 5 ||
      !validOtp(req.body.otp, token.otpHash)) {
    if (token) {
      token.attempts += 1;
      if (token.attempts >= 5) await token.deleteOne();
      else await token.save();
    }
    return res.status(400).json({ success: false, message: 'The verification code is invalid or expired.' });
  }
  token.verifiedAt = new Date();
  await token.save();
  return res.json({ success: true, message: 'Verification code accepted.' });
};

module.exports.resetPassword = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const { password, otp } = req.body;
  const token = await PasswordResetToken.findOne({ email });
  if (!token || !token.verifiedAt || token.expiresAt <= new Date() ||
      !validOtp(otp, token.otpHash)) {
    return res.status(400).json({ success: false, message: 'Verify a current code before resetting your password.' });
  }
  const passwordError = validatePassword(password);
  if (passwordError) {
    return res.status(400).json({ success: false, message: passwordError });
  }
  const user = await User.findOne({ email });
  if (!user) {
    await token.deleteOne();
    return res.status(400).json({ success: false, message: 'The verification code is invalid or expired.' });
  }
  await new Promise((resolve, reject) => {
    user.setPassword(password, error => error ? reject(error) : resolve());
  });
  await token.deleteOne();
  return res.json({ success: true });
};