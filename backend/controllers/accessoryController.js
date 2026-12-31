const mongoose = require("mongoose");
const Accessory = require("../models/accessoryModel");
const cloudinary = require("../config/cloudinary");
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

const uploadFromBuffer = (fileBuffer) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream((error, result) => {
      if (result) {
        resolve(result);
      } else {
        reject(error);
      }
    });
    const readStream = streamifier.createReadStream(fileBuffer);
    readStream.on("error", reject);
    uploadStream.on("error", reject);
    readStream.pipe(uploadStream);
  });
};

// Create Accessories
const createAccessory = async (req, res) => {
  const imagePublicIds = [];
  try {
    const {
      name,
      itemCode,
      description,
      category,
      colour,
      price,
      style_code,
      deity,
      single_product,
      countInStock,
      priceForKrishna,
      productType,
    } = req.body;

    if (!req.files || req.files.length === 0) {
      return res
        .status(400)
        .json({ message: "At least one image is required." });
    }

    const parsedColour = parseJsonField(colour, "colour", []);
    const parsedSingleProduct = parseJsonField(single_product, "single_product", []);

    const uploadResults = await Promise.all(
      req.files.map((file) => uploadFromBuffer(file.buffer))
    );
    const images = uploadResults.map((r) => r.secure_url);
    uploadResults.forEach((r) => imagePublicIds.push(r.public_id));

    const newAccessory = new Accessory({
      name,
      itemCode,
      description,
      category,
      colour: parsedColour,
      price: Number(price),
      style_code,
      deity,
      countInStock: Number(countInStock) || 0,
      images,
      imagePublicIds,
      single_product: parsedSingleProduct,
      priceForKrishna: Number(priceForKrishna) || 0,
      productType: productType,
    });

    const savedAccessory = await newAccessory.save();
    const safeAccessory = savedAccessory.toObject();
    delete safeAccessory.imagePublicIds;
    res.status(201).json(safeAccessory);
  } catch (error) {
    console.error("Error creating accessory:", error);

    // Cloudinary Rollback
    if (imagePublicIds.length > 0) {
      await Promise.allSettled(
        imagePublicIds.map((id) => cloudinary.uploader.destroy(id))
      );
    }

    const status = error.statusCode || (error.name === "ValidationError" ? 400 : 500);
    res.status(status).json({
      message: status < 500 ? error.message : "Server error while creating accessory.",
    });
  }
};

// Fetch All Accessories
const getAllAccessories = async (req, res) => {
  try {
    const accessories = await Accessory.find({})
      .select("-imagePublicIds -__v")
      .sort({ createdAt: -1 })
      .lean();
    res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    res.json(accessories);
  } catch (error) {
    console.error("Error fetching accessories:", error);
    res.status(500).json({ message: "Error fetching accessories" });
  }
};

// Fetch by Accessory ID (supports ?withVariants=true to avoid full catalog fetch)
const getAccessoryById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid accessory ID" });
    }
    const accessory = await Accessory.findById(req.params.id)
      .select("-imagePublicIds -__v")
      .lean();
    if (!accessory) {
      return res.status(404).json({ message: "Accessory not found" });
    }

    res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");

    if (req.query.withVariants === "true") {
      const variants = await Accessory.find({
        style_code: accessory.style_code,
        _id: { $ne: accessory._id },
      })
        .select("-imagePublicIds -__v")
        .lean();
      return res.json({ accessory, variants });
    }

    res.json(accessory);
  } catch (error) {
    console.error("Error fetching accessory:", error);
    res.status(500).json({ message: "Server Error" });
  }
};

// Update Accessory
const updateAccessory = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid accessory ID" });
    }
    const accessory = await Accessory.findById(req.params.id);
    if (!accessory)
      return res.status(404).json({ message: "Accessory not found" });

    const {
      name,
      itemCode,
      description,
      category,
      colour,
      price,
      style_code,
      deity,
      removedImages,
      single_product,
      countInStock,
      priceForKrishna,
      productType,
    } = req.body;

    // 1️⃣ Remove images
    if (removedImages) {
      const urlsToRemove = parseJsonField(removedImages, "removedImages", []);
      if (Array.isArray(urlsToRemove) && urlsToRemove.length > 0) {
        const publicIdsToRemove = [];
        const remainingImages = [];
        const remainingPublicIds = [];

        accessory.images.forEach((url, index) => {
          const pubId = accessory.imagePublicIds[index];
          if (urlsToRemove.includes(url)) {
            if (pubId) publicIdsToRemove.push(pubId);
          } else {
            remainingImages.push(url);
            if (pubId) remainingPublicIds.push(pubId);
          }
        });

        if (publicIdsToRemove.length > 0) {
          await Promise.allSettled(
            publicIdsToRemove.map((id) => cloudinary.uploader.destroy(id))
          );
        }

        accessory.images = remainingImages;
        accessory.imagePublicIds = remainingPublicIds;
      }
    }

    // 2️⃣ Upload new images in parallel
    if (req.files && req.files.length > 0) {
      const uploadResults = await Promise.all(
        req.files.map((file) => uploadFromBuffer(file.buffer))
      );
      uploadResults.forEach((result) => {
        accessory.images.push(result.secure_url);
        accessory.imagePublicIds.push(result.public_id);
      });
    }

    // 3️⃣ Update other fields
    if (name !== undefined) accessory.name = name;
    if (itemCode !== undefined) accessory.itemCode = itemCode;
    if (description !== undefined) accessory.description = description;
    if (category !== undefined) accessory.category = category;
    if (colour !== undefined) accessory.colour = parseJsonField(colour, "colour", []);
    if (price !== undefined && price !== "") accessory.price = Number(price);
    if (style_code !== undefined) accessory.style_code = style_code;
    if (deity !== undefined) accessory.deity = deity;
    if (countInStock !== undefined && countInStock !== "") {
      accessory.countInStock = Number(countInStock);
    }
    if (single_product !== undefined) {
      accessory.single_product = parseJsonField(single_product, "single_product", []);
    }
    if (priceForKrishna !== undefined && priceForKrishna !== "") {
      accessory.priceForKrishna = Number(priceForKrishna);
    }
    if (productType !== undefined) accessory.productType = productType;

    const updated = await accessory.save();
    const safeUpdated = updated.toObject();
    delete safeUpdated.imagePublicIds;
    res.json(safeUpdated);
  } catch (error) {
    console.error("Error updating accessory:", error);
    const status = error.statusCode || (error.name === "ValidationError" ? 400 : 500);
    res.status(status).json({
      message: status < 500 ? error.message : "Server error while updating accessory.",
    });
  }
};

// Delete Accessory
const deleteAccessory = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid accessory ID" });
    }
    const accessory = await Accessory.findById(req.params.id);
    if (!accessory) {
      return res.status(404).json({ message: "Accessory not found" });
    }

    if (accessory.imagePublicIds && accessory.imagePublicIds.length > 0) {
      await Promise.allSettled(
        accessory.imagePublicIds.map((id) => cloudinary.uploader.destroy(id))
      );
    }

    await accessory.deleteOne();
    res.json({ message: "Accessory removed successfully" });
  } catch (error) {
    console.error("Error deleting accessory:", error);
    res.status(500).json({ message: "Server error while deleting accessory." });
  }
};

module.exports = {
  createAccessory,
  getAllAccessories,
  getAccessoryById,
  updateAccessory,
  deleteAccessory,
};
