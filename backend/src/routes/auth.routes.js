const router = require("express").Router();
const {
  register,
  login,
  me,
  twoFASetup,
  twoFAEnable,
  twoFAVerifyLogin,
  twoFADisable,
} = require("../controllers/auth.controller");
const { authRequired } = require("../middleware/auth.middleware");

router.post("/register", register);
router.post("/login", login);

// përdoret pasi të jesh loguar
router.get("/me", authRequired, me);

// 2FA (duhet të jesh loguar)
router.post("/2fa/setup", authRequired, twoFASetup);
router.post("/2fa/enable", authRequired, twoFAEnable);
router.post("/2fa/disable", authRequired, twoFADisable);

// 2FA verify gjatë login-it (nuk kërkon auth normale, por 2faToken)
router.post("/2fa/verify", twoFAVerifyLogin);

module.exports = router;
