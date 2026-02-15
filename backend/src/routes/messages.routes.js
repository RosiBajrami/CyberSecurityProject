const router = require("express").Router();
const { PrismaClient } = require("@prisma/client");
const { authRequired } = require("../middleware/auth.middleware");

const prisma = new PrismaClient();

// GET /api/messages/:roomId
router.get("/:roomId", authRequired, async (req, res) => {
  try {
    const { roomId } = req.params;

    const messages = await prisma.message.findMany({
      where: { roomId },
      orderBy: { time: "asc" },
      take: 200,
      select: {
        nonceB64: true,
        cipherB64: true,
        time: true,
        fromName: true,
      },
    });

    return res.json({
      ok: true,
      messages: messages.map((m) => ({
        nonce: m.nonceB64,
        cipher: m.cipherB64,
        time: m.time,
        from: { username: m.fromName },
      })),
    });
  } catch (e) {
    return res.status(500).json({ ok: false, message: e.message || "Server error" });
  }
});

module.exports = router;
