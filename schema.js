const Joi = require("joi");

module.exports.listingSchema = Joi.object({
    listing: Joi.object({
        title: Joi.string().trim().max(80).required(),
        description: Joi.string().trim().max(800).required(),

        // ✅ allow image key (handled by multer, not Joi)
        image: Joi.object({
            filename: Joi.string().allow("", null),
            url: Joi.string().allow("", null),
        }).optional(),

        price: Joi.number().min(0).required(),
        location: Joi.string().trim().max(120).required(),
        country: Joi.string().trim().max(120).required(),
        category: Joi.string().valid(
            "villa", "flat", "room", "hostel",
            "beachfront", "mountain", "island", "farm"
        ).required(),
        bedrooms: Joi.number().integer().min(0).max(50).required(),
        bathrooms: Joi.number().integer().min(0).max(50).required(),
        maxGuests: Joi.number().integer().min(1).max(50).required(),
        amenities: Joi.alternatives().try(
            Joi.array().items(Joi.string().valid(
                "Wi-Fi", "Pool", "Air conditioning", "Kitchen", "Parking",
                "TV", "Gym", "Pet friendly", "Breakfast"
            )),
            Joi.string().valid(
                "Wi-Fi", "Pool", "Air conditioning", "Kitchen", "Parking",
                "TV", "Gym", "Pet friendly", "Breakfast"
            )
        ).optional()
    }).required()
});



module.exports.reviewSchema = Joi.object({
    review: Joi.object({
        rating: Joi.number().integer().min(1).max(5).required(),
        comment: Joi.string().trim().min(1).max(1000).required()
    }).required()
});