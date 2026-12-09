import dotenv from "dotenv";
import express from "express";
import mongoose from "mongoose";
import { createClient } from "redis";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

app.use(express.json());

const client = createClient({
  url: process.env.REDIS_URL || "redis://127.0.0.1:6379",
  socket: {
    reconnectStrategy: false,
  },
});

let redisReady = false;
client.on("error", (err) => {
  redisReady = false;
  console.error("Redis unavailable; continuing without cache:", err.message);
});

try {
  await client.connect();
  redisReady = true;
  console.log("Connected to Redis");
} catch (error) {
  console.error("Could not connect to Redis; continuing without cache:", error.message);
}

try {
  await mongoose.connect(process.env.MONGO_URI);
  console.log("Connected to MongoDB");
} catch (error) {
  console.error("Could not connect to MongoDB:", error.message);
  process.exit(1);
}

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

    const cachedProducts = redisReady ? await client.get(key) : null;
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

    if (redisReady && products.length) {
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
    if (redisReady) {
        const keys = await client.keys(listCacheKey);
        if (keys.length > 0) {
            await client.del(keys);
        }
    }

    res.json({
        success: true,
        message: 'Product updated successfully',
    });
});

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
