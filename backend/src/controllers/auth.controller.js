const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const speakeasy = require("speakeasy");
const qrcode = require("qrcode");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

function makeToken(user) {
  return jwt.sign(
    { userId: user.id, username: user.username },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

// token i përkohshëm për login kur user ka 2FA ON
function make2FAToken(user) {
  return jwt.sign(
    { userId: user.id, stage: "2fa" },
    process.env.JWT_SECRET,
    { expiresIn: "5m" }
  );
}

function genBackupCodes(n = 10) {
  const codes = [];
  for (let i = 0; i < n; i++) {
    const a = Math.random().toString(36).slice(2, 6).toUpperCase();
    const b = Math.random().toString(36).slice(2, 6).toUpperCase();
    codes.push(`${a}-${b}`);
  }
  return codes;
}

async function hashBackupCodes(codes) {
  const hashes = [];
  for (const c of codes) {
    hashes.push(await bcrypt.hash(c, 12));
  }
  return hashes;
}

async function consumeBackupCode(userId, code) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.backupCodesHash) return { ok: false };

  let hashes;
  try {
    hashes = JSON.parse(user.backupCodesHash);
    if (!Array.isArray(hashes)) return { ok: false };
  } catch {
    return { ok: false };
  }

  for (let i = 0; i < hashes.length; i++) {
    const match = await bcrypt.compare(code, hashes[i]);
    if (match) {
      const newHashes = hashes.filter((_, idx) => idx !== i);
      await prisma.user.update({
        where: { id: userId },
        data: { backupCodesHash: JSON.stringify(newHashes) },
      });
      return { ok: true, remaining: newHashes.length };
    }
  }
  return { ok: false };
}

async function register(req, res) {
  try {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({ ok: false, message: "Missing fields" });
    }
    if (password.length < 6) {
      return res.status(400).json({ ok: false, message: "Password too short" });
    }

    const hashed = await bcrypt.hash(password, 12);

    const user = await prisma.user.create({
      data: { username, email, password: hashed },
      select: { id: true, username: true, email: true, createdAt: true },
    });

    const token = makeToken(user);
    return res.status(201).json({ ok: true, user, token });
  } catch (e) {
    if (String(e).includes("Unique constraint failed")) {
      return res.status(409).json({ ok: false, message: "Username or email already exists" });
    }
    return res.status(500).json({ ok: false, message: "Server error" });
  }
}

async function login(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ ok: false, message: "Missing fields" });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(401).json({ ok: false, message: "Invalid credentials" });

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ ok: false, message: "Invalid credentials" });

    const safeUser = { id: user.id, username: user.username, email: user.email, createdAt: user.createdAt };

    // ✅ nëse ka 2FA enabled -> mos jep JWT normal, jep 2faToken
    if (user.twoFAEnabled) {
      const twoFAToken = make2FAToken(user);
      return res.json({
        ok: true,
        requires2FA: true,
        twoFAToken,
        user: safeUser,
      });
    }

    const token = makeToken(safeUser);
    return res.json({ ok: true, user: safeUser, token });
  } catch {
    return res.status(500).json({ ok: false, message: "Server error" });
  }
}

async function me(req, res) {
  return res.json({ ok: true, user: req.user });
}

// =======================
// 2FA SETUP (logged-in)
// =======================
async function twoFASetup(req, res) {
  try {
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ ok: false, message: "Unauthorized" });

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(404).json({ ok: false, message: "User not found" });

    const secret = speakeasy.generateSecret({
      length: 20,
      name: `SecureChat (${user.email})`,
    });

    const backupCodes = genBackupCodes(10);
    const hashes = await hashBackupCodes(backupCodes);

    await prisma.user.update({
      where: { id: userId },
      data: {
        twoFASecret: secret.base32,
        twoFAEnabled: false,
        backupCodesHash: JSON.stringify(hashes),
      },
    });

    const qrDataUrl = await qrcode.toDataURL(secret.otpauth_url);

    return res.json({
      ok: true,
      qrDataUrl,
      manualKey: secret.base32,
      backupCodes, // ⚠️ shfaqen vetëm 1 herë në UI
    });
  } catch {
    return res.status(500).json({ ok: false, message: "Server error" });
  }
}

// =======================
// 2FA ENABLE (logged-in)
// body: { code }
// =======================
async function twoFAEnable(req, res) {
  try {
    const userId = req.user?.userId;
    const { code } = req.body;

    if (!userId) return res.status(401).json({ ok: false, message: "Unauthorized" });
    if (!code) return res.status(400).json({ ok: false, message: "Missing code" });

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user?.twoFASecret) return res.status(400).json({ ok: false, message: "Run setup first" });

    const valid = speakeasy.totp.verify({
      secret: user.twoFASecret,
      encoding: "base32",
      token: String(code).replace(/\s/g, ""),
      window: 1,
    });

    if (!valid) return res.status(400).json({ ok: false, message: "Invalid code" });

    await prisma.user.update({
      where: { id: userId },
      data: { twoFAEnabled: true },
    });

    return res.json({ ok: true, message: "2FA enabled" });
  } catch {
    return res.status(500).json({ ok: false, message: "Server error" });
  }
}

// =======================
// 2FA VERIFY (during login)
// body: { twoFAToken, code } OR { twoFAToken, backupCode }
// =======================
async function twoFAVerifyLogin(req, res) {
  try {
    const { twoFAToken, code, backupCode } = req.body;
    if (!twoFAToken) return res.status(400).json({ ok: false, message: "Missing twoFAToken" });

    let payload;
    try {
      payload = jwt.verify(twoFAToken, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ ok: false, message: "Invalid/expired twoFAToken" });
    }

    if (payload?.stage !== "2fa" || !payload?.userId) {
      return res.status(401).json({ ok: false, message: "Invalid twoFAToken" });
    }

    const user = await prisma.user.findUnique({ where: { id: payload.userId } });
    if (!user) return res.status(404).json({ ok: false, message: "User not found" });
    if (!user.twoFAEnabled) return res.status(400).json({ ok: false, message: "2FA is not enabled" });

    // verify backup code
    if (backupCode) {
      const c = String(backupCode).trim().toUpperCase();
      const r = await consumeBackupCode(user.id, c);
      if (!r.ok) return res.status(400).json({ ok: false, message: "Invalid backup code" });

      const safeUser = { id: user.id, username: user.username, email: user.email, createdAt: user.createdAt };
      const token = makeToken(safeUser);

      return res.json({ ok: true, token, user: safeUser, backupCodesRemaining: r.remaining });
    }

    // verify TOTP code
    if (!code) return res.status(400).json({ ok: false, message: "Missing code" });

    const valid = speakeasy.totp.verify({
      secret: user.twoFASecret,
      encoding: "base32",
      token: String(code).replace(/\s/g, ""),
      window: 1,
    });

    if (!valid) return res.status(400).json({ ok: false, message: "Invalid code" });

    const safeUser = { id: user.id, username: user.username, email: user.email, createdAt: user.createdAt };
    const token = makeToken(safeUser);

    return res.json({ ok: true, token, user: safeUser });
  } catch {
    return res.status(500).json({ ok: false, message: "Server error" });
  }
}

// =======================
// 2FA DISABLE (logged-in)
// body: { code }
// =======================
async function twoFADisable(req, res) {
  try {
    const userId = req.user?.userId;
    const { code } = req.body;

    if (!userId) return res.status(401).json({ ok: false, message: "Unauthorized" });
    if (!code) return res.status(400).json({ ok: false, message: "Missing code" });

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user?.twoFAEnabled || !user?.twoFASecret) {
      return res.status(400).json({ ok: false, message: "2FA not enabled" });
    }

    const valid = speakeasy.totp.verify({
      secret: user.twoFASecret,
      encoding: "base32",
      token: String(code).replace(/\s/g, ""),
      window: 1,
    });

    if (!valid) return res.status(400).json({ ok: false, message: "Invalid code" });

    await prisma.user.update({
      where: { id: userId },
      data: {
        twoFAEnabled: false,
        twoFASecret: null,
        backupCodesHash: null,
      },
    });

    return res.json({ ok: true, message: "2FA disabled" });
  } catch {
    return res.status(500).json({ ok: false, message: "Server error" });
  }
}

module.exports = {
  register,
  login,
  me,
  twoFASetup,
  twoFAEnable,
  twoFAVerifyLogin,
  twoFADisable,
};
