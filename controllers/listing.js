const axios = require("axios");
const Listing = require("../models/listing");
const Booking = require("../models/booking");
const Review = require("../models/review");
const { deleteImage } = require("../cloudConfig");
const wrapAsync = require("../utils/wrapAsync");
const ExpressError = require("../utils/ExpressError");

const VALID_CATEGORIES = new Set([
    "villa", "flat", "room", "hostel",
    "beachfront", "mountain", "island", "farm"
]);
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function geocode(location, country) {
    const query = [location, country].filter(Boolean).join(", ");
    try {
        const geoRes = await axios.get(
            "https://nominatim.openstreetmap.org/search",
            {
                params: { format: "json", q: query, limit: 1 },
                headers: { "User-Agent": "StayScape-Student-Project" },
                timeout: 5000
            }
        );
        if (!geoRes.data || geoRes.data.length === 0) return null;
        const lat = parseFloat(geoRes.data[0].lat);
        const lon = parseFloat(geoRes.data[0].lon);
        if (isNaN(lat) || isNaN(lon)) return null;
        return { lat, lon };
    } catch (err) {
        console.error("Geocoding error:", err.message);
        return null;
    }
}

// ─────────────────────────────────────────────────────────
//  INDEX
// ─────────────────────────────────────────────────────────
module.exports.index = wrapAsync(async (req, res) => {

    const { q, location, category, minPrice, maxPrice, minRating } = req.query;
    let filter = {};

    const rawTerm = (typeof q === "string" && q.trim()) ||
        (typeof location === "string" && location.trim()) || "";
    const textTerm = rawTerm.slice(0, 100);
    if (textTerm) {
        const safeTerm = escapeRegex(textTerm);
        filter.$or = [
            { title: { $regex: safeTerm, $options: "i" } },
            { description: { $regex: safeTerm, $options: "i" } },
            { location: { $regex: safeTerm, $options: "i" } },
            { country: { $regex: safeTerm, $options: "i" } }
        ];
    }

    if (category && VALID_CATEGORIES.has(category)) {
        filter.category = category;
    }

    const lo = minPrice !== "" && minPrice != null ? Number(minPrice) : null;
    const hi = maxPrice !== "" && maxPrice != null ? Number(maxPrice) : null;
    if ((lo !== null && Number.isFinite(lo) && lo >= 0) ||
        (hi !== null && Number.isFinite(hi) && hi >= 0)) {
        filter.price = {};
        if (lo !== null && Number.isFinite(lo) && lo >= 0) filter.price.$gte = lo;
        if (hi !== null && Number.isFinite(hi) && hi >= 0) filter.price.$lte = hi;
    }

    const ratingVal = minRating !== "" && minRating != null ? Number(minRating) : null;
    if (ratingVal !== null && Number.isFinite(ratingVal) && ratingVal >= 1 && ratingVal <= 5) {
        const ratedListings = await Review.aggregate([
            { $group: { _id: "$listing", averageRating: { $avg: "$rating" } } },
            { $match: { averageRating: { $gte: ratingVal } } }
        ]);
        filter._id = { $in: ratedListings.map(item => item._id) };
    }

    const allListings = await Listing.find(filter).sort({ createdAt: -1 }).limit(60);

    // ✅ single res.render — no double-response possible here
    return res.render("listings/index.ejs", {
        allListings,
        q: textTerm,
        location: typeof location === "string" ? location : "",
        category: typeof category === "string" ? category : "",
        minPrice: typeof minPrice === "string" ? minPrice : "",
        maxPrice: typeof maxPrice === "string" ? maxPrice : "",
        minRating: typeof minRating === "string" ? minRating : ""
    });
});

module.exports.search = module.exports.index;

// ─────────────────────────────────────────────────────────
//  NEW
// ─────────────────────────────────────────────────────────
module.exports.new = (req, res) => {
    return res.render("listings/new.ejs");
};

// ─────────────────────────────────────────────────────────
//  CREATE
// ─────────────────────────────────────────────────────────
module.exports.create = wrapAsync(async (req, res) => {

    // ✅ return on every early exit so nothing runs after redirect
    if (!req.file) {
        req.flash("error", "Image is required.");
        return res.redirect("/listings/new");
    }

    const newListing = new Listing(req.body.listing);
    newListing.owner = req.user._id;
    newListing.image = {
        url: req.file.path,
        filename: req.file.filename
    };

    const coords = await geocode(newListing.location, newListing.country);
    if (!coords) {
        req.flash("error", "Location not found. Please enter a valid location and country.");
        return res.redirect("/listings/new");   // ✅ return — stops execution here
    }

    newListing.geometry = {
        type: "Point",
        coordinates: [coords.lon, coords.lat]
    };

    await newListing.save();
    req.flash("success", "Your listing has been published!");
    return res.redirect("/listings");           // ✅ return on final response too
});

// ─────────────────────────────────────────────────────────
//  SHOW
// ─────────────────────────────────────────────────────────
module.exports.show = wrapAsync(async (req, res) => {
    const listing = await Listing
        .findById(req.params.id)
        .populate({ path: "reviews", populate: { path: "author" } })
        .populate("owner");

    if (!listing) {
        throw new ExpressError("Listing not found", 404);
    }

    // ✅ only paid bookings, only fields needed for display
    const bookings = await Booking
        .find({ listing: listing._id, isPaid: true })
        .populate("owner", "username")   // ✅ only fetch username, nothing else
        .select("startDate endDate owner");

    return res.render("listings/show.ejs", { listing, bookings });
});

// ─────────────────────────────────────────────────────────
//  EDIT
// ─────────────────────────────────────────────────────────
module.exports.edit = wrapAsync(async (req, res) => {

    const listing = await Listing.findById(req.params.id);

    if (!listing) {
        throw new ExpressError("Listing not found", 404);
    }

    return res.render("listings/edit.ejs", { listing });
});

// ─────────────────────────────────────────────────────────
//  UPDATE
// ─────────────────────────────────────────────────────────
module.exports.update = wrapAsync(async (req, res) => {

    const { id } = req.params;
    const listing = await Listing.findById(id);

    if (!listing) {
        throw new ExpressError("Listing not found", 404);
    }

    const oldLocation = listing.location;
    const oldCountry = listing.country;

    // ── Pull the submitted data ────────────────────────────────
    const data = req.body.listing;

    // ✅ amenities fix — when NO checkboxes are ticked, the browser
    //    sends nothing at all for that field, so data.amenities is
    //    undefined. Object.assign would leave the old array intact.
    //    Explicitly default to [] so unchecking all amenities works.
    data.amenities = data.amenities || [];

    // ✅ numeric fields — HTML inputs always send strings.
    //    Mongoose will cast them, but being explicit avoids
    //    subtle bugs if validation runs before casting.
    if (data.bedrooms !== undefined) data.bedrooms = Number(data.bedrooms);
    if (data.bathrooms !== undefined) data.bathrooms = Number(data.bathrooms);
    if (data.maxGuests !== undefined) data.maxGuests = Number(data.maxGuests);
    if (data.price !== undefined) data.price = Number(data.price);

    // ✅ category guard — reject values not in the schema enum
    //    so a tampered form can't inject arbitrary strings
    const VALID_CATEGORIES = new Set([
        "villa", "flat", "room", "hostel",
        "beachfront", "mountain", "island", "farm"
    ]);
    if (data.category && !VALID_CATEGORIES.has(data.category)) {
        req.flash("error", "Invalid category selected.");
        return res.redirect(`/listings/${id}/edit`);
    }

    Object.assign(listing, data);

    // ── Re-geocode only if location or country changed ─────────
    const locationChanged =
        listing.location !== oldLocation ||
        listing.country !== oldCountry;

    if (locationChanged) {
        const coords = await geocode(listing.location, listing.country);
        if (!coords) {
            req.flash("error", "Location not found. Please enter a valid location and country.");
            return res.redirect(`/listings/${id}/edit`);
        }
        listing.geometry = {
            type: "Point",
            coordinates: [coords.lon, coords.lat]   // GeoJSON: [lng, lat]
        };
    }

    const oldImageId = listing.image && listing.image.filename;

    // ── Update image only if a new file was uploaded ───────────
    if (req.file) {
        listing.image = {
            url: req.file.path,
            filename: req.file.filename
        };
    }

    await listing.save();
    if (req.file && oldImageId) {
        try {
            await deleteImage(oldImageId);
        } catch (error) {
            console.error("Could not remove replaced Cloudinary image:", error.message);
        }
    }

    req.flash("success", "Listing updated successfully!");
    return res.redirect(`/listings/${listing._id}`);
});

// ─────────────────────────────────────────────────────────
//  DELETE
// ─────────────────────────────────────────────────────────
module.exports.delete = wrapAsync(async (req, res) => {

    const deletedListing = await Listing.findByIdAndDelete(req.params.id);

    if (!deletedListing) {
        throw new ExpressError("Listing not found", 404);
    }
    if (deletedListing.image && deletedListing.image.filename) {
        try {
            await deleteImage(deletedListing.image.filename);
        } catch (error) {
            console.error("Could not remove deleted listing's Cloudinary image:", error.message);
        }
    }

    req.flash("success", "Listing deleted successfully!");
    return res.redirect("/listings");
});
