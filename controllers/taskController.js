const { taskSchema, patchTaskSchema } = require("../validation/taskSchema");
// const pool = require("../db/pg-pool");
const prisma = require("../db/prisma");

exports.create = async (req, res) => {
  if (!req.body) req.body = {};

  const { error, value } = taskSchema.validate(req.body, { abortEarly: false });

  if (error) {
    return res.status(400).json({ message: error.message });
  }

  const task = await prisma.task.create({
    data: {
      title: value.title,
      isCompleted: value.isCompleted,
      priority: value.priority,
      userId: global.user_id,
    },
    select: {
      title: true,
      isCompleted: true,
      priority: true,
      id: true,
    },
  });

  // const result = await pool.query(
  //   `INSERT INTO tasks (title, is_completed, user_id)
  //    VALUES ($1, $2, $3)
  //    RETURNING id, title, is_completed`,
  //   [value.title, value.isCompleted, global.user_id],
  // );

  return res.status(201).json(task);
};

exports.index = async (req, res) => {
  // const result = await pool.query(
  //   `SELECT id, title, is_completed
  //    FROM tasks
  //    WHERE user_id = $1`,
  //   [global.user_id],
  // );

  // parse pagination parameters
  //parse page and limit from the url (default to page 1 and limit 10)
  // const page = parseInt(req.query.page) || 1;
  // const limit = parseInt(req.query.limit) || 10;
  const page = req.query.page === undefined ? 1 : parseInt(req.query.page);
  const limit = req.query.limit === undefined ? 10 : parseInt(req.query.limit);

  if (page < 1 || limit < 1 || limit > 100) {
    return res.status(400).json({
      message: "Invalid pagination parameters.",
    });
  }

  //calculate how many tasks to skip based on the current page
  const skip = (page - 1) * limit;

  //builds the where clause for the query based on the user_id and optional search query
  const whereClause = { userId: global.user_id };

  //If a search query is provided, add a filter to the where clause to only return tasks that contain the search term in the title (case-insensitive)
  if (req.query.find) {
    whereClause.title = {
      contains: req.query.find,
      mode: "insensitive",
    };
  }

  //Get tasks with pagination and eager loading
  const tasks = await prisma.task.findMany({
    where: whereClause,
    select: {
      id: true,
      title: true,
      isCompleted: true,
      priority: true,
      createdAt: true,
      User: {
        select: {
          name: true,
          email: true,
        },
      },
    },
    skip: skip,
    take: limit,
    orderBy: { createdAt: "desc" },
  });

  //If no tasks are found, return a 404 error
  // if (tasks.length === 0) {
  //   return res.status(404).json({
  //     message: "No task found for user",
  //   });
  // }

  //Get total number of tasks for user
  const totalTasks = await prisma.task.count({
    where: whereClause,
  });

  // building the pagination info
  const pagination = {
    page: page,
    limit: limit,
    total: totalTasks,
    pages: Math.ceil(totalTasks / limit),
    hasNext: page * limit < totalTasks,
    hasPrev: page > 1,
  };

  //returns the tasks and pagination info
  return res.status(200).json({
    tasks: tasks,
    pagination: pagination,
  });
};

exports.show = async (req, res) => {
  const taskId = parseInt(req.params?.id);
  if (!taskId) {
    return res.status(400).json({
      message: "The task ID passed is not valid.",
    });
  }

  // const result = await pool.query(
  //   `SELECT id, title, is_completed
  //    FROM tasks
  //    WHERE id = $1 AND user_id = $2`,
  //   [taskId, global.user_id],
  // );

  const result = await prisma.task.findUnique({
    where: {
      id: taskId,
      userId: global.user_id,
    },
    select: {
      title: true,
      isCompleted: true,
      id: true,
      User: {
        select: {
          name: true,
        },
      },
    },
  });

  if (!result) {
    return res.status(404).json({
      message: "No matching task exists.",
    });
  }
  return res.status(200).json(result);
};

exports.update = async (req, res, next) => {
  // if req.body is empty, replace with an empty object
  if (!req.body) req.body = {};

  // checks incoming data, error contains validation errors, value contains the validated data
  const { error, value } = patchTaskSchema.validate(req.body, {
    abortEarly: false,
  });

  if (error) {
    return res.status(400).json({
      message: error.message,
    });
  }

  // convert req.params.id to a number
  const taskId = parseInt(req.params?.id);

  if (!taskId) {
    return res.status(400).json({
      message: "The task ID passed is not valid.",
    });
  }

  try {
    const task = await prisma.task.update({
      data: value,
      where: {
        id: taskId,
        userId: global.user_id,
      },
      select: { title: true, isCompleted: true, id: true, priority: true },
    });

    return res.status(200).json(task);
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({
        message: "The task was not found.",
      });
    } else {
      return next(err); // Pass other errors to the global error handler
    }
  }
};

exports.deleteTask = async (req, res, next) => {
  const taskId = parseInt(req.params?.id);
  if (!taskId) {
    return res.status(400).json({
      message: "The task ID passed is not valid.",
    });
  }

  // const result = await pool.query(
  //   `DELETE FROM tasks
  //    WHERE id = $1 AND user_id = $2
  //    RETURNING id, title, is_completed`,
  //   [taskId, global.user_id],
  // );

  try {
    const task = await prisma.task.delete({
      where: {
        id: taskId,
        userId: global.user_id,
      },
      select: { title: true, isCompleted: true, id: true },
    });

    return res.status(200).json(task);
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({
        message: "The task was not found.",
      });
    } else {
      return next(err); // Pass other errors to the global error handler
    }
  }
};

// Bulk create with validation
exports.bulkCreate = async (req, res, next) => {
  const { tasks } = req.body;

  // Validate the tasks array
  if (!tasks || !Array.isArray(tasks) || tasks.length === 0) {
    return res.status(400).json({
      error: "Invalid request data. Expected an array of tasks.",
    });
  }

  // Validate all tasks before insertion
  const validTasks = [];
  for (const task of tasks) {
    const { error, value } = taskSchema.validate(task);
    if (error) {
      return res.status(400).json({
        error: "Validation failed",
        details: error.details,
      });
    }
    validTasks.push({
      title: value.title,
      isCompleted: value.isCompleted || false,
      priority: value.priority || "medium",
      userId: global.user_id,
    });
  }

  // Use createMany for batch insertion
  try {
    const result = await prisma.task.createMany({
      data: validTasks,
      skipDuplicates: false,
    });

    res.status(201).json({
      message: "success!",
      tasksCreated: result.count,
      totalRequested: validTasks.length,
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  create: exports.create,
  index: exports.index,
  show: exports.show,
  update: exports.update,
  deleteTask: exports.deleteTask,
  bulkCreate: exports.bulkCreate,
};
