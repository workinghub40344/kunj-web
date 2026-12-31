const mongoose = require('mongoose');
const Order = require('../models/orderModel.js');
const Counter = require('../models/counterModel.js');
const Product = require('../models/Products.js');
const Accessory = require('../models/accessoryModel.js');

async function getNextSequenceValue(sequenceName) {
  const sequenceDocument = await Counter.findByIdAndUpdate(
    sequenceName,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return sequenceDocument.seq;
}

/**
 * Pure helper to compute authoritative unit price + pagdi for an order item
 * against the DB Product or Accessory document.
 */
function resolveVerifiedItemPrice(item, productDoc, accessoryDoc, setSuffix) {
  const size = item.size?.trim() || "";
  const sizeType = item.sizeType?.trim() || "";

  if (productDoc) {
    if (productDoc.stock_status !== "IN_STOCK") {
      return {
        error: `${productDoc.name} is currently ${productDoc.stock_status.replace(/_/g, " ")}.`,
        status: 400,
      };
    }

    const isMarble = sizeType.toLowerCase() === "marble";
    const sizeArray = isMarble ? productDoc.marble_sizes : productDoc.metal_sizes;
    const sizeMatch = (sizeArray || []).find((s) => s.size === size);

    if (!sizeMatch) {
      return {
        error: `Selected size (${size}) is not available for ${productDoc.name}.`,
        status: 400,
      };
    }

    let verifiedPagdi = null;
    if (item.pagdi && item.pagdi.size) {
      const pagdiArray = isMarble ? productDoc.marble_pagdi : productDoc.metal_pagdi;
      const pagdiMatch = (pagdiArray || []).find((p) => p.size === item.pagdi.size);
      if (!pagdiMatch) {
        return {
          error: `Selected pagdi size (${item.pagdi.size}) is not available for ${productDoc.name}.`,
          status: 400,
        };
      }
      verifiedPagdi = {
        type: isMarble ? "Marble Pagdi" : "Metal Pagdi",
        size: pagdiMatch.size,
        price: Number(pagdiMatch.price) || 0,
      };
    }

    return {
      price: Number(sizeMatch.price) || 0,
      pagdi: verifiedPagdi,
      isAccessory: false,
    };
  }

  if (accessoryDoc) {
    if (sizeType === "Product") {
      const spMatch = (accessoryDoc.single_product || []).find((s) => s.size === size);
      if (!spMatch) {
        return {
          error: `Selected option (${size}) is not available for ${accessoryDoc.name}.`,
          status: 400,
        };
      }
      return {
        price: Number(spMatch.price) || 0,
        pagdi: null,
        isAccessory: true,
      };
    }

    if (accessoryDoc.productType === "Set") {
      const suffix = setSuffix || "";
      const pName = item.productName || "";
      let unitPrice = Number(accessoryDoc.price) || 0;

      if (suffix === "Krishna Ji" || pName.includes("(Set for Krishna Ji)")) {
        unitPrice = Number(accessoryDoc.priceForKrishna) || 0;
      } else if (suffix === "Both" || pName.includes("(Set for Both)")) {
        unitPrice = (Number(accessoryDoc.price) || 0) + (Number(accessoryDoc.priceForKrishna) || 0);
      }

      return {
        price: unitPrice,
        pagdi: null,
        isAccessory: true,
      };
    }

    return {
      price: Number(accessoryDoc.price) || 0,
      pagdi: null,
      isAccessory: true,
    };
  }

  return { error: `Product ${item.productName} not found.`, status: 404 };
}

const createOrder = async (req, res) => {
  const decrementedAccessories = [];
  try {
    const { customerPhone, orderItems } = req.body;

    if (!customerPhone || !String(customerPhone).trim()) {
      return res.status(400).json({ message: 'Customer phone number is required' });
    }

    if (!Array.isArray(orderItems) || orderItems.length === 0) {
      return res.status(400).json({ message: 'No order items in cart' });
    }

    // 1. Parse + sanitize items (preserving Set suffix before stripping)
    const parsedItems = [];
    for (let index = 0; index < orderItems.length; index++) {
      const item = orderItems[index];
      if (!item || !item.itemCode || !item.productId || !item.productName) {
        return res.status(400).json({
          message: `Invalid item at index ${index}: Missing required fields (itemCode, productId, or productName).`,
        });
      }

      const rawId = String(item.productId);
      const dashIdx = rawId.indexOf('-');
      const baseProductId = dashIdx === -1 ? rawId : rawId.slice(0, dashIdx);
      const setSuffix = dashIdx === -1 ? "" : rawId.slice(dashIdx + 1);

      if (!mongoose.Types.ObjectId.isValid(baseProductId)) {
        return res.status(400).json({
          message: `Invalid product ID for ${item.productName}.`,
        });
      }

      const quantity = Math.floor(Number(item.quantity));
      if (!Number.isFinite(quantity) || quantity < 1 || quantity > 50) {
        return res.status(400).json({
          message: `Invalid quantity for ${item.productName}. Must be between 1 and 50.`,
        });
      }

      parsedItems.push({
        baseProductId,
        setSuffix,
        itemCode: String(item.itemCode).trim(),
        productName: String(item.productName).trim(),
        quantity,
        size: item.size?.trim() || "",
        sizeType: item.sizeType?.trim() || "",
        image: item.image?.trim() || "",
        customization: item.customization?.trim() || "",
        colour: item.colour?.trim() || "",
        pagdi: item.pagdi || null,
      });
    }

    // 2. Batch-fetch all referenced products & accessories (2 parallel queries, no N+1)
    const uniqueIds = [...new Set(parsedItems.map((i) => i.baseProductId))];
    const [products, accessories] = await Promise.all([
      Product.find({ _id: { $in: uniqueIds } }).lean(),
      Accessory.find({ _id: { $in: uniqueIds } }).lean(),
    ]);

    const productMap = new Map(products.map((p) => [String(p._id), p]));
    const accessoryMap = new Map(accessories.map((a) => [String(a._id), a]));

    // 3. Server-side price & availability verification
    const cleanedOrderItems = [];
    const accessoryQtyMap = new Map();
    let computedTotalPrice = 0;

    for (const item of parsedItems) {
      const productDoc = productMap.get(item.baseProductId);
      const accessoryDoc = productDoc ? null : accessoryMap.get(item.baseProductId);
      const resolved = resolveVerifiedItemPrice(item, productDoc, accessoryDoc, item.setSuffix);

      if (resolved.error) {
        return res.status(resolved.status || 400).json({ message: resolved.error });
      }

      if (resolved.isAccessory) {
        accessoryQtyMap.set(
          item.baseProductId,
          (accessoryQtyMap.get(item.baseProductId) || 0) + item.quantity
        );
      }

      const pagdiPrice = resolved.pagdi?.price || 0;
      computedTotalPrice += (resolved.price + pagdiPrice) * item.quantity;

      cleanedOrderItems.push({
        itemCode: item.itemCode,
        productId: item.baseProductId,
        productName: item.productName,
        quantity: item.quantity,
        size: item.size,
        sizeType: item.sizeType,
        price: resolved.price,
        image: item.image,
        customization: item.customization,
        colour: item.colour,
        pagdi: resolved.pagdi,
      });
    }

    // 4. Atomic stock decrement for accessories (prevents overselling race conditions)
    for (const [accessoryId, qty] of accessoryQtyMap.entries()) {
      const updatedAccessory = await Accessory.findOneAndUpdate(
        { _id: accessoryId, countInStock: { $gte: qty } },
        { $inc: { countInStock: -qty } },
        { new: true }
      );
      if (!updatedAccessory) {
        // Roll back any already-decremented accessories
        await Promise.allSettled(
          decrementedAccessories.map((d) =>
            Accessory.findByIdAndUpdate(d.id, { $inc: { countInStock: d.qty } })
          )
        );
        const acc = accessoryMap.get(accessoryId);
        return res.status(400).json({
          message: `Not enough stock for ${acc?.name || "accessory"}. Available: ${acc?.countInStock ?? 0}, Requested: ${qty}`,
        });
      }
      decrementedAccessories.push({ id: accessoryId, qty });
    }

    // 5. Generate custom order ID & save order
    const orderNumber = await getNextSequenceValue('orderId');
    const date = new Date();
    const year = date.getFullYear().toString().slice(-2);
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const customOrderId = `${year}${orderNumber}${month}`;

    const order = new Order({
      orderId: customOrderId,
      orderItems: cleanedOrderItems,
      totalPrice: computedTotalPrice,
      customerPhone: String(customerPhone).trim(),
      user: req.user._id,
      customerName: req.user.name,
    });

    const createdOrder = await order.save();

    // Update user phone if not already present
    if (req.user && !req.user.phone) {
      req.user.phone = String(customerPhone).trim();
      await req.user.save();
    }

    res.status(201).json(createdOrder);
  } catch (error) {
    // Roll back decremented stock on failure
    if (decrementedAccessories.length > 0) {
      await Promise.allSettled(
        decrementedAccessories.map((d) =>
          Accessory.findByIdAndUpdate(d.id, { $inc: { countInStock: d.qty } })
        )
      );
    }
    console.error("Error creating order:", error);
    res.status(500).json({ message: 'Server Error creating order' });
  }
};

const getAllOrders = async (req, res) => {
  try {
    const orders = await Order.find({}).sort({ createdAt: -1 }).lean();
    res.status(200).json(orders);
  } catch (error) {
    console.error("Error fetching orders:", error);
    res.status(500).json({ message: "Error while fetching orders" });
  }
};

const getOrderById = async (req, res) => {
  try {
    const idParam = req.params.id;
    let order = null;
    if (mongoose.Types.ObjectId.isValid(idParam)) {
      order = await Order.findById(idParam).lean();
    }
    if (!order) {
      order = await Order.findOne({ orderId: idParam }).lean();
    }
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    res.status(200).json(order);
  } catch (error) {
    console.error("Error in getOrderById:", error);
    res.status(500).json({ message: "Error fetching order details" });
  }
};

const getOrdersByUserId = async (req, res) => {
  try {
    const userIdToFind = req.params.userId;
    if (!mongoose.Types.ObjectId.isValid(userIdToFind)) {
      return res.status(400).json({ message: "Invalid user ID" });
    }
    const orders = await Order.find({ user: userIdToFind }).sort({ createdAt: -1 }).lean();
    res.json(orders);
  } catch (error) {
    console.error("Error in getOrdersByUserId:", error);
    res.status(500).json({ message: "Error fetching user's orders" });
  }
};

const getMyOrders = async (req, res) => {
  try {
    const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
    res.json(orders);
  } catch (error) {
    console.error("Error in getMyOrders:", error);
    res.status(500).json({ message: "Error fetching user's orders" });
  }
};

const deleteOrder = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid order ID' });
    }
    const order = await Order.findByIdAndDelete(req.params.id);

    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    res.status(200).json({ message: 'Order deleted successfully' });
  } catch (error) {
    console.error("Error deleting order:", error);
    res.status(500).json({ message: 'Server Error deleting order' });
  }
};

const resetOrders = async (req, res) => {
  try {
    await Order.deleteMany({});
    await Counter.updateOne(
      { _id: 'orderId' },
      { $set: { seq: 0 } },
      { upsert: true }
    );

    res.status(200).json({
      message: 'All orders have been deleted and the Order ID counter has been reset to 0.'
    });
  } catch (error) {
    console.error("Error during reset:", error);
    res.status(500).json({ message: 'Server error while resetting orders.' });
  }
};

module.exports = {
  createOrder,
  getAllOrders,
  getOrderById,
  getOrdersByUserId,
  getMyOrders,
  deleteOrder,
  resetOrders,
  resolveVerifiedItemPrice,
};