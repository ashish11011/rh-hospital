const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const records = [
  {
    id: "1",
    workshopId: "a",
    email: "member@example.com",
    paymentStatus: "completed",
  },
  {
    id: "2",
    workshopId: "a",
    email: "MEMBER@example.com",
    paymentStatus: "completed",
  },
  {
    id: "3",
    workshopId: "a",
    email: "member@example.com",
    paymentStatus: "pending",
  },
  {
    id: "4",
    workshopId: "a",
    email: "member@example.com",
    paymentStatus: "failed",
  },
  {
    id: "5",
    workshopId: "b",
    email: "member@example.com",
    paymentStatus: "completed",
  },
  {
    id: "6",
    workshopId: "a",
    email: "other@example.com",
    paymentStatus: "completed",
  },
];

function setup(authorized = true) {
  let reads = 0;
  const columns = Object.fromEntries(
    ["id", "workshopId", "email", "paymentStatus", "createdAt"].map((name) => [
      name,
      name,
    ]),
  );
  const mocks = {
    ...require("./helpers/logging.cjs"),
    "@/db/index": { workshopRegistration: columns, workshop: {} },
    "@/lib/adminAuth": {
      requireAdmin: async (permission) => {
        assert.equal(permission, "full");
        if (!authorized) throw new Error("Unauthorized");
      },
    },
    "drizzle-orm": {
      eq: (column, value) => (row) => row[column] === value,
      ilike: (column, value) => (row) =>
        row[column].toLowerCase().includes(value.slice(1, -1).toLowerCase()),
      and:
        (...conditions) =>
        (row) =>
          conditions.every((condition) => condition(row)),
      count: () => "count",
      desc: () => null,
    },
    "@/lib/dbConfig": {
      db: {
        select: (fields) => {
          reads++;
          let rows = records;
          let offset = 0;
          let limit = records.length;
          const query = {
            from: () => query,
            leftJoin: () => query,
            where: (predicate) => {
              rows = rows.filter(predicate);
              return query;
            },
            limit: (value) => {
              limit = value;
              return query;
            },
            offset: (value) => {
              offset = value;
              return query;
            },
            orderBy: () => query,
            then: (resolve, reject) =>
              Promise.resolve(
                fields.value === "count"
                  ? [{ value: rows.length }]
                  : rows.slice(offset, offset + limit),
              ).then(resolve, reject),
          };
          return query;
        },
      },
    },
  };
  const compiled = ts.transpileModule(
    fs.readFileSync(
      path.join(__dirname, "../actions/registrationActions.ts"),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    assert.ok(name in mocks, `Unexpected dependency: ${name}`);
    return mocks[name];
  }, exports);
  return { actions: exports, reads: () => reads };
}

for (const paymentStatus of ["completed", "pending", "failed"]) {
  test(`${paymentStatus} combines with workshop/email filters for rows, total and export`, async () => {
    const { actions } = setup();
    const expected =
      paymentStatus === "completed"
        ? ["1", "2"]
        : [paymentStatus === "pending" ? "3" : "4"];
    const result = await actions.getRegistrations({
      workshopId: "a",
      emailFilter: "member",
      paymentStatus,
      limit: 1,
    });
    assert.deepEqual(
      result.data.map((row) => row.id),
      expected.slice(0, 1),
    );
    assert.equal(result.total, expected.length);
    const exported = await actions.getAllRegistrations(
      "a",
      paymentStatus,
      "member",
    );
    assert.deepEqual(
      exported.map((row) => row.id),
      expected,
    );
  });
}

test("pagination retains the status filter and counts all matching registrations", async () => {
  const { actions } = setup();
  const result = await actions.getRegistrations({
    workshopId: "a",
    emailFilter: "member",
    paymentStatus: "completed",
    page: 2,
    limit: 1,
  });
  assert.deepEqual(
    result.data.map((row) => row.id),
    ["2"],
  );
  assert.equal(result.total, 2);
});

test("All Statuses restores every status and unsupported values do not filter", async () => {
  const { actions } = setup();
  for (const paymentStatus of ["", "invalid"]) {
    const result = await actions.getRegistrations({
      workshopId: "a",
      paymentStatus,
    });
    assert.equal(result.total, 5);
    assert.equal(result.data.length, 5);
  }
  assert.equal((await actions.getAllRegistrations()).length, records.length);
  assert.equal((await actions.getAllRegistrations("a")).length, 5);
});

test("an unmatched filter returns no rows and a zero total", async () => {
  const { actions } = setup();
  assert.deepEqual(
    await actions.getRegistrations({
      workshopId: "b",
      paymentStatus: "failed",
    }),
    { data: [], total: 0 },
  );
});

test("listing and export still reject unauthorized users before querying", async () => {
  const { actions, reads } = setup(false);
  assert.deepEqual(
    await actions.getRegistrations({ paymentStatus: "completed" }),
    { data: [], total: 0 },
  );
  assert.deepEqual(await actions.getAllRegistrations("a", "completed"), []);
  assert.equal(reads(), 0);
});
