require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const path = require("path");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const session = require("express-session");
const { MongoStore } = require("connect-mongo");
const flash = require("connect-flash");
const passport = require("passport");

const ExpressError = require("./utils/ExpressError");
const paymentController = require("./controllers/payment");
const reviewRoutes = require("./router/review");
const listingRoutes = require("./router/listing");
const userRoutes = require("./router/user");
const chatRoutes = require("./router/chat");
const paymentRoutes = require("./router/payment");
const menuRoutes = require("./router/menu");
const bookingRoutes = require("./router/booking");

const MONGOURL = process.env.MONGOURL;
if (!MONGOURL) {
    throw new Error("MONGOURL is required");
}
if (!process.env.SESSION_SECRET) {
    throw new Error("SESSION_SECRET is required");
}

let dbConnection;
function connectDatabase() {
    if (!dbConnection) {
        dbConnection = mongoose.connect(MONGOURL, {
            maxPoolSize: 5,
            serverSelectionTimeoutMS: 15000
        }).catch(error => {
            dbConnection = null;
            throw error;
        });
    }
    return dbConnection;
}

const app = express();
app.set("trust proxy", 1);
app.set("views", path.join(__dirname, "views"));
app.set("view engine", "ejs");
app.engine("ejs", ejsMate);

app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use(methodOverride("_method"));

app.post(
    "/payment/webhook",
    express.raw({ type: "application/json", limit: "1mb" }),
    paymentController.webhook
);
app.use(express.json({ limit: "1mb" }));

const isProduction = process.env.NODE_ENV === "production";
let sessionStore;
let sessionMiddleware;
app.use((req, res, next) => {
    if (!sessionMiddleware) {
        if (mongoose.connection.readyState !== 1) {
            return next(new Error("Database connection is unavailable."));
        }
        sessionStore = MongoStore.create({
            client: mongoose.connection.getClient(),
            collectionName: "sessions",
            ttl: 60 * 60 * 24 * 7,
            touchAfter: 24 * 60 * 60
        });
        sessionMiddleware = session({
            name: "stay-scape-session",
            secret: process.env.SESSION_SECRET,
            store: sessionStore,
            resave: false,
            saveUninitialized: false,
            cookie: {
                httpOnly: true,
                secure: isProduction,
                sameSite: "lax",
                maxAge: 1000 * 60 * 60 * 24 * 7
            }
        });
    }
    return sessionMiddleware(req, res, next);
});
app.use(flash());
app.use(passport.initialize());
app.use(passport.session());

require("./config/passport");

app.use((req, res, next) => {
    res.locals.success = req.flash("success");
    res.locals.error = req.flash("error");
    res.locals.currUser = req.user ? {
        _id: req.user._id,
        username: req.user.username,
        email: req.user.email,
        fullName: req.user.fullName,
        phone: req.user.phone,
        bio: req.user.bio,
        wishlist: req.user.wishlist,
        createdAt: req.user.createdAt
    } : null;
    res.locals.googleAuthEnabled = Boolean(
        process.env.GOOGLE_CLIENT_ID &&
        process.env.GOOGLE_CLIENT_SECRET &&
        (process.env.GOOGLE_CALLBACK_URL || process.env.BASE_URL)
    );
    next();
});

app.get("/health", (req, res) => {
    const healthy = mongoose.connection.readyState === 1;
    return res.status(healthy ? 200 : 503).json({
        status: healthy ? "ok" : "unavailable",
        database: healthy ? "connected" : "disconnected"
    });
});

app.get("/", (req, res) => res.redirect("/listings"));
app.use("/listings", listingRoutes);
app.use("/listings/:id/reviews", reviewRoutes);
app.use("/bookings", bookingRoutes);
app.use("/", userRoutes);
app.use("/chat", chatRoutes);
app.use("/payment", paymentRoutes);
app.use("/menu", menuRoutes);

app.use((req, res, next) => {
    next(new ExpressError("Page not found", 404));
});

app.use((err, req, res, next) => {
    const statusCode = err.statusCode ||
        (err.name === "CastError" ? 404 : err.name === "MulterError" ? 400 : 500);
    if (statusCode >= 500) {
        console.error(err);
    }
    const message = statusCode >= 500 && isProduction
        ? "Something went wrong. Please try again later."
        : (err.message || "Something went wrong!");
    return res.status(statusCode).render("listings/error.ejs", { message });
});

async function startServer() {
    await connectDatabase();
    const port = Number(process.env.PORT) || 8080;
    return new Promise((resolve, reject) => {
        const server = app.listen(port, "0.0.0.0", () => {
            console.log(`StayScape listening on 0.0.0.0:${port}`);
            resolve(server);
        });
        server.once("error", reject);
    });
}

if (require.main === module) {
    startServer().then(server => {
        const shutdown = () => {
            server.close(async () => {
                if (sessionStore) {
                    await sessionStore.close();
                }
                await mongoose.disconnect();
                process.exit(0);
            });
        };
        process.once("SIGTERM", shutdown);
        process.once("SIGINT", shutdown);
    }).catch(err => {
        console.error("Application startup failed:", err.message);
        process.exitCode = 1;
    });
}

module.exports = { app, startServer };
