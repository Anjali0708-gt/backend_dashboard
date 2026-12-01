import stripe from "stripe";
import mongoose from "mongoose";
import Cart from "../Models/Cartmodel.js";
import Product from "../Models/ProductModel.js";
import Payment from "../Models/PaymentModel.js";
import CustomerModel from "../Models/customer.js";
import {
  sendSafeMail,
  buildPaymentEmail,
} from "../util/emailTemplates.js";

// Stripe initialization
const stripeintance = new stripe(process.env.Secret_key);

// Helper: build Stripe-safe HTTPS image URL
const getImageUrl = (product) => {
  const img = product.image || product.images?.[0] || product.imageUrl;
  if (!img) return null;
  if (img.startsWith("https://")) return img;
  if (img.startsWith("/")) return `${process.env.SERVER_URL}${img}`;
  return null;
};

// Helper: normalize purchased items array [{ productId, quantity }]
const normalizeItems = (rawItems) => {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .map((item) => ({
      productId: String(item.productId || item.product?._id || item.product || ""),
      quantity: Math.max(1, Number(item.quantity || 1)),
    }))
    .filter((item) => mongoose.Types.ObjectId.isValid(item.productId));
};

// Helper: roll back decremented stock if any subsequent item fails
const rollbackStockDecrements = async (decremented) => {
  await Promise.all(
    decremented.map(({ productId, quantity }) =>
      Product.findByIdAndUpdate(productId, { $inc: { stock: quantity } })
    )
  );
};

// Helper: atomically decrement stock for all purchased items; prevents stock < 0
const decrementPurchasedStock = async (items) => {
  const decremented = [];
  const updatedProducts = [];

  for (const { productId, quantity } of items) {
    const qty = Math.max(1, Number(quantity || 1));

    const updated = await Product.findOneAndUpdate(
      { _id: productId, stock: { $gte: qty } },
      { $inc: { stock: -qty } },
      { new: true }
    );

    if (!updated) {
      await rollbackStockDecrements(decremented);
      const existing = await Product.findById(productId).select("name stock");
      if (!existing) {
        return {
          ok: false,
          status: 404,
          message: "Purchased product no longer exists.",
        };
      }
      return {
        ok: false,
        status: 400,
        message: `${existing.name} is out of stock.`,
      };
    }

    decremented.push({ productId, quantity: qty });
    updatedProducts.push(updated);
  }

  return { ok: true, decremented, updatedProducts };
};

// ============================================
// CREATE PAYMENT INTENT
// ============================================
export const paymentIntrgration = async (req, res) => {
  try {
    const { amount, currency = "inr", metadata = {}, productId, items } = req.body;
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({
        message: "Please provide a valid amount",
      });
    }

    if (!stripeintance) {
      return res.status(400).json({ message: "Stripe is not configured" });
    }

    // Validate stock if productId or items are supplied
    const requestedItems = normalizeItems(
      items || (productId ? [{ productId, quantity: 1 }] : [])
    );

    for (const item of requestedItems) {
      const product = await Product.findById(item.productId);
      if (!product) {
        return res.status(404).json({
          success: false,
          message: "Product not found.",
        });
      }
      if (Number(product.stock ?? 0) < item.quantity) {
        return res.status(400).json({
          success: false,
          message:
            Number(product.stock ?? 0) <= 0
              ? `${product.name} is out of stock.`
              : `Only ${product.stock} unit(s) of ${product.name} available in stock.`,
        });
      }
    }

    const finalAmount = Math.round(numericAmount * 100);

    const intentMetadata = {
      ...metadata,
      ...(req.userId && { userId: String(req.userId) }),
      ...(requestedItems.length > 0 && {
        items: JSON.stringify(requestedItems),
      }),
    };

    const paymentintent = await stripeintance.paymentIntents.create({
      amount: finalAmount,
      currency,
      automatic_payment_methods: { enabled: true },
      ...(Object.keys(intentMetadata).length > 0 && { metadata: intentMetadata }),
    });

    res.status(201).json({
      success: true,
      ClientSecret: paymentintent.client_secret,
      paymentintent: paymentintent.id,
      currency: paymentintent.currency,
      amount: paymentintent.amount,
    });
  } catch (error) {
    res.status(500).json({ message: "Internal server error", error: error.message });
  }
};

// ============================================
// CREATE STRIPE CHECKOUT SESSION
// ============================================
export const checkout = async (req, res) => {
  try {
    const { amount } = req.body;
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ message: "Please provide a valid amount" });
    }

    if (!stripeintance) {
      return res.status(400).json({ message: "Stripe is not configured" });
    }

    const cart = await Cart.findOne({ user: req.userId }).populate("items.product");

    if (!cart || cart.items.length === 0) {
      return res.status(400).json({ message: "Your cart is empty" });
    }

    // Reject checkout if any item is missing or out of stock
    for (const item of cart.items) {
      const p = item.product;
      const qty = Math.max(1, Number(item.quantity || 1));

      if (!p) {
        return res.status(400).json({
          success: false,
          message: "One or more products in your cart are no longer available.",
        });
      }

      if (Number(p.stock ?? 0) <= 0) {
        return res.status(400).json({
          success: false,
          message: `${p.name} is out of stock.`,
        });
      }

      if (Number(p.stock ?? 0) < qty) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for ${p.name}. Only ${p.stock} left.`,
        });
      }
    }

    const line_items = cart.items.map((item) => {
      const p = item.product;
      const imageUrl = getImageUrl(p);
      const description = p.description || p.desc;

      return {
        price_data: {
          currency: "inr",
          product_data: {
            name: p.name,
            ...(description && { description: String(description).slice(0, 300) }),
            ...(imageUrl && { images: [imageUrl] }),
          },
          unit_amount: Math.round(p.price * 100),
        },
        quantity: item.quantity,
      };
    });

    const purchasedItemsMeta = cart.items.map((item) => ({
      productId: String(item.product._id),
      quantity: Math.max(1, Number(item.quantity || 1)),
    }));
    const itemsJson = JSON.stringify(purchasedItemsMeta);

    const rawClientUrl = (
      req.headers.origin ||
      process.env.CLIENT_URL ||
      "http://localhost:5173"
    )
      .trim()
      .replace(/\/+$/, "");
    const clientUrl = /^https?:\/\//i.test(rawClientUrl)
      ? rawClientUrl
      : `https://${rawClientUrl}`;

    const session = await stripeintance.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items,
      mode: "payment",
      metadata: {
        userId: String(req.userId),
        ...(itemsJson.length <= 500 && { items: itemsJson }),
      },
      success_url: `${clientUrl}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/cart`,
    });

    return res.status(200).json({
      success: true,
      sessionId: session.id,
      url: session.url,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "cannot checkout", error: error.message });
  }
};

// ============================================
// VERIFY PAYMENT & DECREASE STOCK
// ============================================
export const verifyPayment = async (req, res) => {
  try {
    const sessionId = req.body.sessionId || req.body.session_id || req.query.session_id;
    const paymentIntentId =
      req.body.paymentIntentId || req.body.payment_intent_id || req.query.payment_intent_id;

    if (!sessionId && !paymentIntentId) {
      return res.status(400).json({
        success: false,
        message: "Payment sessionId or paymentIntentId is required.",
      });
    }

    let paymentRef = "";
    let amount = 0;
    let currency = "inr";
    let metadata = {};
    let stripeEmail = "";

    if (sessionId) {
      const session = await stripeintance.checkout.sessions.retrieve(sessionId);

      if (session.payment_status !== "paid") {
        return res.status(400).json({
          success: false,
          message: "Payment has not been completed.",
        });
      }

      paymentRef = session.id;
      amount = Number(session.amount_total || 0) / 100;
      currency = session.currency || "inr";
      metadata = session.metadata || {};
      stripeEmail = session.customer_details?.email || session.customer_email || "";
    } else {
      const intent = await stripeintance.paymentIntents.retrieve(paymentIntentId);

      if (intent.status !== "succeeded") {
        return res.status(400).json({
          success: false,
          message: "Payment has not succeeded.",
        });
      }

      paymentRef = intent.id;
      amount = Number(intent.amount || 0) / 100;
      currency = intent.currency || "inr";
      metadata = intent.metadata || {};
      stripeEmail = intent.receipt_email || "";
    }

    const ownerUserId = metadata.userId || req.userId;

    if (metadata.userId && req.userId && String(metadata.userId) !== String(req.userId)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to verify this payment.",
      });
    }

    // Idempotency: do not decrease stock twice for the same verified payment
    const existingPayment = await Payment.findOne({ paymentRef });
    if (existingPayment) {
      return res.status(200).json({
        success: true,
        alreadyVerified: true,
        message: "Payment already verified.",
        payment: existingPayment,
      });
    }

    // Resolve purchased items from Stripe metadata, request body, or user cart
    let itemsToDecrement = [];
    if (metadata.items) {
      try {
        itemsToDecrement = normalizeItems(JSON.parse(metadata.items));
      } catch {
        itemsToDecrement = [];
      }
    }

    if (itemsToDecrement.length === 0 && (req.body.items || req.body.productId)) {
      itemsToDecrement = normalizeItems(
        req.body.items || [{ productId: req.body.productId, quantity: req.body.quantity || 1 }]
      );
    }

    if (itemsToDecrement.length === 0 && ownerUserId) {
      const cart = await Cart.findOne({ user: ownerUserId });
      if (cart?.items?.length) {
        itemsToDecrement = normalizeItems(cart.items);
      }
    }

    if (itemsToDecrement.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No purchased products found for this payment.",
      });
    }

    // Atomically decrease stock while preventing stock < 0
    const stockResult = await decrementPurchasedStock(itemsToDecrement);
    if (!stockResult.ok) {
      return res.status(stockResult.status).json({
        success: false,
        message: stockResult.message,
      });
    }

    let paymentRecord;
    try {
      paymentRecord = await Payment.create({
        paymentRef,
        ...(ownerUserId && mongoose.Types.ObjectId.isValid(ownerUserId) && { user: ownerUserId }),
        amount,
        currency,
        status: "paid",
        items: stockResult.decremented.map(({ productId, quantity }) => ({
          product: productId,
          quantity,
        })),
      });
    } catch (err) {
      // Concurrent duplicate verification: roll back duplicate decrement and return existing
      if (err.code === 11000) {
        await rollbackStockDecrements(stockResult.decremented);
        const existing = await Payment.findOne({ paymentRef });
        return res.status(200).json({
          success: true,
          alreadyVerified: true,
          message: "Payment already verified.",
          payment: existing,
        });
      }
      await rollbackStockDecrements(stockResult.decremented);
      throw err;
    }

    // Clear user's cart after successful verification
    if (ownerUserId && mongoose.Types.ObjectId.isValid(ownerUserId)) {
      await Cart.findOneAndUpdate({ user: ownerUserId }, { $set: { items: [] } });
    }

    // Send payment confirmation email
    const customer =
      ownerUserId && mongoose.Types.ObjectId.isValid(ownerUserId)
        ? await CustomerModel.findById(ownerUserId).select("name email")
        : null;

    const recipientEmail = customer?.email || stripeEmail;
    const qtyByProductId = new Map(
      stockResult.decremented.map((d) => [String(d.productId), d.quantity])
    );

    await sendSafeMail(
      recipientEmail,
      "Payment Confirmed - VK Stitch Studio",
      buildPaymentEmail({
        name: customer?.name || "Customer",
        paymentRef,
        amount,
        items: stockResult.updatedProducts.map((p) => ({
          name: p.name,
          quantity: qtyByProductId.get(String(p._id)) || 1,
        })),
      })
    );

    return res.status(200).json({
      success: true,
      message: "Payment verified and product stock updated.",
      payment: paymentRecord,
      updatedProducts: stockResult.updatedProducts.map((p) => ({
        _id: p._id,
        name: p.name,
        stock: p.stock,
      })),
    });
  } catch (error) {
    console.error("verifyPayment error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to verify payment",
      error: error.message,
    });
  }
};
