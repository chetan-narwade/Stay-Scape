const mongoose = require("mongoose");

const passwordResetTokenSchema = new mongoose.Schema({
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },
    otpHash: {
        type: String,
        required: true
    },
    expiresAt: {
        type: Date,
        required: true,
        expires: 0
    },
    sentAt: {
        type: Date,
        required: true
    },
    verifiedAt: Date,
    attempts: {
        type: Number,
        default: 0
    }
});

module.exports = mongoose.model("PasswordResetToken", passwordResetTokenSchema);
