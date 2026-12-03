const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const { NextRequest, NextResponse } = require("next/server");

function load(file, modules) {
  const exports = {};
  const logging = require("./helpers/logging.cjs");
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require(name) {
      if (name in modules) return modules[name];
      if (name in logging) return logging[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return exports;
}

function setup({ saveError, emailError } = {}) {
  const calls = [];
  const errors = [];
  const { POST } = load("app/api/contact-form/route.ts", {
    "next/server": { NextResponse },
    "@/db": { contact: {} },
    "@/lib/dbConfig": {
      db: { insert: () => ({ values: async (enquiry) => {
        calls.push(["save", enquiry]);
        if (saveError) throw saveError;
      } }) },
    },
    "@/lib/sesClient": { sendContactEnquiryEmail: async (enquiry) => {
      calls.push(["email", enquiry]);
      if (emailError) throw emailError;
    } },
    "@/lib/logging/logger": { createLogger: () => ({
      error: (...args) => errors.push(args),
    }) },
  });
  return {
    calls,
    errors,
    submit: (body) => POST(new NextRequest("https://example.com/api/contact-form", {
      method: "POST",
      body: JSON.stringify(body),
    })),
  };
}

const enquiry = {
  name: " Member ",
  email: " member@example.com ",
  mobileNumber: " +91 9928907780 ",
  message: " First line\nSecond line ",
};

for (const formSource of ["Contact Us", "Homepage callback", "About Us", "support - Course access", "Course Waitlist - Nursing"]) {
  test(`${formSource} saves the complete enquiry before sending its notification`, async () => {
    const app = setup();
    const response = await app.submit({ ...enquiry, formSource });
    assert.equal(response.status, 200);
    assert.equal(app.calls.map(([kind]) => kind).join(","), "save,email");
    const saved = app.calls[0][1];
    const emailed = app.calls[1][1];
    assert.equal(saved.name, "Member");
    assert.equal(saved.email, "member@example.com");
    assert.equal(saved.mobileNumber, "+91 9928907780");
    assert.equal(saved.message, "First line\nSecond line");
    assert.equal(saved.formSource, formSource);
    for (const [field, value] of Object.entries(saved)) assert.equal(emailed[field], value);
    assert.ok(Number.isFinite(emailed.submittedAt.getTime()));
  });
}

test("SES failure is logged and keeps the saved enquiry successful", async () => {
  const app = setup({ emailError: new Error("SES unavailable") });
  assert.equal((await app.submit(enquiry)).status, 200);
  assert.equal(app.calls.map(([kind]) => kind).join(","), "save,email");
  assert.match(app.errors[0][0], /saved but email notification failed/);
});

test("persistence failure never sends a notification", async () => {
  const app = setup({ saveError: new Error("DB unavailable") });
  assert.equal((await app.submit(enquiry)).status, 500);
  assert.equal(app.calls.map(([kind]) => kind).join(","), "save");
});

test("invalid forms neither save nor send; waitlist comments remain optional", async () => {
  const app = setup();
  for (const body of [null, [], { ...enquiry, name: " " }, { ...enquiry, message: " " }]) {
    assert.equal((await app.submit(body)).status, 400);
  }
  assert.equal(app.calls.length, 0);
  assert.equal((await app.submit({ ...enquiry, formSource: "Course Waitlist - Nursing", message: "" })).status, 200);
  assert.equal(app.calls[1][1].message, "");
});

test("SES notification uses the existing sender and logging with every field and safe HTML", async () => {
  let message;
  const { sendContactEnquiryEmail } = load("lib/sesClient.ts", {
    "@/lib/constants": {},
    "@aws-sdk/client-ses": { SendEmailCommand: class { constructor(input) { this.input = input; } } },
    "@/lib/sendLoggedEmail": { sendLoggedEmail: async (command) => { message = command.input; } },
  });
  await sendContactEnquiryEmail({
    name: "A & B <Member>",
    email: "member@example.com",
    mobileNumber: "+91 9928907780",
    message: "Hello <script>alert('test')</script>\nNext line",
    formSource: "Homepage callback",
    submittedAt: new Date("2026-12-03T06:30:00Z"),
  });
  assert.equal(message.Source, "no-reply@rhhealthcaresimulation.com");
  assert.equal(message.Destination.ToAddresses.join(","), "rhhealthcaresimulationcenter@gmail.com");
  const { Html, Text } = message.Message.Body;
  for (const value of ["member@example.com", "+91 9928907780", "Homepage callback", "Next line", "2026", "Submitted at (IST)"]) {
    assert.ok(Html.Data.includes(value));
    assert.ok(Text.Data.includes(value));
  }
  assert.match(Text.Data, /Hello <script>alert\('test'\)<\/script>\nNext line/);
  assert.match(Html.Data, /A &amp; B &lt;Member&gt;/);
  assert.match(Html.Data, /&lt;script&gt;/);
  assert.doesNotMatch(Html.Data, /<script>/);
  assert.match(Html.Data, /white-space:pre-wrap/);
  assert.match(Html.Data, /\/admin\/contact-enquiries/);
});
