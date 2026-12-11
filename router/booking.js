const express = require("express");
const router = express.Router();
const bookingController = require("../controllers/booking");
const wrapAsync = require("../utils/wrapAsync");
const { isLoggedIn, isBookingOwner } = require("../middleware");

// Book a listing (GET form)
router.get("/:id/book", isLoggedIn, wrapAsync(bookingController.book));

// ✅ ADDED — Cancel booking
router.delete("/:id/cancel", isLoggedIn, isBookingOwner, wrapAsync(bookingController.cancelBooking));

// ✅ FIX — was "router.export" which is not valid
module.exports = router;