
import express from "express";

import {
  addReview,
  getProductReviews,
  getAllReviews,
} from "../Controllers/ReviewController.js";

const router = express.Router();

// Get ALL reviews (Admin Reviews Panel / Home Page)
router.get("/", getAllReviews);

// Get reviews for a specific product
router.get("/:id/reviews", getProductReviews);

// Add a review (general or with productId in body)
router.post("/", addReview);

// Add a review to a specific product
router.post("/:id/reviews", addReview);

export default router;
