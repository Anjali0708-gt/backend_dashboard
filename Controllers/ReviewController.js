
import Review from "../Models/ReviewModel.js";
import Product from "../Models/ProductModel.js";

// =====================================
// GET ALL REVIEWS (Admin / Home / Gallery)
// =====================================
export const getAllReviews = async (req, res) => {
  try {
    const reviews = await Review.find()
      .populate("product", "name image")
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      totalReviews: reviews.length,
      reviews,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// =====================================
// ADD REVIEW
// =====================================
export const addReview = async (req, res) => {
  try {
    const id = req.params.id || req.body.productId || req.body.product;
    const { user, email, rating, comment } = req.body;

    // Validate required fields
    if (
      !user?.trim() ||
      rating === undefined ||
      rating === null ||
      !comment?.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "User, rating and comment are required.",
      });
    }

    // Validate rating
    const numericRating = Number(rating);

    if (
      !Number.isInteger(numericRating) ||
      numericRating < 1 ||
      numericRating > 5
    ) {
      return res.status(400).json({
        success: false,
        message: "Rating must be an integer between 1 and 5.",
      });
    }

    // Validate email if provided
    const normalizedEmail = email
      ? email.trim().toLowerCase()
      : "";

    if (
      normalizedEmail &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address.",
      });
    }

    let productId = null;
    if (id && id !== "general") {
      const productExists = await Product.findById(id);
      if (productExists) {
        productId = productExists._id;
      }
    }

    // Create review
    const review = await Review.create({
      product: productId,
      user: user.trim(),
      email: normalizedEmail,
      rating: numericRating,
      comment: comment.trim(),
    });

    const populatedReview = await Review.findById(review._id).populate(
      "product",
      "name image"
    );

    res.status(201).json({
      success: true,
      message: "Review added successfully.",
      review: populatedReview || review,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// =====================================
// GET REVIEWS OF A PARTICULAR PRODUCT
// =====================================
export const getProductReviews = async (req, res) => {
  try {
    const { id } = req.params;

    // Check product
    const productExists = await Product.findById(id);

    if (!productExists) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    const reviews = await Review.find({
      product: id,
    }).sort({
      createdAt: -1,
    });

    // Calculate average rating
    const avgRating =
      reviews.length > 0
        ? (
            reviews.reduce(
              (sum, review) => sum + review.rating,
              0
            ) / reviews.length
          ).toFixed(1)
        : "No reviews";

    res.status(200).json({
      success: true,
      totalReviews: reviews.length,
      avgRating,
      reviews,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
