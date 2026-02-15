const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();


function setupSocket(server) {
  const io = new Server(server, {
    cors: { origin: "http://localhost:5173", credentials: true },
  });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error("Missing token"));

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.user = { userId: decoded.userId, username: decoded.username };
      next();
    } catch {
      next(new Error("Invalid token"));
    }
  });

io.on("connection", (socket) => {
  console.log("Socket connected:", socket.id, "user:", socket.user);

  socket.on("join_room", ({ roomId }) => {
    if (!roomId) return;
    socket.join(roomId);
    console.log(socket.user.username, "joined room", roomId);
  });

socket.on("private_message", async (payload) => {
  try {
    const { roomId, nonce, cipher, time } = payload || {};
    if (!roomId || !nonce || !cipher || !time) return;

    // ruaj ciphertext në DB (serveri nuk e di tekstin)
    await prisma.message.create({
      data: {
        roomId,
        fromId: socket.user.userId,
        fromName: socket.user.username,
        nonceB64: nonce,
        cipherB64: cipher,
        time: new Date(time),
      },
    });

    io.to(roomId).emit("private_message", {
      roomId,
      from: { userId: socket.user.userId, username: socket.user.username },
      nonce,
      cipher,
      time,
    });
  } catch (e) {
    console.log("Save message failed:", e.message);
  }
});


  socket.on("disconnect", () => {
    console.log("Socket disconnected:", socket.id);
  });
});

}

module.exports = { setupSocket };
