const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { drizzle } = require("drizzle-orm/postgres-js");

function moduleLoader(mocks = {}) {
  const modules = new Map();
  function load(file) {
    const full = path.resolve(__dirname, "..", file);
    if (modules.has(full)) return modules.get(full);
    const exports = {};
    modules.set(full, exports);
    const compiled = ts.transpileModule(fs.readFileSync(full, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText;
    new Function("require", "exports", compiled)((id) => {
      if (id in mocks) return mocks[id];
      if (id in require("./helpers/logging.cjs")) return require("./helpers/logging.cjs")[id];
      if (id.startsWith("@/")) return load(`${id.slice(2)}.ts`);
      if (id.startsWith(".")) return load(path.resolve(path.dirname(full), `${id}.ts`));
      return require(id);
    }, exports);
    return exports;
  }
  return load;
}

const calendar = moduleLoader()("helper/adminRevenue.ts");

test("revenue covers thirty IST dates including today across year rollover and leap February", () => {
  for (const [now, start, end] of [
    ["2026-11-27T10:00:00Z", "2026-10-28T18:30:00.000Z", "2026-11-27T18:30:00.000Z"],
    ["2026-12-31T18:30:00Z", "2026-12-02T18:30:00.000Z", "2027-01-01T18:30:00.000Z"],
    ["2024-03-01T00:00:00+05:30", "2024-01-31T18:30:00.000Z", "2024-03-01T18:30:00.000Z"],
    ["2026-03-01T00:00:00+05:30", "2026-01-30T18:30:00.000Z", "2026-03-01T18:30:00.000Z"],
  ]) {
    const period = calendar.getRevenueRange(new Date(now));
    assert.equal(period.start.toISOString(), start);
    assert.equal(period.end.toISOString(), end);
    assert.equal(calendar.buildRevenueData(period, []).length, 30);
  }
});

test("today uses the IST midnight boundary with an exclusive next-day end", () => {
  const before = calendar.getIstTodayRange(new Date("2026-11-26T18:29:59.999Z"));
  const after = calendar.getIstTodayRange(new Date("2026-11-26T18:30:00.000Z"));
  assert.equal(before.start.toISOString(), "2026-11-25T18:30:00.000Z");
  assert.equal(before.end.toISOString(), after.start.toISOString());
  assert.equal(after.end.toISOString(), "2026-11-27T18:30:00.000Z");
});

test("daily series includes today's revenue, fills missing dates and preserves decimal totals", () => {
  const period = calendar.getRevenueRange(new Date("2026-11-27T10:00:00Z"));
  const result = calendar.buildRevenueData(period, [
    { date: "2026-11-27", total: "1499.50" },
    { date: "2026-10-29", total: "501" },
    { date: "2026-10-28", total: "999" },
    { date: "2026-11-28", total: "999" },
  ]);
  assert.equal(result.length, 30);
  assert.deepEqual(result[0], { date: "2026-10-29", revenue: 501 });
  assert.deepEqual(result[1], { date: "2026-10-30", revenue: 0 });
  assert.deepEqual(result.at(-1), { date: "2026-11-27", revenue: 1499.5 });
  assert.equal(result.reduce((total, row) => total + row.revenue, 0), 2000.5);
});

function setup(responses) {
  const queries = [];
  const cacheKeys = [];
  let authorized = true;
  const db = drizzle({
    options: { parsers: {}, serializers: {} },
    unsafe(query, params) {
      queries.push({ query, params });
      return { values: async () => responses.shift() || [] };
    },
  });
  const actions = moduleLoader({
    "@/lib/dbConfig": { db },
    "@/lib/adminAuth": { requireAdmin: async () => { if (!authorized) throw new Error("Forbidden"); } },
    "@/lib/redisCache": { cachedRedis: async (_namespace, key, _ttl, load) => { cacheKeys.push(key); return load(); } },
  })("actions/dashboardActions.ts");
  return { actions, queries, cacheKeys, deny: () => { authorized = false; } };
}

function assertPaymentRevenueQuery({ query, params }, start, end) {
  assert.match(query, /from "payment"/);
  assert.match(query, /"payment"\."status" = \$\d+/);
  assert.match(query, /"payment"\."currency" = \$\d+/);
  assert.deepEqual(params, [start, end, "completed", "INR"]);
  assert.match(query, /coalesce\("payment"\."transaction_date", "payment"\."created_at"\) >=/);
  assert.match(query, /coalesce\("payment"\."transaction_date", "payment"\."created_at"\) </);
  assert.match(query, /"amount_paid"/);
  assert.match(query, /"apple_price_milliunits" \/ 1000\.0/);
  assert.doesNotMatch(query, /workshop_registration|seminar_registrations|order_type/);
}

test("revenue action aggregates completed INR payments of all types over thirty IST dates through today", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-27T10:00:00Z") });
  const app = setup([[["2026-10-29", "2000.50"], ["2026-11-27", "501"]]]);
  const result = await app.actions.getRevenueData();
  assert.equal(app.queries.length, 1);
  assertPaymentRevenueQuery(app.queries[0], "2026-10-28T18:30:00.000Z", "2026-11-27T18:30:00.000Z");
  assert.match(app.queries[0].query, /at time zone 'UTC' at time zone 'Asia\/Kolkata'/);
  assert.match(app.queries[0].query, /group by/);
  assert.equal(result.length, 30);
  assert.deepEqual(result[0], { date: "2026-10-29", revenue: 2000.5 });
  assert.equal(result[1].revenue, 0);
  assert.deepEqual(result.at(-1), { date: "2026-11-27", revenue: 501 });
  assert.match(app.cacheKeys[0], /payments-inr-30days-v1:2026-10-28T18:30:00.000Z/);
});

test("today's revenue uses payment totals while registration cards retain their counts", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-27T10:00:00Z") });
  const app = setup([[[2]], [[3]], [[4]], [["2501.25"]]]);
  assert.deepEqual(await app.actions.getTodayStats(), {
    newUsers: 2, workshopRegistrations: 3, seminarRegistrations: 4, revenue: 2501.25,
  });
  assert.equal(app.queries.length, 4);
  assertPaymentRevenueQuery(app.queries[3], "2026-11-26T18:30:00.000Z", "2026-11-27T18:30:00.000Z");
});

test("authorization is required before accessing either revenue query or its cache", async () => {
  const app = setup([]);
  app.deny();
  assert.deepEqual(await app.actions.getRevenueData(), []);
  assert.equal((await app.actions.getTodayStats()).revenue, 0);
  assert.equal(app.queries.length, 0);
  assert.equal(app.cacheKeys.length, 0);
});
