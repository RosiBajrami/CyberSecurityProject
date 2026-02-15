const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function listUsers(req, res) {
  try {
    const users = await prisma.user.findMany({
      select: { id: true, username: true, email: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    return res.json({ ok: true, users });
  } catch {
    return res.status(500).json({ ok: false, message: "Server error" });
  }
}

module.exports = { listUsers };
