const router = require("express").Router();
const { authRequired } = require("../middleware/auth.middleware");
const { listUsers } = require("../controllers/users.controller");

router.get("/", authRequired, listUsers);

module.exports = router;
