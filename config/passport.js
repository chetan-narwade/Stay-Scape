const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const crypto = require('crypto');
const User     = require('../models/user');

// passport-local-mongoose provides a ready-made local strategy
// configured to use 'email' as the username field (set in the schema plugin options)
passport.use(User.createStrategy());

// ── Serialize / Deserialize ────────────────────────────────
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

const callbackURL = process.env.GOOGLE_CALLBACK_URL ||
    (process.env.BASE_URL ? `${process.env.BASE_URL.replace(/\/$/, '')}/auth/google/callback` : null);

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && callbackURL) {
    passport.use(new GoogleStrategy({
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL
    }, async (accessToken, refreshToken, profile, done) => {
        try {
            const googleId = profile.id;
            const email = profile.emails && profile.emails[0] &&
                profile.emails[0].value.toLowerCase();
            const emailVerified = profile.emails && profile.emails[0] &&
                profile.emails[0].verified;
            if (!email || emailVerified === false) {
                return done(null, false, { message: "Google did not provide a verified email." });
            }

            let user = await User.findOne({
                $or: [{ googleId }, { email }]
            });
            if (user) {
                if (!user.googleId) {
                    user.googleId = googleId;
                    await user.save();
                }
                return done(null, user);
            }

            const username = (profile.displayName || email.split("@")[0]).trim().slice(0, 40);
            user = await User.register(new User({
                email,
                username,
                googleId
            }), crypto.randomBytes(32).toString("hex"));
            return done(null, user);
        } catch (error) {
            return done(error);
        }
    }));
}

module.exports = passport;