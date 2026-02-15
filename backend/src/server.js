require("dotenv").config();
const express = require("express");
const cors = require("cors");
const http = require("http");

const authRoutes = require("./routes/auth.routes");
const usersRoutes = require("./routes/users.routes");
const filesRoutes = require("./routes/files.routes");
const messagesRoutes = require("./routes/messages.routes");

const { setupSocket } = require("./socket");

const app = express();

app.use(
  cors({
    origin: "http://localhost:5173",
    credentials: true,
    exposedHeaders: ["X-Nonce-B64", "X-Original-Name"],
  })
);

app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/files", filesRoutes);
app.use("/api/messages", messagesRoutes);

app.get("/api/health", (req, res) => {
  res.json({ ok: true, message: "Backend is running" });
});

const server = http.createServer(app);
setupSocket(server);

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`));
