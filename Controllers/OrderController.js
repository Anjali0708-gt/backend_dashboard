import mongoose from "mongoose";
import OrderModel from "../Models/OrderModel.js";
import ProductModel from "../Models/ProductModel.js";

export const createOrder = async (req, res) => {
  const decremented = [];
  try {
    const rawItems = Array.isArray(req.body.items)
      ? req.body.items
      : req.body.productId
        ? [{ productId: req.body.productId, quantity: req.body.quantity || 1 }]
        : [];

    for (const item of rawItems) {
      const productId = String(item.productId || item.product?._id || item.product || "");
      const qty = Math.max(1, Number(item.quantity || 1));

      if (!mongoose.Types.ObjectId.isValid(productId)) {
        continue;
      }

      const updated = await ProductModel.findOneAndUpdate(
        { _id: productId, stock: { $gte: qty } },
        { $inc: { stock: -qty } },
        { new: true }
      );

      if (!updated) {
        await Promise.all(
          decremented.map((d) =>
            ProductModel.findByIdAndUpdate(d.productId, { $inc: { stock: d.qty } })
          )
        );
        const existing = await ProductModel.findById(productId).select("name");
        return res.status(400).json({
          success: false,
          message: existing
            ? `${existing.name} is out of stock.`
            : "Product not found.",
        });
      }

      decremented.push({ productId, qty });
    }

    const order = new OrderModel(req.body);
    order.remaining = order.amount - order.advance;

    await order.save();

    return res.status(201).json({
      message: "Order Created",
      order,
    });
  } catch (err) {
    if (decremented.length > 0) {
      await Promise.all(
        decremented.map((d) =>
          ProductModel.findByIdAndUpdate(d.productId, { $inc: { stock: d.qty } })
        )
      );
    }
    console.log(err);

    return res.status(500).json({
      message: "Server Error",
    });
  }
};
export const getOrders = async(req,res)=>{

    try{

        const orders = await OrderModel.find();

        return res.status(200).json({
            orders
        });

    }

    catch(err){

        return res.status(500).json({
            message:"Server Error"
        });

    }


}


export const getOrderById = async (req, res) => {
  try {
    const { id } = req.params;

    const order = await OrderModel.findById(id);

    if (!order) {
      return res.status(404).json({
        message: "Order not found",
      });
    }

    res.status(200).json(order);
  } catch (error) {
    console.log(error.message);

    res.status(500).json({
      message: "Server Error",
    });
  }
};
export const updateOrder = async(req,res)=>{

    try{

        const id = req.params.id;

        const order = await OrderModel.findByIdAndUpdate(
            id,
            req.body,
            {new:true}
        );

        return res.status(200).json({
            message:"Order Updated",
            order
        });

    }

    catch(err){

        return res.status(500).json({
            message:"Server Error"
        });

    }

}

export const deleteOrder = async(req,res)=>{

    try{

        const id = req.params.id;

        await OrderModel.findByIdAndDelete(id);

        return res.status(200).json({
            message:"Order Deleted"
        });

    }

    catch(err){

        return res.status(500).json({
            message:"Server Error"
        });

    }

}