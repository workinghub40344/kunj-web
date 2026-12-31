const express = require("express");
const router = express.Router();
const upload = require("../middleware/multer");
const { protect } = require("../middleware/authMiddleware");
const productController = require("../controllers/productController.js");

// --- Routes ---

router.post(
  "/",
  protect,
  upload.array("images", 3),
  productController.addProduct
);

router.get("/", productController.getProducts);
router.get("/:id", productController.getProduct);

router.put(
  "/:id/status",
  protect,
  productController.updateStockStatus
);

router.put(
  "/:id",
  protect,
  upload.array("images", 3),
  productController.updateProduct
);

router.delete(
  "/:id",
  protect,
  productController.deleteProduct
);

module.exports = router;