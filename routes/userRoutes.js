const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/auth");

//import controller functions

const {
  register,
  logon,
  logoff,
  show,
} = require("../controllers/userController");

//set up the routes
router.post("/register", register);
router.post("/logon", logon);
router.post("/logoff", logoff);
router.get("/:id", authMiddleware, show);

module.exports = router;
