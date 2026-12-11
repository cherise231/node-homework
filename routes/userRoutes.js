const express = require("express");

const router = express.Router();

const jwtMiddleware = require("../middleware/jwtMiddleware");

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
router.post("/logoff", jwtMiddleware, logoff);
router.get("/:id", jwtMiddleware, show);

module.exports = router;
