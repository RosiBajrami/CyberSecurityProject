const router = require("express").Router();
const multer = require("multer");
const path = require("path");
const { authRequired } = require("../middleware/auth.middleware");
const { uploadEncrypted, downloadEncrypted } = require("../controllers/files.controller");

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(process.cwd(), "uploads")),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(16).slice(2)}.bin`),
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
});


router.post("/upload", authRequired, upload.single("cipher"), uploadEncrypted);
router.use((err, req, res, next) => {
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ ok: false, message: "File too large. Max 20MB." });
  }
  next(err);
});


// download is one-time + token-based (no auth required because token is the access)
router.get("/:id/download", downloadEncrypted);

module.exports = router;
