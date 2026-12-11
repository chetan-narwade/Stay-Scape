require("dotenv").config();

const mongoose = require("mongoose");
const axios = require("axios");
const Listing = require("../models/listing");
const initData = require("./data");

const MONGO_URL = process.env.MONGOURL;
const SEED_OWNER = process.env.SEED_OWNER_ID;
const NOMINATIM_UA = "StayScape-Seed-Script";
const DELAY_MS = 1100;

function isValidObjectId(id) {
    return mongoose.Types.ObjectId.isValid(id) &&
        String(new mongoose.Types.ObjectId(id)) === id;
}

async function geocode(location, country, fallbackCoords) {
    const query = [location, country].filter(Boolean).join(", ");
    try {
        const response = await axios.get(
            "https://nominatim.openstreetmap.org/search",
            {
                params: { q: query, format: "json", limit: 1 },
                headers: { "User-Agent": NOMINATIM_UA },
                timeout: 6000
            }
        );
        if (response.data && response.data.length > 0) {
            const lat = Number.parseFloat(response.data[0].lat);
            const lon = Number.parseFloat(response.data[0].lon);
            if (Number.isFinite(lat) && Number.isFinite(lon)) {
                return { type: "Point", coordinates: [lon, lat] };
            }
        }
        return { type: "Point", coordinates: fallbackCoords };
    } catch (error) {
        console.error(`Geocoding failed for "${query}": ${error.message}`);
        return { type: "Point", coordinates: fallbackCoords };
    }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function initDB() {
    if (!MONGO_URL) throw new Error("MONGOURL must be set before seeding.");
    if (!initData || !Array.isArray(initData.data) || initData.data.length === 0) {
        throw new Error("data.js must export a non-empty { data: [...] } array.");
    }
    if (!isValidObjectId(SEED_OWNER)) {
        throw new Error("SEED_OWNER_ID must be a valid MongoDB ObjectId.");
    }

    const existingCount = await Listing.countDocuments({});
    if (existingCount > 0 && !process.argv.includes("--replace")) {
        throw new Error("Listings already exist. Pass --replace only if you intend to delete and reseed them.");
    }
    if (existingCount > 0) {
        await Listing.deleteMany({});
        console.log("Existing listings deleted after explicit --replace.");
    }

    const newData = [];
    const failed = [];
    for (let i = 0; i < initData.data.length; i++) {
        const item = initData.data[i];
        const fallback = Array.isArray(item.geometry && item.geometry.coordinates)
            ? item.geometry.coordinates
            : [0, 0];
        const geometry = await geocode(item.location, item.country, fallback);
        const document = {
            ...item,
            owner: new mongoose.Types.ObjectId(SEED_OWNER),
            geometry
        };
        try {
            await new Listing(document).validate();
            newData.push(document);
        } catch (error) {
            console.error(`Validation failed for "${item.title}": ${error.message}`);
            failed.push(item.title);
        }
        if (i < initData.data.length - 1) await sleep(DELAY_MS);
    }

    if (newData.length === 0) {
        throw new Error("No valid listings to insert. Check seed data and the Listing schema.");
    }
    await Listing.insertMany(newData, { ordered: false });
    console.log(`${newData.length} listings inserted.`);
    if (failed.length > 0) {
        console.warn(`${failed.length} invalid listing(s) were skipped.`);
    }
}

async function main() {
    try {
        if (!MONGO_URL) throw new Error("MONGOURL must be set before seeding.");
        await mongoose.connect(MONGO_URL, { maxPoolSize: 2 });
        await initDB();
    } finally {
        await mongoose.disconnect();
    }
}

main().catch(error => {
    console.error("Seed failed:", error.message);
    process.exitCode = 1;
});
