const express = require("express");
// const pool = require("./db/pg-pool");
const prisma = require("./db/prisma");
const timeRouter = require("./routes/timeRoutes");

const userRoutes = require("./routes/userRoutes");

const notFound = require("./middleware/not-found");

const errorHandler = require("./middleware/error-handler");

const app = express();

// const authMiddleware = require("./middleware/auth");

const jwtMiddleware = require("./middleware/jwtMiddleware");

const taskRouter = require("./routes/taskRoutes");

const analyticsRoutes = require("./routes/analyticsRoutes");

const cookieParser = require("cookie-parser");

app.set("trust proxy", 1);
const helmet = require("helmet");
const { xss } = require("express-xss-sanitizer");
const rateLimiter = require("express-rate-limit");

// initialize global.user_id = null
// global.user_id = null;

//initialize global.users = [];
// global.users = [];

//initialize global.tasks = [];
// global.tasks = [];

app.use(
  rateLimiter({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per windowMs
  }),
);

app.use(helmet());

//Parse incoming JSON request bodies
// app.use(express.json());
app.use(express.json({ limit: "1mb" }));

app.use(cookieParser());

app.use(xss());

//Protect task routes
app.use("/api/tasks", jwtMiddleware, taskRouter);

app.use("/api", timeRouter);
//mount the user router at /api/users
app.use("/api/users", userRoutes);

app.use("/api/analytics", jwtMiddleware, analyticsRoutes);

app.get("/", (req, res) => {
  res.send("Hello, World!");
});

app.get("/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", db: "connected" });
  } catch (err) {
    res
      .status(500)
      .json({ status: "error", db: "not connected", error: err.message });
  }
});

app.post("/testpost", (req, res) => {
  res.status(200).json({
    message: "POST route works",
  });
});

//add a not-found middleware after your routes
app.use(notFound);

//add a error-handler middleware at the end
app.use(errorHandler);

// app.all("/{*splat}", (req, res) => {
//   res.status(404).json({
//     message: `No route found for ${req.method} ${req.path}`,
//   });
// });

const port = process.env.PORT || 3000;

const server = app.listen(port, (error) => {
  if (error) {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${port} is already in use.`);
    } else {
      console.error("Server startup error:", error);
    }
    process.exit(1);
    return;
  }

  console.log(`Server is listening on port ${port}...`);
});

let isShuttingDown = false;

async function shutdown(code = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log("Shutting down gracefully...");

  try {
    await new Promise((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
    console.log("HTTP server closed.");

    // Close all PostgreSQL connections after the HTTP server has stopped.
    // await pool.end();
    // console.log("PostgreSQL connection pool closed.");
    await prisma.$disconnect();
    console.log("Prisma disconnected");
  } catch (err) {
    console.error("Error during shutdown:", err);
    code = 1;
  } finally {
    process.exit(code);
  }
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

module.exports = { app, server };
