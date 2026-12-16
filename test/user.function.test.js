require("dotenv").config();
const request = require("supertest");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const prisma = require("../db/prisma");
let agent;
let saveRes;
const { app, server } = require("../app");

beforeAll(async () => {
  // clear database
  await prisma.task.deleteMany(); // delete all tasks
  await prisma.user.deleteMany(); // delete all users
  agent = request.agent(app);
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe("register a user ", () => {
  let saveRes = null; // we'll declare this out here, so that we can reference it in several tests

  let csrfToken;

  //checks that a user can successfully register
  it("46. it creates the user entry", async () => {
    const newUser = {
      name: "John Deere",
      email: "jdeere@example.com",
      password: "Pa$$word20",
    };
    // saveRes = await agent.post("/api/users/register").send(newUser);
    // bypass reCAPTCHA verification for testing
    saveRes = await agent
      .post("/api/users/register")
      .set("X-Recaptcha-Test", process.env.RECAPTCHA_BYPASS)
      .send(newUser);
    expect(saveRes.status).toBe(201);
  });

  //checks that the returned object has the expected name
  it("47. Registration returns an object with the expected name.", async () => {
    expect(saveRes.body.user.name).toBe("John Deere");
  });

  //checks that the returned object has a csrfToken
  it("48. Test that the returned object includes a csrfToken.", async () => {
    csrfToken = saveRes.body.csrfToken; // store the csrfToken for later use
    expect(saveRes.body.csrfToken).toBeDefined();
  });

  //checks that the user can logon
  it("49. You can logon as the newly registered user.", async () => {
    const user = {
      email: "jdeere@example.com",
      password: "Pa$$word20",
    };
    saveRes = await agent.post("/api/users/logon").send(user);
    expect(saveRes.status).toBe(200);
    csrfToken = saveRes.body.csrfToken; // store the csrfToken for later use
  });

  //checks that the user is logged in
  it("50. Verify that you are logged in: /api/tasks should not return a 401", async () => {
    saveRes = await agent.get("/api/tasks");
    expect(saveRes.status).not.toBe(401);
  });

  //checks that the user can log out
  it("51. Verify that you can log out.", async () => {
    saveRes = await agent
      .post("/api/users/logoff")
      .set("X-CSRF-Token", csrfToken);
    expect(saveRes.status).toBe(200);
  });

  //checks that the user is logged out
  it("52. Make sure that you are really logged out: /api/tasks should now return a 401", async () => {
    saveRes = await agent.get("/api/tasks");
    expect(saveRes.status).toBe(401);
  });
});
