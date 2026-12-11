const test = require("node:test");
const assert = require("node:assert/strict");
const { listingSchema, reviewSchema } = require("../schema");
const Listing = require("../models/listing");

const listingInput = {
    listing: {
        title: "Lakeside home",
        description: "A comfortable stay.",
        price: 120,
        location: "Pune",
        country: "India",
        category: "villa",
        bedrooms: 2,
        bathrooms: 1,
        maxGuests: 4,
        amenities: ["Wi-Fi", "Kitchen"]
    }
};

test("accepts listing form fields represented by existing EJS forms", () => {
    assert.equal(listingSchema.validate(listingInput).error, undefined);
    assert.equal(listingSchema.validate({
        ...listingInput,
        listing: { ...listingInput.listing, amenities: "Wi-Fi" }
    }).error, undefined);
});

test("rejects unsupported listing category and invalid review payload", () => {
    assert.ok(listingSchema.validate({
        ...listingInput,
        listing: { ...listingInput.listing, category: "penthouse" }
    }).error);
    assert.equal(reviewSchema.validate({ review: { rating: 5, comment: "Great stay" } }).error, undefined);
    assert.ok(reviewSchema.validate({ review: { rating: 6, comment: "Invalid" } }).error);
});

test("listing model enforces required owner, category and geospatial coordinates", async () => {
    const listing = new Listing(listingInput.listing);
    listing.owner = "507f1f77bcf86cd799439011";
    listing.geometry = { type: "Point", coordinates: [73.8567, 18.5204] };
    await assert.doesNotReject(() => listing.validate());

    listing.geometry.coordinates = [18.5204, 73.8567];
    listing.category = "unlisted";
    await assert.rejects(() => listing.validate());
});
