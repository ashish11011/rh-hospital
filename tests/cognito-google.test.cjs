const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");

function load(file, mocks = {}) {
  const exports = {};
  const code = ts.transpileModule(
    fs.readFileSync(path.join(__dirname, "..", file), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    },
  ).outputText;
  new Function("require", "exports", code)((name) => {
    if (name in mocks) return mocks[name];
    if (name in require("./helpers/logging.cjs"))
      return require("./helpers/logging.cjs")[name];
    return require(name);
  }, exports);
  return exports;
}

const verifiedProfile = {
  sub: "google-subject",
  email: " Member@Example.COM ",
  email_verified: true,
  name: "Google Name",
  identities: [{ providerName: "Google", userId: "google-id" }],
};

function database(
  initial = [],
  { concurrentInsert = false, failure = false } = {},
) {
  const rows = initial.map((row) => ({ ...row })),
    inserts = [],
    updates = [];
  let queries = 0;
  const user = { id: "id", email: "email", isActive: "isActive" };
  const api = load("lib/cognitoGoogleAccount.ts", {
    "@/db": { user },
    "drizzle-orm": {
      sql: (_parts, ...values) => values.at(-1),
      eq: (field, value) => ({ field, value }),
    },
    "@/lib/dbConfig": {
      db: {
        select: () => ({
          from: () => ({
            where: (email) => ({
              limit: async (count) => {
                queries++;
                if (failure) throw new Error("database unavailable");
                return rows
                  .filter((row) => row.email.trim().toLowerCase() === email)
                  .slice(0, count);
              },
            }),
          }),
        }),
        insert: () => ({
          values: (value) => ({
            onConflictDoNothing: async () => {
              inserts.push(value);
              if (concurrentInsert)
                rows.push({
                  ...value,
                  id: "concurrent-id",
                  name: "Other callback",
                });
              if (!rows.some((row) => row.email === value.email))
                rows.push({ ...value, id: "new-id" });
            },
          }),
        }),
        update: () => ({
          set: (value) => ({
            where: async ({ value: id }) => {
              updates.push({ id, value });
              Object.assign(
                rows.find((row) => row.id === id),
                value,
              );
            },
          }),
        }),
      },
    },
  });
  return {
    ...api,
    rows,
    inserts,
    updates,
    get queries() {
      return queries;
    },
  };
}

test("Google reuses an imported user ID and preserves profile, password, role and purchase relationships", async () => {
  const original = {
    id: "imported-id",
    email: "member@example.com",
    name: "Imported Name",
    mobileNumber: "9999999999",
    password: "legacy-value",
    role: "user",
    isActive: true,
    enrollmentIds: ["existing-course"],
    isVarifiedEmail: false,
  };
  const app = database([original]);
  assert.deepEqual(await app.ensureCognitoGoogleAccount(verifiedProfile), {
    id: "imported-id",
    email: "member@example.com",
  });
  assert.equal(app.inserts.length, 0);
  assert.deepEqual(app.rows[0], { ...original, isVarifiedEmail: true });
});

test("legacy email casing and whitespace are normalized on the same database user", async () => {
  const app = database([
    { id: "legacy-id", email: " Member@Example.COM ", name: "Original" },
  ]);
  await app.ensureCognitoGoogleAccount(verifiedProfile);
  assert.equal(app.rows.length, 1);
  assert.equal(app.rows[0].id, "legacy-id");
  assert.equal(app.rows[0].email, "member@example.com");
  assert.equal(app.rows[0].name, "Original");
});

test("a first Google sign-in creates a verified profile without a password and repeated callbacks reuse it", async () => {
  const app = database();
  const first = await app.ensureCognitoGoogleAccount(verifiedProfile);
  assert.equal(first.id, "new-id");
  assert.equal(app.rows[0].password, null);
  assert.equal(app.rows[0].isVarifiedEmail, true);
  assert.equal(app.rows[0].name, "Google Name");
  assert.equal(
    (await app.ensureCognitoGoogleAccount(verifiedProfile)).id,
    first.id,
  );
  assert.equal(app.rows.length, 1);
  assert.equal(app.inserts.length, 1);
});

test("a concurrent first-login insert is recovered without replacing the winning user", async () => {
  const app = database([], { concurrentInsert: true });
  assert.equal(
    (await app.ensureCognitoGoogleAccount(verifiedProfile)).id,
    "concurrent-id",
  );
  assert.equal(app.rows.length, 1);
  assert.equal(app.rows[0].name, "Other callback");
});

for (const [name, profile, code] of [
  [
    "unverified email",
    { ...verifiedProfile, email_verified: false },
    "GoogleEmailNotVerified",
  ],
  [
    "string verified claim",
    { ...verifiedProfile, email_verified: "true" },
    "GoogleEmailNotVerified",
  ],
  [
    "missing email",
    { ...verifiedProfile, email: undefined },
    "GoogleEmailNotVerified",
  ],
  [
    "another provider",
    { ...verifiedProfile, identities: [{ providerName: "Facebook" }] },
    "GoogleIdentityRequired",
  ],
  [
    "missing Google identity",
    { ...verifiedProfile, identities: undefined },
    "GoogleIdentityRequired",
  ],
]) {
  test(`${name} cannot read or create a database profile`, async () => {
    const app = database();
    await assert.rejects(
      app.ensureCognitoGoogleAccount(profile),
      (error) => error.code === code,
    );
    assert.equal(app.queries, 0);
    assert.equal(app.inserts.length, 0);
  });
}

test("ambiguous legacy emails and inactive accounts cannot be signed in or modified", async () => {
  for (const [rows, code] of [
    [
      [
        { id: "one", email: "member@example.com" },
        { id: "two", email: "Member@example.com" },
      ],
      "GoogleAccountConflict",
    ],
    [
      [{ id: "disabled", email: "member@example.com", isActive: false }],
      "GoogleAccountDisabled",
    ],
  ]) {
    const app = database(rows);
    await assert.rejects(
      app.ensureCognitoGoogleAccount(verifiedProfile),
      (error) => error.code === code,
    );
    assert.equal(app.updates.length, 0);
    assert.equal(app.inserts.length, 0);
  }
});

function authConfig({
  domain = "https://rh-login.auth.ap-south-1.amazoncognito.com",
  accounts = database(),
} = {}) {
  let config;
  load("auth.ts", {
    "./env": {
      USER_POOL_ID: "pool",
      USER_POOL_CLIENT_ID: "client",
      USER_POOL_CLIENT_SECRET: "secret",
      AWS_COGNITO_REGION: "ap-south-1",
      COGNITO_DOMAIN: domain,
    },
    "next-auth": {
      __esModule: true,
      CredentialsSignin: class extends Error {},
      default: (value) => {
        config = value;
        return {};
      },
    },
    "next-auth/providers/cognito": {
      __esModule: true,
      default: (value) => ({ ...value, id: "cognito", type: "oidc" }),
    },
    "next-auth/providers/credentials": {
      __esModule: true,
      default: (value) => ({
        ...value,
        id: "credentials",
        type: "credentials",
      }),
    },
    "@aws-sdk/client-cognito-identity-provider": {
      CognitoIdentityProviderClient: class {},
      InitiateAuthCommand: class {},
    },
    "@/lib/login-errors": {},
    "@/lib/cognitoGoogleAccount": accounts,
  });
  return { config, accounts };
}

test("Google OAuth keeps the existing pool/client and requests code, PKCE, state and nonce", () => {
  const provider = authConfig().config.providers[0];
  assert.equal(provider.clientId, "client");
  assert.equal(
    provider.issuer,
    "https://cognito-idp.ap-south-1.amazonaws.com/pool",
  );
  assert.equal(provider.authorization.params.identity_provider, "Google");
  assert.equal(provider.authorization.params.scope, "openid email profile");
  assert.deepEqual(provider.checks, ["pkce", "state", "nonce"]);
  assert.equal(
    provider.token,
    "https://rh-login.auth.ap-south-1.amazoncognito.com/oauth2/token",
  );
});

test("only a successful Google account provision allows the OIDC session", async () => {
  const { config, accounts } = authConfig();
  const user = { email: verifiedProfile.email };
  assert.equal(
    await config.callbacks.signIn({
      account: { provider: "cognito" },
      profile: verifiedProfile,
      user,
    }),
    true,
  );
  assert.equal(user.email, "member@example.com");
  assert.equal(accounts.rows.length, 1);
});

test("Google callback fails closed for unverified profiles and database outages", async () => {
  for (const [accounts, profile, expected] of [
    [
      database(),
      { ...verifiedProfile, email_verified: false },
      "GoogleEmailNotVerified",
    ],
    [
      database([], { failure: true }),
      verifiedProfile,
      "GoogleSignInUnavailable",
    ],
  ]) {
    const { config } = authConfig({ accounts });
    assert.equal(
      await config.callbacks.signIn({
        account: { provider: "cognito" },
        profile,
        user: {},
      }),
      `/sign-in?error=${expected}`,
    );
  }
});

test("missing Google configuration leaves credential sign-in working without provisioning", async () => {
  const { config, accounts } = authConfig({ domain: "" });
  assert.equal(
    await config.callbacks.signIn({
      account: { provider: "cognito" },
      profile: verifiedProfile,
      user: {},
    }),
    "/sign-in?error=GoogleNotConfigured",
  );
  assert.equal(
    await config.callbacks.signIn({
      account: { provider: "credentials" },
      user: {},
    }),
    true,
  );
  assert.equal(accounts.queries, 0);
});

test("the Google button starts the Cognito provider and keeps the requested destination", async () => {
  const calls = [];
  const component = load("components/auth/google-button.tsx", {
    react: { ...React, useState: (initial) => [initial, () => {}] },
    "@/components/ui/button": { Button: "Button" },
    "next-auth/react": { signIn: async (...args) => calls.push(args) },
  });
  const button = component.default({
    callbackUrl: "/dashboard/courses/course-id",
  });
  assert.equal(button.props.type, "button");
  await button.props.onClick();
  assert.deepEqual(calls, [
    ["cognito", { redirectTo: "/dashboard/courses/course-id" }],
  ]);
});

test("Google startup failures produce a readable inline error", async () => {
  const messages = [];
  const component = load("components/auth/google-button.tsx", {
    react: { ...React, useState: (initial) => [initial, () => {}] },
    "@/components/ui/button": { Button: "Button" },
    "next-auth/react": {
      signIn: async () => {
        throw new Error("offline");
      },
    },
  });
  await component
    .default({ onError: (message) => messages.push(message) })
    .props.onClick();
  assert.deepEqual(messages, [
    "Unable to start Google sign-in. Please try again.",
  ]);
});

function loginForm({ googleEnabled = true, query = {} } = {}) {
  const errors = load("lib/googleLoginErrors.ts");
  const form = load("components/auth/login-form.tsx", {
    react: {
      ...React,
      useState: (value) => [
        typeof value === "function" ? value() : value,
        () => {},
      ],
    },
    "next/navigation": {
      useRouter: () => ({}),
      useSearchParams: () => new URLSearchParams(query),
    },
    "@/lib/actions/auth": {},
    "@/lib/validations/auth": {},
    "@/lib/googleLoginErrors": errors,
    "@hookform/resolvers/zod": { zodResolver() {} },
    "react-hook-form": {
      useForm: () => ({
        register: () => ({}),
        handleSubmit: () => () => {},
        formState: { errors: {} },
      }),
    },
    "./pending-credentials": {
      usePendingCredentials: () => ({ setCredentials() {} }),
    },
    "./auth-link": { AuthLink: "AuthLink" },
    "./password-input": { __esModule: true, default: "PasswordInput" },
    "./google-button": { __esModule: true, default: "GoogleButton" },
    "@/components/ui/button": { Button: "Button" },
    "@/components/ui/input": { Input: "Input" },
    "@/components/ui/label": { Label: "Label" },
    "@/components/ui/separator": { Separator: "Separator" },
  });
  const tree = form.default({ googleEnabled });
  const elements = [];
  function visit(node) {
    if (!React.isValidElement(node)) return;
    elements.push(node);
    React.Children.forEach(node.props.children, visit);
  }
  visit(tree);
  return elements;
}

test("Google login is gated by configuration and retains a safe callback destination", () => {
  assert.equal(
    loginForm({ googleEnabled: false }).some(
      (node) => node.type === "GoogleButton",
    ),
    false,
  );
  const button = loginForm({ query: { callbackUrl: "/admin/blog" } }).find(
    (node) => node.type === "GoogleButton",
  );
  assert.equal(button.props.callbackUrl, "/admin/blog");
  for (const callbackUrl of [
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "%2f%2fevil.example",
    "/\nevil.example",
  ]) {
    const button = loginForm({ query: { callbackUrl } }).find(
      (node) => node.type === "GoogleButton",
    );
    assert.equal(button.props.callbackUrl, "/dashboard");
  }
});

test("Google callback failures are shown inline without echoing untrusted query text", () => {
  const alert = loginForm({ query: { error: "GoogleAccountDisabled" } }).find(
    (node) => node.props.role === "alert",
  );
  assert.match(alert.props.children, /disabled/);
  const errors = load("lib/googleLoginErrors.ts");
  assert.equal(
    errors.getGoogleLoginError("<script>untrusted</script>"),
    "Unable to complete sign-in. Please try again.",
  );
});

async function oauthRoundTrip({ badState = false, badNonce = false } = {}) {
  const { Auth, customFetch, raw, skipCSRFCheck } = await import("@auth/core");
  const { generateKeyPair, SignJWT } = await import("jose");
  const { privateKey } = await generateKeyPair("RS256");
  const { config, accounts } = authConfig();
  const provider = config.providers[0];
  let nonce;
  const tokenRequests = [];
  provider[customFetch] = async (url, options) => {
    assert.equal(String(url), provider.token);
    const body = new URLSearchParams(options.body);
    tokenRequests.push(body);
    assert.equal(
      new Headers(options.headers).get("authorization"),
      `Basic ${Buffer.from("client:secret").toString("base64")}`,
    );
    const idToken = await new SignJWT({
      ...verifiedProfile,
      nonce: badNonce ? "wrong-nonce" : nonce,
    })
      .setProtectedHeader({ alg: "RS256", kid: "local-key" })
      .setIssuer(provider.issuer)
      .setAudience("client")
      .setSubject("google-subject")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    return Response.json({
      access_token: "local-access-token",
      token_type: "Bearer",
      expires_in: 300,
      id_token: idToken,
    });
  };
  const options = {
    ...config,
    secret: "local-auth-secret-at-least-32-characters",
    trustHost: true,
    basePath: "/api/auth",
    raw,
    skipCSRFCheck,
    logger: { error() {}, warn() {}, debug() {} },
  };
  const started = await Auth(
    new Request("https://website.example/api/auth/signin/cognito", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        callbackUrl: "https://website.example/dashboard",
      }),
    }),
    options,
  );
  const authorizationUrl = new URL(started.redirect);
  nonce = authorizationUrl.searchParams.get("nonce");
  assert.equal(
    authorizationUrl.origin,
    "https://rh-login.auth.ap-south-1.amazoncognito.com",
  );
  assert.equal(
    authorizationUrl.searchParams.get("identity_provider"),
    "Google",
  );
  assert.equal(authorizationUrl.searchParams.get("response_type"), "code");
  assert.equal(
    authorizationUrl.searchParams.get("code_challenge_method"),
    "S256",
  );
  assert.ok(nonce);
  const cookies = started.cookies
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  const query = new URLSearchParams({
    code: "local-code",
    state: badState
      ? "wrong-state"
      : authorizationUrl.searchParams.get("state"),
  });
  const finish = () =>
    Auth(
      new Request(
        `https://website.example/api/auth/callback/cognito?${query}`,
        {
          headers: { Cookie: cookies },
        },
      ),
      options,
    );
  return { finish, accounts, tokenRequests, authorizationUrl, Auth, options };
}

test("real Auth.js OAuth callback creates the normal website session after Google provisioning", async () => {
  const flow = await oauthRoundTrip();
  const completed = await flow.finish();
  assert.equal(completed.redirect, "https://website.example/dashboard");
  assert.equal(flow.accounts.rows.length, 1);
  assert.equal(flow.tokenRequests[0].get("grant_type"), "authorization_code");
  assert.equal(
    flow.tokenRequests[0].get("redirect_uri"),
    "https://website.example/api/auth/callback/cognito",
  );
  const challenge = require("node:crypto")
    .createHash("sha256")
    .update(flow.tokenRequests[0].get("code_verifier"))
    .digest("base64url");
  assert.equal(
    challenge,
    flow.authorizationUrl.searchParams.get("code_challenge"),
  );
  const sessionCookies = completed.cookies.filter(
    ({ name, value }) => name.includes("session-token") && value,
  );
  assert.ok(sessionCookies.length);
  const session = await flow.Auth(
    new Request("https://website.example/api/auth/session", {
      headers: {
        Cookie: sessionCookies
          .map(({ name, value }) => `${name}=${value}`)
          .join("; "),
      },
    }),
    flow.options,
  );
  assert.equal(session.body.user.email, "member@example.com");
  assert.equal(session.body.user.password, undefined);
});

for (const option of ["badState", "badNonce"]) {
  test(`real Auth.js rejects ${option} before database provisioning`, async () => {
    const flow = await oauthRoundTrip({ [option]: true });
    await assert.rejects(flow.finish(), (error) => {
      const message = error.cause?.err?.message || error.message;
      assert.match(message, option === "badState" ? /state/i : /nonce/i);
      return true;
    });
    assert.equal(flow.tokenRequests.length, option === "badState" ? 0 : 1);
    assert.equal(flow.accounts.queries, 0);
    assert.equal(flow.accounts.rows.length, 0);
  });
}
