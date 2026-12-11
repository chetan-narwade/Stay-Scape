const cloudinary = require("cloudinary").v2;
const multer = require("multer");
const { pipeline } = require("node:stream");

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY || process.env.CLOUD_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET || process.env.CLOUD_SECRET_KEY,
});

const storage = {
    _handleFile(req, file, callback) {
        let completed = false;
        const finish = (error, result) => {
            if (completed) return;
            completed = true;
            if (error) return callback(error);
            return callback(null, {
                path: result.secure_url,
                filename: result.public_id,
                size: result.bytes
            });
        };
        const uploadStream = cloudinary.uploader.upload_stream({
            folder: "StayScape",
            resource_type: "image",
            allowed_formats: ["jpeg", "png", "jpg", "webp"]
        }, finish);
        pipeline(file.stream, uploadStream, error => {
            if (error) finish(error);
        });
    },
    _removeFile(req, file, callback) {
        if (!file.filename) return callback(null);
        cloudinary.uploader.destroy(file.filename, { resource_type: "image" })
            .then(() => callback(null), callback);
    }
};

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
            const error = new Error("Only JPEG, PNG, and WebP images are allowed.");
            error.statusCode = 400;
            return callback(error);
        }
        return callback(null, true);
    }
});

async function deleteImage(publicId) {
    if (!publicId) return;
    await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
}

module.exports = {
    cloudinary,
    storage,
    upload,
    deleteImage
};
