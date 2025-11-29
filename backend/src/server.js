import express from "express";
import http from "http";
import cors from "cors";
import { Server as SocketIOServer } from "socket.io";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.use(cors());
app.use(express.json());

const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/webrtc_app";
mongoose
  .connect(MONGO_URI)
  .then(() => console.log("MongoDB connected"))
  .catch((err) => console.error("MongoDB connection error:", err));

// Basic User model for demonstration
const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    socketId: { type: String, default: null }
  },
  { timestamps: true }
);

const User = mongoose.model("User", userSchema);

app.get("/", (req, res) => {
  res.json({ status: "ok", message: "WebRTC signaling server running" });
});

// Auth & user APIs
app.post("/api/register", async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: "username and password are required" });
  }
  try {
    const existing = await User.findOne({ username });
    if (existing) {
      return res.status(409).json({ error: "username already exists" });
    }
    await User.create({ username, password });
    return res.json({ success: true });
  } catch (err) {
    console.error("Register error", err);
    return res.status(500).json({ error: "internal error" });
  }
});

app.post("/api/login", async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: "username and password are required" });
  }
  try {
    const user = await User.findOne({ username });
    if (!user || user.password !== password) {
      return res.status(401).json({ error: "invalid credentials" });
    }
    return res.json({ success: true, user: { username: user.username } });
  } catch (err) {
    console.error("Login error", err);
    return res.status(500).json({ error: "internal error" });
  }
});

app.get("/api/users", async (req, res) => {
  try {
    const users = await User.find({}, { username: 1, socketId: 1, _id: 0 });
    return res.json({ users });
  } catch (err) {
    console.error("Get users error", err);
    return res.status(500).json({ error: "internal error" });
  }
});

// WebRTC signaling via Socket.io (by username)
io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);

  socket.on("register", async ({ username }) => {
    if (!username) return;
    await User.findOneAndUpdate(
      { username },
      { username, socketId: socket.id },
      { upsert: true, new: true }
    );
  });

  socket.on("call-user", async ({ calleeUsername, offer, fromUsername }) => {
    if (!calleeUsername || !offer || !fromUsername) return;
    try {
      const callee = await User.findOne({ username: calleeUsername, socketId: { $ne: null } });
      if (!callee) {
        socket.emit("call-error", { message: "User not online or does not exist" });
        return;
      }
      io.to(callee.socketId).emit("incoming-call", {
        fromUsername,
        offer
      });
    } catch (err) {
      console.error("call-user error", err);
      socket.emit("call-error", { message: "Internal error" });
    }
  });

  socket.on("answer-call", async ({ callerUsername, answer, fromUsername }) => {
    if (!callerUsername || !answer || !fromUsername) return;
    try {
      const caller = await User.findOne({ username: callerUsername, socketId: { $ne: null } });
      if (!caller) return;
      io.to(caller.socketId).emit("call-answered", {
        fromUsername,
        answer
      });
    } catch (err) {
      console.error("answer-call error", err);
    }
  });

  socket.on("ice-candidate", async ({ targetUsername, candidate, fromUsername }) => {
    if (!targetUsername || !candidate || !fromUsername) return;
    try {
      const target = await User.findOne({ username: targetUsername, socketId: { $ne: null } });
      if (!target) return;
      io.to(target.socketId).emit("ice-candidate", {
        fromUsername,
        candidate
      });
    } catch (err) {
      console.error("ice-candidate error", err);
    }
  });

  socket.on("disconnect", async () => {
    console.log("Client disconnected:", socket.id);
    await User.findOneAndUpdate(
      { socketId: socket.id },
      { socketId: null }
    );
  });
});

const PORT = process.env.PORT || 4000;

server.listen(PORT, () => {
  console.log(`Signaling server listening on port ${PORT}`);
});

