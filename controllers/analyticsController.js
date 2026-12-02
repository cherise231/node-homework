const prisma = require("../db/prisma");

const getUserAnalytics = async (req, res, next) => {
  try {
    // Parse and validate user ID
    const userId = parseInt(req.params.id);
    if (isNaN(userId)) {
      return res.status(400).json({
        message: "Invalid user ID.",
      });
    }

    //check if the user exists
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      return res.status(404).json({
        message: "User not found.",
      });
    }

    // Use groupBy to count tasks by completion status
    const taskStats = await prisma.task.groupBy({
      by: ["isCompleted"],
      where: { userId },
      _count: {
        id: true,
      },
    });

    // Include recent task activity with eager loading
    const recentTasks = await prisma.task.findMany({
      where: { userId },
      select: {
        id: true,
        title: true,
        isCompleted: true,
        priority: true,
        createdAt: true,
        userId: true,
        User: {
          select: { name: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    // Calculate weekly progress using groupBy
    // First, calculate the date from one week ago
    // Use new Date() and setDate() to subtract 7 days

    //Gets current date and time
    const oneWeekAgo = new Date();
    // gets the day of the month and subtracts 7 days from it.
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

    // Then use groupBy with a where clause filtering by createdAt >= oneWeekAgo
    const weeklyProgress = await prisma.task.groupBy({
      by: ["createdAt"],
      where: {
        userId,
        createdAt: { gte: oneWeekAgo },
      },
      _count: { id: true },
    });

    // Return response with taskStats, recentTasks, and weeklyProgress
    res.status(200).json({
      //returns the three properties
      taskStats,
      recentTasks,
      weeklyProgress,
    });
  } catch (err) {
    return next(err);
  }
};

const getUsersWithStats = async (req, res, next) => {
  try {
    // parse pagination parameters
    //parse page and limit from the url (default to page 1 and limit 10)
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;

    if (page < 1 || limit < 1 || limit > 100) {
      return res.status(400).json({
        message: "Invalid pagination parameters.",
      });
    }

    //calculate how many tasks to skip based on the current page
    const skip = (page - 1) * limit;

    const usersRaw = await prisma.user.findMany({
      include: {
        Task: {
          where: { isCompleted: false },
          select: { id: true },
          take: 5,
        },
        _count: {
          select: {
            Task: true,
          },
        },
      },
      skip: skip,
      take: limit,
      orderBy: { createdAt: "desc" },
    });

    // Transform to only include the fields we want
    const users = usersRaw.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
      _count: user._count,
      Task: user.Task,
    }));

    // Get total count for pagination
    const totalUsers = await prisma.user.count();

    // Build pagination object with page, limit, total, pages, hasNext, hasPrev
    // Hint: Use Math.ceil() for pages, compare page * limit with total for hasNext
    const pagination = {
      //current page number
      page: page,
      //number of users per page
      limit: limit,
      //get the total number of users in the database
      total: totalUsers,
      //calculates the total number of pages by dividing the total number of users by the limit and rounding up to the nearest whole number
      pages: Math.ceil(totalUsers / limit),
      //checks if the current page is multiplying the page number by the limit is less than the total number of users to determine if there is a next page
      hasNext: page * limit < totalUsers,
      //checks if the current page is greater than 1 to determine if there is a previous page
      hasPrev: page > 1,
    };
    // Return users and pagination
    res.status(200).json({
      users,
      pagination,
    });
  } catch (err) {
    return next(err);
  }
};

const searchTasks = async (req, res, next) => {
  //Gets the search query from the request query parameters
  const searchQuery = req.query.q;
  try {
    // Validate search query
    if (!searchQuery || searchQuery.trim().length < 2) {
      return res.status(400).json({
        error: "Search query must be at least 2 characters long",
      });
    }

    // Get limit from query (default to 20)
    //...parse from req.query
    const limit = parseInt(req.query.limit) || 20;
    const page = parseInt(req.query.page) || 1;
    if (page < 1 || limit < 1 || limit > 100) {
      return res.status(400).json({
        message: "Invalid pagination parameters.",
      });
    }

    // Construct search patterns outside the query for proper parameterization
    const searchPattern = `%${searchQuery}%`;
    const exactMatch = searchQuery;
    const startsWith = `${searchQuery}%`;

    // Use raw SQL for complex text search with parameterized queries
    const searchResults = await prisma.$queryRaw`
  SELECT 
    t.id,
    t.title,
    t.is_completed as "isCompleted",
    t.priority,
    t.created_at as "createdAt",
    t.user_id as "userId",
    u.name as "user_name"
  FROM tasks t
  JOIN users u ON t.user_id = u.id
  WHERE t.title ILIKE ${searchPattern} 
     OR u.name ILIKE ${searchPattern}
  ORDER BY 
    CASE 
      WHEN t.title ILIKE ${exactMatch} THEN 1
      WHEN t.title ILIKE ${startsWith} THEN 2
      WHEN t.title ILIKE ${searchPattern} THEN 3
      ELSE 4
    END,
    t.created_at DESC
  LIMIT ${parseInt(limit)}
`;

    // Return results with query and count
    // The test expects results array, query string, and count number
    res.status(200).json({
      // return the response object
      results: searchResults,
      query: searchQuery,
      count: searchResults.length,
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  getUserAnalytics,
  getUsersWithStats,
  searchTasks,
};
