const wrapAsync = require("../utils/wrapAsync");
const Stripe = require("stripe");
const mongoose = require("mongoose");
const Booking = require("../models/booking");
const Listing = require("../models/listing");
const ExpressError = require("../utils/ExpressError");
const { parseDateOnly } = require("../utils/bookingDates");

const GST_RATE = 0.18;
const BASE_URL = (process.env.BASE_URL || "").replace(/\/$/, "");
let stripeClient;

function getStripe() {
    if (!process.env.STRIPE_SECRET_KEY) {
        throw new ExpressError("Online payments are not configured.", 503);
    }
    if (!stripeClient) stripeClient = new Stripe(process.env.STRIPE_SECRET_KEY);
    return stripeClient;
}

function isPaidCheckoutForBooking(session, booking) {
    return session.payment_status === "paid" &&
        session.metadata &&
        session.metadata.bookingId === booking._id.toString() &&
        session.metadata.listingId === booking.listing.toString() &&
        session.metadata.userId === booking.owner.toString() &&
        booking.checkoutSessionId === session.id &&
        session.client_reference_id === booking.owner.toString() &&
        session.amount_total === Math.round(booking.totalAmount * 100) &&
        session.currency === "inr";
}

async function confirmBooking(session) {
    if (!session.metadata || !session.metadata.bookingId || !session.client_reference_id) return;
    const booking = await Booking.findById(session.metadata.bookingId);
    if (!booking || !isPaidCheckoutForBooking(session, booking)) return;
    await Booking.updateOne(
        { _id: booking._id, owner: booking.owner, isPaid: false },
        {
            $set: {
                isPaid: true,
                paymentId: typeof session.payment_intent === "string"
                    ? session.payment_intent
                    : session.payment_intent && session.payment_intent.id,
                checkoutSessionId: session.id,
                paidAt: new Date()
            }
        }
    );
}

module.exports.createPaymentSession = wrapAsync(async (req, res) => {
    if (!BASE_URL) {
        throw new ExpressError("BASE_URL must be configured before accepting payments.", 503);
    }
    const { listingId, startDate, endDate } = req.body;
    if (!mongoose.isValidObjectId(listingId)) {
        return res.status(400).json({ error: "Please select a valid listing." });
    }

    const start = parseDateOnly(startDate);
    const end = parseDateOnly(endDate);
    if (!start || !end) {
        return res.status(400).json({ error: "Please select valid check-in and check-out dates." });
    }
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (start < today || end <= start) {
        return res.status(400).json({ error: "Check-out must be after check-in and dates cannot be in the past." });
    }

    const listing = await Listing.findById(listingId);
    if (!listing) {
        return res.status(404).json({ error: "Listing not found." });
    }

    const holdCutoff = new Date(Date.now() - 30 * 60 * 1000);
    const overlappingBooking = await Booking.findOne({
        listing: listing._id,
        startDate: { $lt: end },
        endDate: { $gt: start },
        $or: [
            { isPaid: true },
            { isPaid: false, createdAt: { $gte: holdCutoff } }
        ]
    });
    if (overlappingBooking) {
        return res.status(409).json({
            error: "These dates are unavailable. Please select different dates."
        });
    }

    const stripe = getStripe();
    const nights = Math.round((end - start) / 86_400_000);
    const baseAmount = Math.round(nights * listing.price);
    const gstAmount = Math.round(baseAmount * GST_RATE);
    const totalAmount = baseAmount + gstAmount;
    const booking = await Booking.create({
        listing: listing._id,
        owner: req.user._id,
        startDate: start,
        endDate: end,
        totalAmount
    });

    let checkoutSession;
    try {
        checkoutSession = await stripe.checkout.sessions.create({
            mode: "payment",
            client_reference_id: req.user._id.toString(),
            expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
            line_items: [
                {
                    price_data: {
                        currency: "inr",
                        product_data: { name: `${listing.title} — ${nights} night${nights === 1 ? "" : "s"}` },
                        unit_amount: baseAmount * 100
                    },
                    quantity: 1
                },
                {
                    price_data: {
                        currency: "inr",
                        product_data: { name: "GST (18%)" },
                        unit_amount: gstAmount * 100
                    },
                    quantity: 1
                }
            ],
            metadata: {
                bookingId: booking._id.toString(),
                listingId: listing._id.toString(),
                userId: req.user._id.toString(),
                totalAmount: totalAmount.toString()
            },
            success_url: `${BASE_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${BASE_URL}/payment/cancel?bookingId=${booking._id}`
        });
        booking.checkoutSessionId = checkoutSession.id;
        await booking.save();
        return res.json({ url: checkoutSession.url });
    } catch (error) {
        if (checkoutSession && checkoutSession.status === "open") {
            await stripe.checkout.sessions.expire(checkoutSession.id);
        }
        await Booking.deleteOne({ _id: booking._id, isPaid: false });
        throw error;
    }
});

module.exports.paymentSuccess = wrapAsync(async (req, res) => {
    const { session_id: sessionId } = req.query;
    if (!sessionId) {
        req.flash("error", "Payment confirmation could not be verified.");
        return res.redirect("/listings");
    }

    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    const booking = session.metadata && await Booking.findById(session.metadata.bookingId);
    if (!booking || !booking.owner.equals(req.user._id) || !isPaidCheckoutForBooking(session, booking)) {
        req.flash("error", "Payment confirmation could not be verified.");
        return res.redirect("/listings");
    }
    await confirmBooking(session);
    req.flash("success", "Booking confirmed! Your stay is all set.");
    return res.redirect(`/listings/${booking.listing}`);
});

module.exports.paymentCancel = wrapAsync(async (req, res) => {
    if (req.query.bookingId && mongoose.isValidObjectId(req.query.bookingId)) {
        const booking = await Booking.findOne({
            _id: req.query.bookingId,
            owner: req.user._id,
            isPaid: false
        });
        if (booking) {
            await module.exports.expirePendingCheckout(booking);
            await Booking.deleteOne({ _id: booking._id, owner: req.user._id, isPaid: false });
        }
    }
    req.flash("error", "Payment cancelled. Your booking was not confirmed.");
    return res.redirect("/listings");
});

module.exports.expirePendingCheckout = async booking => {
    if (!booking.checkoutSessionId) return;
    const stripe = getStripe();
    const checkout = await stripe.checkout.sessions.retrieve(booking.checkoutSessionId);
    if (checkout.status === "complete") {
        throw new ExpressError("This checkout has already completed and cannot be cancelled here.", 409);
    }
    if (checkout.status === "open") {
        await stripe.checkout.sessions.expire(checkout.id);
    }
};

module.exports.webhook = async (req, res) => {
    if (!process.env.STRIPE_WEBHOOK_SECRET) {
        return res.status(503).json({ error: "Payment webhook is not configured." });
    }
    const signature = req.get("stripe-signature");
    let event;
    try {
        event = getStripe().webhooks.constructEvent(
            req.body,
            signature,
            process.env.STRIPE_WEBHOOK_SECRET
        );
    } catch (error) {
        console.error("Stripe webhook signature verification failed:", error.message);
        return res.status(400).json({ error: "Invalid webhook signature." });
    }

    try {
        if (event.type === "checkout.session.completed" ||
            event.type === "checkout.session.async_payment_succeeded") {
            await confirmBooking(event.data.object);
        } else if (event.type === "checkout.session.expired") {
            const checkout = event.data.object;
            await Booking.deleteOne({
                checkoutSessionId: checkout.id,
                isPaid: false
            });
        }
        return res.json({ received: true });
    } catch (error) {
        console.error("Stripe webhook processing failed:", error);
        return res.status(500).json({ error: "Webhook processing failed." });
    }
};
