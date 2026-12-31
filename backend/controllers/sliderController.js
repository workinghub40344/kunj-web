const mongoose = require('mongoose');
const SliderImage = require('../models/SliderImage');
const cloudinary = require('../config/cloudinary');

exports.getAllSliderImages = async (req, res) => {
    try {
        const images = await SliderImage.find()
            .select("-public_id -__v")
            .sort({ order: 1 })
            .lean();
        res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
        res.json(images);
    } catch (error) {
        console.error("Error fetching slider images:", error);
        res.status(500).json({ message: 'Error fetching images' });
    }
};

exports.uploadSliderImage = async (req, res) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ message: 'At least one image is required.' });
        }

        const currentImageCount = await SliderImage.countDocuments();
        const newImageCount = req.files.length;

        if (currentImageCount + newImageCount > 10) {
            return res.status(400).json({ message: `You can only upload ${10 - currentImageCount} more image(s).` });
        }

        const uploadPromises = req.files.map(file => {
            const b64 = Buffer.from(file.buffer).toString("base64");
            const dataURI = "data:" + file.mimetype + ";base64," + b64;
            return cloudinary.uploader.upload(dataURI, {
                folder: 'slider_images'
            });
        });

        const uploadResults = await Promise.all(uploadPromises);

        let orderCounter = currentImageCount;
        const newImages = uploadResults.map(result => {
            orderCounter++;
            return new SliderImage({
                imageUrl: result.secure_url,
                public_id: result.public_id,
                order: orderCounter,
            });
        });

        await SliderImage.insertMany(newImages);
        res.status(201).json(newImages);
    } catch (error) {
        console.error("Error uploading images:", error);
        res.status(500).json({ message: 'Error uploading images' });
    }
};

exports.deleteSliderImage = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid image ID' });
        }
        const image = await SliderImage.findById(req.params.id);
        if (!image) {
            return res.status(404).json({ message: 'Image not found' });
        }

        if (image.public_id) {
            await cloudinary.uploader.destroy(image.public_id);
        }
        await SliderImage.findByIdAndDelete(req.params.id);

        res.json({ message: 'Image deleted successfully' });
    } catch (error) {
        console.error("Error deleting slider image:", error);
        res.status(500).json({ message: 'Error deleting image' });
    }
};