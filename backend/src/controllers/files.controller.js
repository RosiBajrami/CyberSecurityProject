const path = require("path");
const fs = require("fs");
const { PrismaClient } = require("@prisma/client");
const crypto = require("crypto");

const prisma = new PrismaClient();

function randomToken() {
  return crypto.randomBytes(32).toString("hex"); // 64 chars
}

async function uploadEncrypted(req, res) {
  try {
    if (!req.file) return res.status(400).json({ ok: false, message: "Missing cipher file" });

    const { originalName, nonceB64, mimeType, expiresMinutes } = req.body;
    if (!nonceB64) return res.status(400).json({ ok: false, message: "Missing nonceB64" });

    const mins = Number(expiresMinutes || 10);
    const safeMins = Number.isFinite(mins) && mins > 0 ? Math.min(mins, 60 * 24) : 10; // max 24h
    const expiresAt = new Date(Date.now() + safeMins * 60 * 1000);

    const shareToken = randomToken();

    const created = await prisma.file.create({
      data: {
        ownerId: req.user.userId,
        originalName: originalName || req.file.originalname,
        storedName: req.file.filename,
        nonceB64,
        mimeType: mimeType || req.file.mimetype,
        sizeBytes: req.file.size,
        shareToken,
        expiresAt,
      },
      select: { id: true, shareToken: true, expiresAt: true, usedOnce: true, originalName: true },
    });

    return res.status(201).json({
      ok: true,
      file: created,
      download: {
        // link one-time + expiration (token required)
        url: `http://localhost:${process.env.PORT || 4000}/api/files/${created.id}/download?token=${created.shareToken}`,
      },
    });
  } catch (e) {
    return res.status(500).json({ ok: false, message: "Server error" });
  }
}

async function downloadEncrypted(req, res) {
  try {
    const { id } = req.params;
    const token = req.query.token;

    if (!token) return res.status(400).json({ ok: false, message: "Missing token" });

    const file = await prisma.file.findUnique({ where: { id } });
    if (!file) return res.status(404).json({ ok: false, message: "File not found" });

    if (file.shareToken !== token) {
      return res.status(403).json({ ok: false, message: "Invalid token" });
    }

    if (file.usedOnce) {
      return res.status(410).json({ ok: false, message: "Link already used" });
    }

    if (new Date() > new Date(file.expiresAt)) {
      return res.status(410).json({ ok: false, message: "Link expired" });
    }

    const cipherPath = path.join(process.cwd(), "uploads", file.storedName);
    if (!fs.existsSync(cipherPath)) {
      return res.status(404).json({ ok: false, message: "Stored file missing" });
    }

    // Mark as used BEFORE sending (one-time link)
    await prisma.file.update({
      where: { id: file.id },
      data: { usedOnce: true },
    });

    // Send metadata + cipher bytes
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("X-Nonce-B64", file.nonceB64);
    res.setHeader("X-Original-Name", encodeURIComponent(file.originalName));

    return fs.createReadStream(cipherPath).pipe(res);
  } catch {
    return res.status(500).json({ ok: false, message: "Server error" });
  }
}

module.exports = { uploadEncrypted, downloadEncrypted };
