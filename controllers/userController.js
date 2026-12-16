const crypto = require("crypto");
const util = require("util");
const scrypt = util.promisify(crypto.scrypt);

const { userSchema } = require("../validation/userSchema");
// const pool = require("../db/pg-pool");
const prisma = require("../db/prisma");

const { randomUUID } = require("crypto");
const jwt = require("jsonwebtoken");

const { StatusCodes } = require("http-status-codes");
const cookieFlags = (req) => {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production", // only when HTTPS is available
    sameSite: "Strict",
  };
};

const setJwtCookie = (req, res, user) => {
  // Sign JWT
  const payload = { id: user.id, csrfToken: randomUUID() };
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "1h" }); // 1 hour expiration
  // Set cookie.  Note that the cookie flags have to be different in production and in test.
  res.cookie("jwt", token, { ...cookieFlags(req), maxAge: 3600000 }); // 1 hour expiration
  return payload.csrfToken; // this is needed in the body returned by logon() or register()
};

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = await scrypt(password, salt, 64);
  return `${salt}:${derivedKey.toString("hex")}`;
}

async function comparePassword(inputPassword, storedHash) {
  const [salt, key] = storedHash.split(":");
  const keyBuffer = Buffer.from(key, "hex");
  const derivedKey = await scrypt(inputPassword, salt, 64);
  return crypto.timingSafeEqual(keyBuffer, derivedKey);
}

async function register(req, res, next) {
  if (!req.body) req.body = {};

  // reCAPTCHA verification
  let isPerson = false;
  if (req.body.recaptchaToken) {
    const token = req.body.recaptchaToken;
    const params = new URLSearchParams();
    params.append("secret", process.env.RECAPTCHA_SECRET);
    params.append("response", token);
    params.append("remoteip", req.ip);
    const response = await fetch(
      // might throw an error that would cause a 500 from the error handler
      "https://www.google.com/recaptcha/api/siteverify",
      {
        method: "POST",
        body: params.toString(),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      },
    );
    const data = await response.json();
    if (data.success) isPerson = true;
    delete req.body.recaptchaToken;
  } else if (
    process.env.RECAPTCHA_BYPASS &&
    req.get("X-Recaptcha-Test") === process.env.RECAPTCHA_BYPASS
  ) {
    // might be a test environment
    isPerson = true;
  }
  if (!isPerson) {
    return res
      .status(StatusCodes.BAD_REQUEST)
      .json({
        message: "Bot verification failed. Please complete the reCAPTCHA.",
      });
  }

  const { error, value } = userSchema.validate(req.body, {
    abortEarly: false,
  });

  if (error) return res.status(400).json({ message: error.message });

  value.hashedPassword = await hashPassword(value.password);
  delete value.password; // Remove the plain password from the object

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Create user account (similar to Assignment 6, but using tx instead of prisma)
      const newUser = await tx.user.create({
        data: {
          email: value.email,
          name: value.name,
          hashedPassword: value.hashedPassword,
        },

        select: {
          id: true,
          email: true,
          name: true,
          createdAt: true,
        },
      });

      // Create 3 welcome tasks using createMany
      const welcomeTaskData = [
        {
          title: "Complete your profile",
          userId: newUser.id,
          priority: "medium",
        },
        { title: "Add your first task", userId: newUser.id, priority: "high" },
        { title: "Explore the app", userId: newUser.id, priority: "low" },
      ];
      await tx.task.createMany({ data: welcomeTaskData });

      // Fetch the created tasks to return them
      const welcomeTasks = await tx.task.findMany({
        where: {
          userId: newUser.id,
          title: { in: welcomeTaskData.map((t) => t.title) },
        },
        select: {
          id: true,
          title: true,
          isCompleted: true,
          userId: true,
          priority: true,
        },
      });

      return { user: newUser, welcomeTasks };
    });

    // Store the user ID globally for session management (not secure for production)
    // global.user_id = result.user.id;
    const csrfToken = setJwtCookie(req, res, result.user);

    // Send response with status 201
    return res.status(201).json({
      user: {
        name: result.user.name,
        email: result.user.email,
      },
      csrfToken,
      // user: result.user,
      // welcomeTasks: result.welcomeTasks,
      // transactionStatus: "success",
    });
  } catch (err) {
    if (err.code === "P2002") {
      // send the appropriate error back -- the email was already registered
      return res.status(400).json({ error: "Email already registered" });
    } else {
      return next(err); // the error handler takes care of other errors
    }
  }
}

async function logon(req, res) {
  // logon an existing user
  //read email and password from req.body
  let { email, password } = req.body;

  // Joi validation always converts the email to lower case
  email = email.toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      name: true,
      email: true,
      hashedPassword: true,
    },
  });

  if (!user) {
    return res.status(401).json({
      message: "Invalid email or password.",
    });
  }

  const goodCredentials = await comparePassword(password, user.hashedPassword);

  if (!goodCredentials) {
    //If the email or passwords do not match, return status 401
    return res.status(401).json({
      message: "Invalid email or password.",
    });
  }
  //If the email and password match, set global.user id to that user
  // global.user_id = user.id;
  const csrfToken = setJwtCookie(req, res, user);

  //return status 200
  return res.status(200).json({
    //return JSON wit the user's name and email
    name: user.name,
    email: user.email,
    csrfToken,
  });
}

function logoff(req, res) {
  // logoff the current user
  //set global.user_id to null
  // global.user_id = null;
  res.clearCookie("jwt", cookieFlags(req));
  //return status 200
  return res.status(200).json({
    message: "User logged off successfully.",
  });
}

//show is added as an optional method to retrieve one user's info along with their most 5 incomplete tasks
exports.show = async (req, res) => {
  //gets the user ID from the url and converts it into a number
  const userId = parseInt(req.params.id);

  //check if the user ID is a valid number
  //If not a valid number, then return 400 bad request error
  if (isNaN(userId)) {
    return res.status(400).json({ error: "Invalid user ID" });
  }

  // checks if the requested user ID matches the currently logged-in user
  //If they do not match, then return 403 forbidden error
  // if (userId !== global.user_id) {
  //   return res.status(403).json({ error: "Forbidden" });
  // }

  //Find the user in the database using Prisma
  const user = await prisma.user.findUnique({
    //Find the user with the matching ID
    where: { id: userId },

    //Select only the user information we want to return
    //This prevents sensitive info like hashedPassword from being returned
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,

      //eager loading: retrieves the user's related tasks
      // without needing a separate query for each task
      Task: {
        //only retrieves tasks that have not been completed
        where: { isCompleted: false },

        //selects only the task fields we want to return
        select: {
          id: true,
          title: true,
          priority: true,
          createdAt: true,
          //hashedPassword is not included in the task selection because it is not a field on the Task model
        },

        //sort tasks by creation date, newest first
        orderBy: { createdAt: "desc" },

        //only return the 5 most recent incomplete tasks
        take: 5,
      },
    },
  });

  // If no user is found with that ID, return a 404 not found error
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  // If the user is found, return their info and tasks with status 200
  res.status(200).json(user);
};

module.exports = {
  register,
  logon,
  logoff,
  show: exports.show,
  // show: show,
};
