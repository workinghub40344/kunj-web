// backend/controllers/productController.js

const mongoose = require("mongoose");
const Product = require("../models/Products.js");
const cloudinary = require("../config/cloudinary.js");
const streamifier = require("streamifier");

const parseJsonField = (value, fieldName, fallback = []) => {
    if (value === undefined || value === null || value === "") return fallback;
    if (typeof value !== "string") return value;
    try {
        return JSON.parse(value);
    } catch {
        const err = new Error(`Invalid JSON format for field: ${fieldName}`);
        err.statusCode = 400;
        throw err;
    }
};

// This helper function can be reused for both add and update
const uploadToCloudinary = (fileBuffer) => {
    return new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
            { folder: "products" },
            (error, result) => {
                if (error) return reject(error);
                resolve({ secure_url: result.secure_url, public_id: result.public_id });
            }
        );
        const readStream = streamifier.createReadStream(fileBuffer);
        readStream.on("error", reject);
        uploadStream.on("error", reject);
        readStream.pipe(uploadStream);
    });
};

// Add Product
exports.addProduct = async (req, res) => {
    const uploadedPublicIds = [];
    try {
        const {
            style_code,
            name,
            itemCode,
            description,
            category,
            metal_pagdi,
            marble_pagdi,
            metal_sizes,
            marble_sizes,
            colour,
            pagdi,
        } = req.body;

        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ message: "Images are required" });
        }

        const parsedMetalPagdi = parseJsonField(metal_pagdi, "metal_pagdi", []);
        const parsedMarblePagdi = parseJsonField(marble_pagdi, "marble_pagdi", []);
        const parsedMetalSizes = parseJsonField(metal_sizes, "metal_sizes", []);
        const parsedMarbleSizes = parseJsonField(marble_sizes, "marble_sizes", []);

        const uploadResults = await Promise.all(
            req.files.map((file) => uploadToCloudinary(file.buffer))
        );
        const uploadedImages = uploadResults.map((r) => r.secure_url);
        uploadResults.forEach((r) => uploadedPublicIds.push(r.public_id));

        const product = await Product.create({
            style_code,
            name,
            itemCode,
            pagdi,
            description,
            category,
            colour,
            metal_pagdi: parsedMetalPagdi,
            marble_pagdi: parsedMarblePagdi,
            metal_sizes: parsedMetalSizes,
            marble_sizes: parsedMarbleSizes,
            images: uploadedImages,
            imagePublicIds: uploadedPublicIds,
        });

        const safeProduct = product.toObject();
        delete safeProduct.imagePublicIds;
        res.status(201).json(safeProduct);
    } catch (err) {
        if (uploadedPublicIds.length > 0) {
            await Promise.allSettled(
                uploadedPublicIds.map((id) => cloudinary.uploader.destroy(id))
            );
        }
        console.error("Error adding product:", err);
        const status = err.statusCode || (err.name === "ValidationError" ? 400 : 500);
        res.status(status).json({
            message: status < 500 ? err.message : "Server error while adding product",
        });
    }
};

// Get all products
exports.getProducts = async (req, res) => {
    try {
        const products = await Product.find()
            .select("-imagePublicIds -__v")
            .sort({ createdAt: -1 })
            .lean();
        res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
        res.status(200).json(products);
    } catch (error) {
        console.error("Error fetching products:", error);
        res.status(500).json({ success: false, message: "Server Error" });
    }
};

// Get single product by ID
exports.getProduct = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid product ID" });
        }
        const product = await Product.findById(req.params.id)
            .select("-imagePublicIds -__v")
            .lean();
        if (!product) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }
        res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
        res.status(200).json(product);
    } catch (error) {
        console.error("Error fetching product:", error);
        res.status(500).json({ success: false, message: "Server Error" });
    }
};

// Update Product
exports.updateProduct = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid product ID" });
        }
        const product = await Product.findById(req.params.id);
        if (!product) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }

        const {
            style_code,
            name,
            itemCode,
            pagdi,
            description,
            category,
            colour,
            metal_pagdi,
            marble_pagdi,
            metal_sizes,
            marble_sizes,
            imagesToRemove,
        } = req.body;

        // 1. Delete images from Cloudinary if requested
        if (imagesToRemove) {
            const urlsToRemove = parseJsonField(imagesToRemove, "imagesToRemove", []);
            if (Array.isArray(urlsToRemove) && urlsToRemove.length > 0) {
                const publicIdsToRemove = [];
                const remainingImages = [];
                const remainingPublicIds = [];

                product.images.forEach((imageUrl, index) => {
                    const pubId = product.imagePublicIds[index];
                    if (urlsToRemove.includes(imageUrl)) {
                        if (pubId) publicIdsToRemove.push(pubId);
                    } else {
                        remainingImages.push(imageUrl);
                        if (pubId) remainingPublicIds.push(pubId);
                    }
                });

                if (publicIdsToRemove.length > 0) {
                    await Promise.allSettled(
                        publicIdsToRemove.map((id) => cloudinary.uploader.destroy(id))
                    );
                }

                product.images = remainingImages;
                product.imagePublicIds = remainingPublicIds;
            }
        }

        // 2. Upload new images to Cloudinary in parallel if they exist
        if (req.files && req.files.length > 0) {
            const uploadResults = await Promise.all(
                req.files.map((file) => uploadToCloudinary(file.buffer))
            );
            uploadResults.forEach((result) => {
                product.images.push(result.secure_url);
                product.imagePublicIds.push(result.public_id);
            });
        }

        // 3. Update text fields and sizes
        if (style_code !== undefined) product.style_code = style_code;
        if (name !== undefined) product.name = name;
        if (itemCode !== undefined) product.itemCode = itemCode;
        if (pagdi !== undefined) product.pagdi = pagdi;
        if (description !== undefined) product.description = description;
        if (category !== undefined) product.category = category;
        if (colour !== undefined) product.colour = colour;
        if (metal_pagdi !== undefined) {
            product.metal_pagdi = parseJsonField(metal_pagdi, "metal_pagdi", []);
        }
        if (marble_pagdi !== undefined) {
            product.marble_pagdi = parseJsonField(marble_pagdi, "marble_pagdi", []);
        }
        if (marble_sizes !== undefined) {
            product.marble_sizes = parseJsonField(marble_sizes, "marble_sizes", []);
        }
        if (metal_sizes !== undefined) {
            product.metal_sizes = parseJsonField(metal_sizes, "metal_sizes", []);
        }

        const updatedProduct = await product.save();
        const safeProduct = updatedProduct.toObject();
        delete safeProduct.imagePublicIds;

        res.status(200).json({ success: true, product: safeProduct });
    } catch (error) {
        console.error("Error updating product:", error);
        const status = error.statusCode || (error.name === "ValidationError" ? 400 : 500);
        res.status(status).json({
            success: false,
            message: status < 500 ? error.message : "Server Error",
        });
    }
};

// Delete product
exports.deleteProduct = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid product ID" });
        }
        const product = await Product.findById(req.params.id);
        if (!product) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }

        if (product.imagePublicIds && product.imagePublicIds.length > 0) {
            await Promise.allSettled(
                product.imagePublicIds.map((public_id) => cloudinary.uploader.destroy(public_id))
            );
        }

        await product.deleteOne();
        res.status(200).json({ success: true, message: "Product and images deleted successfully" });
    } catch (error) {
        console.error("Error deleting product:", error);
        res.status(500).json({ success: false, message: "Server Error" });
    }
};

// Update product stock status
exports.updateStockStatus = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid product ID" });
        }
        const { status } = req.body;
        const validStatuses = ["IN_STOCK", "OUT_OF_STOCK", "BOOKING_CLOSED"];
        if (!status || !validStatuses.includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid status provided" });
        }

        const product = await Product.findById(req.params.id);
        if (!product) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }

        product.stock_status = status;
        await product.save();
        const safeProduct = product.toObject();
        delete safeProduct.imagePublicIds;
        res.status(200).json({ success: true, message: "Status updated successfully", product: safeProduct });
    } catch (error) {
        console.error("Error updating stock status:", error);
        res.status(500).json({ success: false, message: "Server Error" });
    }
};