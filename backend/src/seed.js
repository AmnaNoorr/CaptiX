import mongoose from "mongoose";
import dotenv from "dotenv";
import "./server.js";

dotenv.config();

const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/webrtc_app";

// Import the User model from server.js via mongoose.models
const User = mongoose.models.User;

async function seed() {
  try {
    await mongoose.connect(MONGO_URI);

    const demoUsers = [
      { username: "alice", password: "password123" },
      { username: "bob", password: "password123" },
      { username: "charlie", password: "password123" }
    ];

    for (const user of demoUsers) {
      const existing = await User.findOne({ username: user.username });
      if (!existing) {
        await User.create(user);
        console.log(`Created user: ${user.username}`);
      } else {
        console.log(`User already exists: ${user.username}`);
      }
    }

    console.log("Seeding complete.");
  } catch (err) {
    console.error("Seed error:", err);
  } finally {
    await mongoose.disconnect();
    process.exit(0);
  }
}

seed();


