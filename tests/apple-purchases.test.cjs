const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, modules, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(
    fs.readFileSync(path.join(__dirname, "..", file), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  vm.runInNewContext(
    code,
    {
      exports,
      Buffer,
      URL,
      console,
      ...globals,
      require: (name) => {
        if (name in modules) return modules[name];
        if (name in require("./helpers/logging.cjs"))
          return require("./helpers/logging.cjs")[name];
        if (!(name in modules))
          throw new Error(`Unexpected dependency ${name}`);
        return modules[name];
      },
    },
    { filename: file },
  );
  return exports;
}
const buyerId = "10000000-0000-4000-8000-000000000001";
const courseId = "20000000-0000-4000-8000-000000000001";
const { sanitize } = load("lib/logging/shared.ts", {});
class ApplePurchaseError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function harness(options = {}) {
  const controls = {
    failQueue: false,
    failPaymentCommit: false,
    queueAttempts: 0,
    sends: [],
    logs: [],
  };
  const tables = Object.fromEntries(
    ["user", "course", "courseEnrolment", "payment"].map((name) => [
      name,
      new Proxy(
        { name },
        { get: (target, key) => (key === "name" ? name : { key }) },
      ),
    ]),
  );
  let rows = {
    user: [{ id: buyerId, email: "buyer@example.com", isActive: true }],
    course: [
      {
        id: courseId,
        slug: "nrpfornurses",
        title: "NRP",
        isActive: true,
        iosPrice: "1599.00",
        iosProductId: "nrpfornurses",
        ...options.course,
      },
    ],
    courseEnrolment: options.enrolments || [],
    payment: [],
  };
  let committedRows = structuredClone(rows);
  let serial = Promise.resolve();
  const db = {
    select: () => ({
      from: (table) => {
        let filter = () => true;
        let limit = Infinity;
        const query = {
          where(predicate) {
            filter = predicate;
            return query;
          },
          orderBy() {
            return query;
          },
          limit(value) {
            limit = value;
            return query;
          },
          for() {
            return query;
          },
          then(resolve, reject) {
            return Promise.resolve(
              rows[table.name].filter(filter).slice(0, limit),
            ).then(resolve, reject);
          },
        };
        return query;
      },
    }),
    insert: (table) => ({
      values: (value) => {
        const created = {
          id: `${table.name}-${rows[table.name].length + 1}`,
          ...value,
        };
        rows[table.name].push(created);
        return {
          returning: async () => [created],
          then: (resolve) => Promise.resolve().then(resolve),
        };
      },
    }),
    update: (table) => ({
      set: (values) => ({
        where: async (predicate) => {
          rows[table.name]
            .filter(predicate)
            .forEach((row) => Object.assign(row, values));
        },
      }),
    }),
    execute: async () => {},
    transaction: (fn) => {
      const run = serial.then(async () => {
        const snapshot = structuredClone(rows);
        try {
          const result = await fn(db);
          if (
            controls.failPaymentCommit &&
            rows.payment.length > snapshot.payment.length
          )
            throw new Error("Payment commit failed");
          committedRows = structuredClone(rows);
          return result;
        } catch (error) {
          rows = snapshot;
          throw error;
        }
      });
      serial = run.catch(() => {});
      return run;
    },
  };
  const transaction = {
    type: "Non-Consumable",
    inAppOwnershipType: "PURCHASED",
    appAccountToken: buyerId,
    transactionId: "12345",
    originalTransactionId: "12345",
    environment: "Production",
    productId: "nrpfornurses",
    price: 1499990,
    currency: "INR",
    purchaseDate: 1700000000000,
    ...options.transaction,
  };
  let verifications = 0;
  const modules = {
    "server-only": {},
    "@/lib/logging/logger": {
      createLogger: () => ({
        info: (message, metadata) =>
          controls.logs.push({ level: "info", message, ...metadata }),
        warning: (message, metadata) =>
          controls.logs.push({
            level: "warning",
            message,
            ...sanitize(metadata),
          }),
        error: (message, metadata) =>
          controls.logs.push({ level: "error", message, ...metadata }),
      }),
    },
    "@aws-sdk/client-sqs": {
      SendMessageCommand: class {
        constructor(input) {
          this.input = input;
        }
      },
      SQSClient: class {
        async send(command) {
          controls.queueAttempts++;
          const { paymentId } = JSON.parse(command.input.MessageBody);
          const saved = committedRows.payment.find(
            (row) => row.id === paymentId,
          );
          assert.equal(
            saved?.status,
            "completed",
            "SQS must read a committed completed payment",
          );
          assert.ok(
            committedRows.courseEnrolment.some(
              (row) =>
                row.id === saved.orderId && row.enrolmentStatus === "enrolled",
            ),
          );
          if (controls.failQueue) throw new Error("SQS unavailable");
          controls.sends.push(command.input);
          return { MessageId: `sqs-${controls.sends.length}` };
        }
      },
    },
    "next/server": {
      NextResponse: {
        json: (data, init = {}) => ({ status: init.status || 200, data }),
      },
    },
    "drizzle-orm": {
      eq: (field, value) => (row) => row[field.key] === value,
      ne: (field, value) => (row) => row[field.key] !== value,
      and:
        (...filters) =>
        (row) =>
          filters.every((f) => f(row)),
      inArray: (field, values) => (row) => values.includes(row[field.key]),
      desc: () => {},
      sql: () => {},
    },
    "@/db": tables,
    "@/lib/dbConfig": { db },
    "@/lib/mobileApiAuth": {
      getAuthenticatedApiEmail: async () =>
        options.unauthenticated ? null : "buyer@example.com",
    },
    "@/lib/apple/verification": {
      ApplePurchaseError,
      appleConfiguration: () => {
        if (options.unconfigured)
          throw new ApplePurchaseError("Not configured", 503);
      },
      verifyAppleTransaction: async () => {
        verifications++;
        if (options.verificationFailure)
          throw new ApplePurchaseError("Apple unavailable", 502);
        return transaction;
      },
    },
  };
  modules["@/lib/invoiceQueue"] = load("lib/invoiceQueue.ts", modules, {
    process: { env: {} },
  });
  const route = load("app/api/auth/mobile/purchases/apple/route.ts", modules);
  return {
    controls,
    route,
    modules,
    transaction,
    get rows() {
      return rows;
    },
    get verifications() {
      return verifications;
    },
    request: (body = { transactionId: "12345" }) => ({
      json: async () => body,
      url: `https://example.com/api?courseId=${courseId}`,
    }),
  };
}

test("App Store product IDs come from the course record independently of its slug", async () => {
  const h = harness({
    course: { slug: "new-course-slug", iosProductId: "com.rh.course.custom" },
    transaction: { productId: "com.rh.course.custom" },
  });
  assert.equal(
    (await h.route.GET(h.request())).data.productId,
    "com.rh.course.custom",
  );
  assert.equal((await h.route.POST(h.request())).status, 200);
  assert.equal(h.rows.payment[0].appleProductId, "com.rh.course.custom");
});

test("incomplete iOS configuration disables new checkout", async () => {
  for (const course of [
    { iosProductId: null },
    { iosPrice: null },
    { iosPrice: "0" },
  ]) {
    const h = harness({ course });
    assert.equal((await h.route.GET(h.request())).status, 404);
  }
});

test("checkout preparation uses server account UUID and rejects missing config", async () => {
  const h = harness();
  const response = await h.route.GET(h.request());
  assert.equal(response.data.appAccountToken, buyerId);
  assert.equal(response.data.productId, "nrpfornurses");
  assert.equal(
    (await harness({ unconfigured: true }).route.GET(h.request())).status,
    503,
  );
});
test("unauthenticated or malformed requests never verify or write", async () => {
  const h = harness({ unauthenticated: true });
  assert.equal((await h.route.POST(h.request())).status, 401);
  assert.equal(h.verifications, 0);
  const validAuth = harness();
  for (const body of [null, {}, { transactionId: "../foo" }]) {
    assert.equal(
      (await validAuth.route.POST(validAuth.request(body))).status,
      400,
    );
  }
  assert.equal(validAuth.verifications, 0);
});
test("verified transaction decides product and price, ignoring client overrides", async () => {
  const h = harness();
  const result = await h.route.POST(
    h.request({
      transactionId: "12345",
      productId: "palsfornurses",
      amount: 0,
      status: "completed",
      appAccountToken: "someone-else",
    }),
  );
  assert.equal(result.status, 200);
  assert.equal(h.rows.courseEnrolment[0].courseId, courseId);
  assert.equal(h.rows.payment[0].applePriceMilliunits, 1499990);
  assert.equal(h.rows.payment[0].appleProductId, "nrpfornurses");
  assert.equal(h.rows.payment[0].appleAccountToken, buyerId);
});
test("concurrent retry and later restore produce one payment and enrolment", async () => {
  const h = harness();
  const results = await Promise.all([
    h.route.POST(h.request()),
    h.route.POST(h.request()),
  ]);
  assert.ok(results.every((r) => r.status === 200));
  assert.equal((await h.route.POST(h.request())).status, 200);
  assert.equal(h.rows.payment.length, 1);
  assert.equal(h.rows.courseEnrolment.length, 1);
  assert.equal(h.controls.sends.length, 1);
});
test("Apple invoices queue the database payment ID only after payment and access commit", async () => {
  const h = harness();
  const result = await h.route.POST(h.request());
  assert.equal(result.status, 200);
  const saved = h.rows.payment[0];
  assert.equal(result.data.paymentId, saved.id);
  assert.equal(h.controls.sends.length, 1);
  assert.deepEqual(JSON.parse(h.controls.sends[0].MessageBody), {
    paymentId: saved.id,
  });
  assert.notEqual(saved.id, h.transaction.transactionId);
  assert.match(h.controls.sends[0].QueueUrl, /RH_payment_Invoice_mail$/);
  assert.ok(JSON.parse(saved.notes).invoiceQueuedAt);
  assert.ok(
    h.controls.logs.some(
      (entry) =>
        entry.message === "Apple payment verified" &&
        entry.paymentId === saved.id,
    ),
  );
  assert.ok(
    h.controls.logs.some(
      (entry) =>
        entry.message === "Invoice queued" &&
        entry.paymentId === saved.id &&
        entry.sqsId,
    ),
  );
});
test("failed SQS submission preserves committed access and retries the same payment on restore", async () => {
  const h = harness();
  h.controls.failQueue = true;
  assert.equal((await h.route.POST(h.request())).status, 500);
  assert.equal(h.rows.payment[0].status, "completed");
  assert.equal(h.rows.courseEnrolment[0].enrolmentStatus, "enrolled");
  assert.equal(h.rows.payment[0].notes, undefined);
  assert.equal(h.controls.sends.length, 0);
  const id = h.rows.payment[0].id;
  assert.ok(
    h.controls.logs.some(
      (entry) =>
        entry.message === "Apple invoice queueing failed" &&
        entry.paymentId === id,
    ),
  );
  h.controls.failQueue = false;
  assert.equal((await h.route.POST(h.request())).status, 200);
  assert.equal((await h.route.POST(h.request())).status, 200);
  assert.equal(h.rows.payment.length, 1);
  assert.equal(h.rows.courseEnrolment.length, 1);
  assert.equal(h.rows.payment[0].id, id);
  assert.equal(h.controls.queueAttempts, 2);
  assert.equal(h.controls.sends.length, 1);
  assert.ok(JSON.parse(h.rows.payment[0].notes).invoiceQueuedAt);
});
test("a rolled back Apple payment never queues an invoice", async () => {
  const h = harness();
  h.controls.failPaymentCommit = true;
  assert.equal((await h.route.POST(h.request())).status, 500);
  assert.equal(h.rows.payment.length, 0);
  assert.equal(h.rows.courseEnrolment.length, 0);
  assert.equal(h.controls.queueAttempts, 0);
});
test("ownership, revocation, product type, family sharing and unknown SKU fail closed", async () => {
  for (const transaction of [
    { appAccountToken: "another-user" },
    { appAccountToken: undefined },
    { revocationDate: 123 },
    { type: "Consumable" },
    { inAppOwnershipType: "FAMILY_SHARED" },
    { productId: "unknown" },
  ]) {
    const h = harness({ transaction });
    assert.ok((await h.route.POST(h.request())).status >= 400);
    assert.equal(h.rows.payment.length, 0);
    assert.equal(h.rows.courseEnrolment.length, 0);
    assert.equal(h.controls.queueAttempts, 0);
  }
});
test("eligibility rejection logs verified fields and specific codes through production sanitization", async () => {
  for (const [transaction, expectedCodes] of [
    [{ type: "Consumable" }, ["invalid_product_type"]],
    [{ type: undefined }, ["invalid_product_type"]],
    [{ revocationDate: 123 }, ["revoked_transaction"]],
    [{ revocationDate: 0 }, ["revoked_transaction"]],
    [{ inAppOwnershipType: "FAMILY_SHARED" }, ["unsupported_ownership"]],
    [{ inAppOwnershipType: undefined }, ["unsupported_ownership"]],
    [
      {
        type: "Consumable",
        revocationDate: 123,
        inAppOwnershipType: "FAMILY_SHARED",
      },
      ["invalid_product_type", "revoked_transaction", "unsupported_ownership"],
    ],
  ]) {
    const h = harness({
      transaction: { ...transaction, environment: "Sandbox" },
    });
    const response = await h.route.POST(h.request());
    assert.equal(response.status, 422);
    assert.equal(
      response.data.error,
      "This purchase is not eligible for course access.",
    );
    const entry = h.controls.logs.find(
      (log) => log.message === "Apple purchase eligibility rejected",
    );
    assert.ok(entry);
    assert.deepEqual([...entry.rejectionCodes], expectedCodes);
    assert.equal(entry.transactionId, "12345");
    assert.equal(entry.originalTransactionId, "12345");
    assert.equal(entry.productId, "nrpfornurses");
    assert.equal(entry.environment, "Sandbox");
    assert.equal(
      entry.type,
      "type" in transaction ? (transaction.type ?? null) : "Non-Consumable",
    );
    assert.equal(entry.revocationDate, transaction.revocationDate ?? null);
    assert.equal(
      entry.inAppOwnershipType,
      "inAppOwnershipType" in transaction
        ? (transaction.inAppOwnershipType ?? null)
        : "PURCHASED",
    );
    assert.equal(entry.status, 422);
    assert.equal(h.rows.payment.length, 0);
    assert.equal(h.rows.courseEnrolment.length, 0);
    assert.equal(h.controls.queueAttempts, 0);
    const serialized = JSON.stringify(entry);
    for (const privateField of [
      "appAccountToken",
      "email",
      "signedTransactionInfo",
      "responseObject",
    ]) {
      assert.equal(serialized.includes(privateField), false);
    }
  }
});

test("account and mapping failures have distinct diagnostic codes without changing responses", async () => {
  for (const [transaction, status, code] of [
    [{ appAccountToken: "someone-else" }, 403, "account_mismatch"],
    [{ productId: undefined }, 422, "missing_transaction_fields"],
    [{ productId: "unmapped-product" }, 404, "unmapped_product"],
  ]) {
    const h = harness({ transaction });
    assert.equal((await h.route.POST(h.request())).status, status);
    const entry = h.controls.logs.find((log) =>
      log.rejectionCodes?.includes(code),
    );
    assert.ok(entry);
    assert.equal(entry.status, status);
    assert.equal(h.rows.payment.length, 0);
  }
});

test("successful verification logs the product and transaction alongside the mapped course", async () => {
  const h = harness();
  assert.equal((await h.route.POST(h.request())).status, 200);
  const entry = h.controls.logs.find(
    (log) => log.message === "Apple payment verified",
  );
  assert.equal(entry.courseId, courseId);
  assert.equal(entry.transactionId, "12345");
  assert.equal(entry.productId, "nrpfornurses");
  assert.equal(entry.environment, "Production");
  assert.equal(entry.revocationDate, null);
  assert.equal("appAccountToken" in entry, false);
});

test("Apple outage grants no access and leaves the purchase retryable", async () => {
  const h = harness({ verificationFailure: true });
  assert.equal((await h.route.POST(h.request())).status, 502);
  assert.equal(h.rows.payment.length, 0);
  assert.equal(h.rows.courseEnrolment.length, 0);
});
test("a pending website enrolment is not reused by Apple", async () => {
  const h = harness({
    enrolments: [
      { id: "website", userId: buyerId, courseId, enrolmentStatus: "pending" },
    ],
  });
  assert.equal((await h.route.POST(h.request())).status, 200);
  assert.equal(h.rows.courseEnrolment.length, 2);
  assert.equal(h.rows.courseEnrolment[0].enrolmentStatus, "pending");
  assert.notEqual(h.rows.payment[0].orderId, "website");
});
test("existing active access blocks checkout but can attach a valid restore", async () => {
  const h = harness({
    enrolments: [
      {
        id: "existing",
        userId: buyerId,
        courseId,
        enrolmentStatus: "enrolled",
      },
    ],
  });
  assert.equal((await h.route.GET(h.request())).status, 409);
  assert.equal((await h.route.POST(h.request())).status, 200);
  assert.equal(h.rows.courseEnrolment.length, 1);
  assert.equal(h.rows.payment[0].orderId, "existing");
});
test("Apple signature verifier rejects fabricated transactions", async () => {
  const {
    SignedDataVerifier,
    Environment,
  } = require("@apple/app-store-server-library");
  const { appleRootCertificates } = load("lib/apple/rootCertificate.ts", {});
  const verifier = new SignedDataVerifier(
    appleRootCertificates,
    false,
    Environment.PRODUCTION,
    "com.rh.healthcare",
    6803631027,
  );
  const fabricated = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from('{"productId":"nrpfornurses"}').toString("base64url")}.fake`;
  await assert.rejects(verifier.verifyAndDecodeTransaction(fabricated));
});

test("signed refund/reversal notifications update access idempotently", async () => {
  const h = harness();
  await h.route.POST(h.request());
  let type = "REFUND";
  const route = load("app/api/apple/notifications/route.ts", {
    ...h.modules,
    jose: { decodeJwt: () => ({ transactionId: "12345" }) },
    "@/lib/apple/verification": {
      ...h.modules["@/lib/apple/verification"],
      verifyAppleNotification: async () => ({
        notificationType: type,
        data: { signedTransactionInfo: "signed" },
      }),
    },
  });
  h.transaction.revocationDate = 123;
  const request = () => ({
    json: async () => ({ signedPayload: "verified-by-mock" }),
  });
  assert.equal((await route.POST(request())).status, 200);
  assert.equal((await route.POST(request())).status, 200);
  assert.equal(h.rows.payment.length, 1);
  assert.equal(h.rows.payment[0].status, "refunded");
  assert.equal(h.rows.courseEnrolment[0].enrolmentStatus, "refunded");
  assert.equal(h.controls.queueAttempts, 1);
  type = "REFUND_REVERSED";
  delete h.transaction.revocationDate;
  await route.POST(request());
  assert.equal(h.rows.payment[0].status, "completed");
  assert.equal(h.rows.courseEnrolment[0].enrolmentStatus, "enrolled");
  assert.equal(h.controls.sends.length, 1);
});

test("refund reversal retries an unqueued invoice after committing completion", async () => {
  const h = harness();
  h.controls.failQueue = true;
  assert.equal((await h.route.POST(h.request())).status, 500);
  let type = "REFUND";
  const route = load("app/api/apple/notifications/route.ts", {
    ...h.modules,
    jose: { decodeJwt: () => ({ transactionId: "12345" }) },
    "@/lib/apple/verification": {
      ...h.modules["@/lib/apple/verification"],
      verifyAppleNotification: async () => ({
        notificationType: type,
        data: { signedTransactionInfo: "signed" },
      }),
    },
  });
  const request = () => ({ json: async () => ({ signedPayload: "signed" }) });
  h.transaction.revocationDate = 123;
  assert.equal((await route.POST(request())).status, 200);
  assert.equal(h.controls.queueAttempts, 1);
  type = "REFUND_REVERSED";
  delete h.transaction.revocationDate;
  assert.equal((await route.POST(request())).status, 500);
  assert.equal(h.rows.payment[0].status, "completed");
  assert.equal(h.rows.courseEnrolment[0].enrolmentStatus, "enrolled");
  h.controls.failQueue = false;
  assert.equal((await route.POST(request())).status, 200);
  assert.equal((await route.POST(request())).status, 200);
  assert.equal(h.controls.sends.length, 1);
  assert.deepEqual(JSON.parse(h.controls.sends[0].MessageBody), {
    paymentId: h.rows.payment[0].id,
  });
});

test("unverified notifications cannot change course access", async () => {
  const h = harness();
  await h.route.POST(h.request());
  const route = load("app/api/apple/notifications/route.ts", {
    ...h.modules,
    jose: {},
    "@/lib/apple/verification": {
      ...h.modules["@/lib/apple/verification"],
      verifyAppleNotification: async () => {
        throw new ApplePurchaseError("Invalid signature", 422);
      },
    },
  });
  assert.equal(
    (await route.POST({ json: async () => ({ signedPayload: "forged" }) }))
      .status,
    422,
  );
  assert.equal(h.rows.payment[0].status, "completed");
  assert.equal(h.rows.courseEnrolment[0].enrolmentStatus, "enrolled");
});

test("pre-release Apple API 401 falls back to a verified sandbox purchase and enrols once", async () => {
  const apple = require("@apple/app-store-server-library");
  const h = harness({
    transaction: { environment: apple.Environment.SANDBOX },
  });
  const environments = [];
  let productionError = new apple.APIException(401);
  let sandboxError;
  let validSignature = true;
  const modules = {
    "server-only": {},
    "./rootCertificate": { appleRootCertificates: [] },
    "@apple/app-store-server-library": {
      ...apple,
      AppStoreServerAPIClient: class {
        constructor(key, keyId, issuer, bundle, environment) {
          this.environment = environment;
        }
        async getTransactionInfo() {
          environments.push(this.environment);
          if (
            this.environment === apple.Environment.PRODUCTION &&
            productionError
          )
            throw productionError;
          if (this.environment === apple.Environment.SANDBOX && sandboxError)
            throw sandboxError;
          return { signedTransactionInfo: "signed" };
        }
      },
      SignedDataVerifier: class {
        constructor(roots, onlineChecks, environment, bundleId) {
          this.environment = environment;
          assert.equal(bundleId, "com.rhhealthcare.app");
        }
        async verifyAndDecodeTransaction(signed) {
          assert.equal(signed, "signed");
          if (!validSignature) throw new Error("Invalid signature");
          return { ...h.transaction, environment: this.environment };
        }
      },
    },
  };
  const env = {
    APPLE_IAP_PRIVATE_KEY: "test",
    APPLE_IAP_KEY_ID: "key",
    APPLE_IAP_ISSUER_ID: "issuer",
    APPLE_IAP_ALLOW_SANDBOX: "true",
  };
  const verifier = load("lib/apple/verification.ts", modules, {
    process: { env },
  });
  const route = load("app/api/auth/mobile/purchases/apple/route.ts", {
    ...h.modules,
    "@/lib/apple/verification": verifier,
  });
  validSignature = false;
  assert.equal((await route.POST(h.request())).status, 422);
  assert.equal(h.rows.courseEnrolment.length, 0);
  assert.deepEqual(environments, ["Production", "Sandbox"]);
  validSignature = true;
  environments.length = 0;
  const purchased = await route.POST(h.request());
  assert.equal(purchased.status, 200);
  assert.equal(h.rows.payment[0].appleEnvironment, "Sandbox");
  assert.equal(h.rows.courseEnrolment[0].enrolmentStatus, "enrolled");
  assert.deepEqual(environments, ["Production", "Sandbox"]);
  const restored = await route.POST(h.request());
  assert.equal(restored.status, 200);
  assert.equal(restored.data.enrolmentId, purchased.data.enrolmentId);
  assert.equal(restored.data.paymentId, purchased.data.paymentId);
  assert.equal(h.rows.courseEnrolment.length, 1);
  assert.equal(h.rows.payment.length, 1);

  // A production auth error is still a verification failure if sandbox has no transaction.
  environments.length = 0;
  sandboxError = new apple.APIException(
    404,
    apple.APIError.TRANSACTION_ID_NOT_FOUND,
  );
  await assert.rejects(verifier.verifyAppleTransaction("12345"), {
    status: 502,
  });
  assert.deepEqual(environments, ["Production", "Sandbox"]);
  sandboxError = undefined;

  environments.length = 0;
  productionError = new apple.APIException(
    404,
    apple.APIError.TRANSACTION_ID_NOT_FOUND,
  );
  assert.equal(
    (await verifier.verifyAppleTransaction("12345")).environment,
    "Sandbox",
  );
  assert.deepEqual(environments, ["Production", "Sandbox"]);

  environments.length = 0;
  productionError = new apple.APIException(500);
  await assert.rejects(verifier.verifyAppleTransaction("12345"), {
    status: 502,
  });
  assert.deepEqual(environments, ["Production"]);

  environments.length = 0;
  productionError = new apple.APIException(401);
  env.APPLE_IAP_ALLOW_SANDBOX = "false";
  await assert.rejects(verifier.verifyAppleTransaction("12345"), {
    status: 502,
  });
  assert.deepEqual(environments, ["Production"]);
});
