const mongoose  = require("mongoose");
const Listing   = require("../models/listing");
const Booking   = require("../models/booking");
const Review    = require("../models/review");
const User      = require("../models/user");
const wrapAsync = require("../utils/wrapAsync");

// ─────────────────────────────────────────────────────────
//  HELPER — fetch all profile data
// ─────────────────────────────────────────────────────────
async function getProfileData(userId) {
    const [userListings, userBookings, userReviews] = await Promise.all([
        Listing.find({ owner: userId }).lean(),
        Booking.find({ owner: userId })
            .populate('listing', 'title location country')
            .sort({ startDate: -1 })
            .lean(),
        Review.find({ author: userId })
            .populate({ path: 'listing', select: 'title _id', strictPopulate: false })
            .sort({ createdAt: -1 })
            .lean()
    ]);
    return { userListings, userBookings, userReviews };
}

// ─────────────────────────────────────────────────────────
//  HELPER — render profile with all data
// ─────────────────────────────────────────────────────────
async function renderProfilePage(req, res) {
    const { userListings, userBookings, userReviews } = await getProfileData(req.user._id);
    return res.render('menu/profile.ejs', {
        totalListings: userListings.length,
        totalBookings: userBookings.length,
        totalReviews:  userReviews.length,
        userListings,
        userBookings,
        userReviews
    });
}

// ─────────────────────────────────────────────────────────
//  PROFILE — GET
// ─────────────────────────────────────────────────────────
module.exports.profile = async (req, res) => {
    return renderProfilePage(req, res);
};

// ─────────────────────────────────────────────────────────
//  UPDATE PROFILE — PUT
// ─────────────────────────────────────────────────────────
module.exports.updateProfile = async (req, res) => {
    const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const fullName = typeof req.body.fullName === "string" ? req.body.fullName.trim() : "";
    const phone = typeof req.body.phone === "string" ? req.body.phone.trim() : "";
    const bio = typeof req.body.bio === "string" ? req.body.bio.trim() : "";
    const { password, confirmPassword } = req.body;
    const userId = req.user._id;

    if (username.length < 3 || username.length > 30 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        fullName.length > 100 || phone.length > 32 || bio.length > 200) {
        req.flash('error', 'Please check the profile fields and try again.');
        return renderProfilePage(req, res);
    }

    const existingUsername = await User.findOne({
        username,
        _id: { $ne: userId }
    });
    if (existingUsername) {
        req.flash('error', 'That username is already taken.');
        return renderProfilePage(req, res);
    }

    const existingEmail = await User.findOne({
        email,
        _id: { $ne: userId }
    });
    if (existingEmail) {
        req.flash('error', 'That email is already in use.');
        return renderProfilePage(req, res);
    }

    if (password && password.trim()) {
        if (password !== confirmPassword) {
            req.flash('error', 'Passwords do not match.');
            return renderProfilePage(req, res);
        }
        if (password.length < 8 || !/[A-Z]/.test(password) ||
            !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
            req.flash('error', 'Password must have at least 8 characters, one uppercase letter, one number, and one special character.');
            return renderProfilePage(req, res);
        }
    }

    const mongooseUser = await User.findById(userId);
    if (!mongooseUser) {
        req.flash('error', 'Your account could not be found.');
        return res.redirect('/login');
    }
    mongooseUser.username = username;
    mongooseUser.email = email;
    mongooseUser.fullName = fullName;
    mongooseUser.phone = phone;
    mongooseUser.bio = bio;

    if (password && password.trim()) {
        await new Promise((resolve, reject) => {
            mongooseUser.setPassword(password, err => {
                if (err) return reject(err);
                resolve();
            });
        });
        req.flash('success', 'Profile and password updated successfully!');
        return renderProfilePage(req, res);
    }

    await mongooseUser.save();
    req.flash('success', 'Profile updated successfully!');
    return renderProfilePage(req, res);
};

// ─────────────────────────────────────────────────────────
//  MY LISTINGS
// ─────────────────────────────────────────────────────────
module.exports.myListings = wrapAsync(async (req, res) => {
    const myListings = await Listing
        .find({ owner: req.user._id })
        .populate("reviews")
        .sort({ createdAt: -1 });
    return res.render("menu/mylisting.ejs", { myListings });
});

// ─────────────────────────────────────────────────────────
//  WISHLIST PAGE — GET
// ─────────────────────────────────────────────────────────
module.exports.wishlist = wrapAsync(async (req, res) => {
    const user = await User
        .findById(req.user._id)
        .populate({
            path: "wishlist",
            populate: { path: "owner", select: "username" }
        });

    if (!user) {
        req.flash("error", "User not found.");
        return res.redirect("/login");
    }

    const listings = user.wishlist.filter(l => l !== null);
    return res.render("menu/wishlist", { listings });
});

// ─────────────────────────────────────────────────────────
//  TOGGLE WISHLIST — POST /menu/wishlist/:listingId
// ─────────────────────────────────────────────────────────
module.exports.toggleWishlist = async (req, res, next) => {
    const { listingId } = req.params;

    try {
        if (!mongoose.isValidObjectId(listingId)) {
            req.flash('error', 'Listing not found.');
            return res.redirect('/listings');
        }
        const listing = await Listing.findById(listingId).select('_id');
        if (!listing) {
            req.flash('error', 'Listing not found.');
            return res.redirect('/listings');
        }
        const user = await User.findById(req.user._id);
        if (!user) {
            return res.redirect("/login");
        }

        const alreadySaved = user.wishlist.some(
            (id) => id.toString() === listingId
        );

        if (alreadySaved) {
            await User.updateOne({ _id: user._id }, { $pull: { wishlist: listing._id } });
            req.flash('success', 'Removed from wishlist.');
        } else {
            await User.updateOne({ _id: user._id }, { $addToSet: { wishlist: listing._id } });
            req.flash('success', 'Added to wishlist!');
        }

        return res.redirect(`/listings/${listingId}`);

    } catch (err) {
        next(err);
    }
};

// ─────────────────────────────────────────────────────────
//  MY BOOKINGS
// ─────────────────────────────────────────────────────────
module.exports.bookings = wrapAsync(async (req, res) => {
    const bookings = await Booking
        .find({ owner: req.user._id })
        .populate({
            path:   "listing",
            select: "title location country image price _id"
        })
        .sort({ createdAt: -1 });
    return res.render("menu/mybooking.ejs", { bookings });
});