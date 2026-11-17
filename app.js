import dotenv from "dotenv";
import express from "express";
import mongoose from "mongoose";
import { createClient } from "redis";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

app.use(express.json());

const client = await createClient()
  .on("error", (err) => console.log("Redis Client Error", err))
  .connect();

mongoose.connect(process.env.MONGO_URI);

const productSchema = new mongoose.Schema({
  name: String,
  description: String,
  price: Number,
  category: String,
  specs: Object,
});

const Product = mongoose.model("Product", productSchema);

app.get("/api/products", async (req, res) => {
  try {
    const key = generateCacheKey(req);

    const cachedProducts = await client.get(key);
    if (cachedProducts) {
      console.log("Cache hit");
      res.json(JSON.parse(cachedProducts));
      return;
    }
    console.log("Cache miss");

    const query = {};
    if (req.query.category) {
      query.category = req.query.category;
    }
    const products = await Product.find(query).lean();

    if (products.length) {
        await client.set(key, JSON.stringify(products));
    }

    res.json(products);
  } catch (error) {
    res.status(500).json({ error: "Internal Server Error" });
  }
});

function generateCacheKey(req) {
  const baseUrl = req.path.replace(/^\/+|\/+$/g, "").replace(/\//g, ":");
  const params = req.query;
  const sortedParams = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");

  return sortedParams ? `${baseUrl}:${sortedParams}` : baseUrl;
}

app.put('/api/products/:id', async (req, res) => {
    const productId = req.params.id;
    const updateData = req.body;

    const updatedProduct = await Product.findByIdAndUpdate(
        productId,
        { $set: updateData },
        { new: true }
    );

    if (!updatedProduct) {
        return res.status(404).json({
            success: false,
            message: 'Product not found',
        });
    }

    const listCacheKey = 'api:products*';
    const keys = await client.keys(listCacheKey);
    if (keys.length > 0) {
        await client.del(keys);
    }

    res.json({
        success: true,
        message: 'Product updated successfully',
    });
});

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
