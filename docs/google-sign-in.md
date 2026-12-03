# Website Google sign-in through the existing Cognito pool

The website's Sign In and Create Account pages offer **Continue with Google**
when `COGNITO_DOMAIN` is configured. Mobile authentication is unchanged.

The path is website → Cognito → Google → Cognito → website. Auth.js uses an
authorization code, PKCE, state and nonce. Google credentials are configured in
Cognito; the website continues using the current Cognito pool and app client.

## Database behavior

After Auth.js validates Cognito's response, the application requires a verified
email and a Google entry in the `identities` claim before creating a session.

| Database state         | Result                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------- |
| One matching email     | Reuse the same user ID, profile, role and related records. Mark the email verified. |
| No matching email      | Create a verified user profile with a null password, then sign in.                  |
| Multiple case variants | Reject sign-in and ask the user to contact support.                                 |
| Inactive user          | Reject sign-in.                                                                     |

Matching ignores email casing and surrounding spaces. A reused email is stored
in lowercase so existing application email lookups continue to work. Existing
name, phone, password and business data are preserved. Concurrent first logins
use the existing unique email constraint. No schema migration is needed.

Cognito creates its Google federated profile during federation. Cognito does
not automatically merge it with a password identity of the same email. Both
can use the same application database user. This change does not install a
pre-signup linking Lambda or change native password accounts. Google-only
accounts sign in with Google; this change does not give them a password.

## 1. Cognito: obtain a user-pool domain

Open the existing user pool identified by `USER_POOL_ID`. Under **Branding →
Domain**, create a Cognito domain or use the existing custom domain. Copy its
full HTTPS origin, for example:

```text
https://YOUR-PREFIX.auth.YOUR-REGION.amazoncognito.com
```

Use that value as `COGNITO_DOMAIN`. Keep the current pool and app client.

## 2. Google Cloud Console

Open [Google Cloud Console](https://console.cloud.google.com/) and select the
project. Under **Google Auth Platform**:

1. Configure **Branding** with RH Healthcare's name, support email, website,
   privacy policy and terms. Add the website's registrable domain
   `rhhealthcaresimulation.com`. For the default Cognito domain, AWS also lists
   `amazoncognito.com` as an authorized domain; for a custom login domain use
   its registrable root domain.
2. Set **Audience** to External for public users. Review publishing status and
   testing restrictions before opening sign-in to customers.
3. In **Data Access**, select the basic `openid`, email and profile scopes only.
4. In **Clients**, create an OAuth client with type **Web application**.
5. Add the Cognito HTTPS origin to **Authorized JavaScript origins**.
6. Add this **Authorized redirect URI**, substituting your exact domain:

   ```text
   https://YOUR-COGNITO-DOMAIN/oauth2/idpresponse
   ```

7. Save the Google client ID and client secret for the next step.

Google returns to **Cognito's `/oauth2/idpresponse`**, rather than directly to
the website's Auth.js callback. See [Google's OAuth setup documentation](https://developers.google.com/identity/openid-connect/openid-connect).

## 3. Cognito: add Google and configure the existing app client

In the same pool, open **Social and external providers → Add identity provider →
Google**. Enter the Google client ID and secret, then use `openid email profile`
as the authorized scopes. Configure these attribute mappings:

| Cognito attribute | Google attribute |
| ----------------- | ---------------- |
| `email`           | `email`          |
| `email_verified`  | `email_verified` |
| `name`            | `name`           |

Map any other required pool attributes to attributes Google actually supplies.
A required phone number or another unavailable attribute needs a separate
onboarding decision; Google does not reliably supply phone numbers.

Open **Applications → App clients**, select the client matching
`USER_POOL_CLIENT_ID`, and edit its **Login pages / Managed login** settings:

- Enable Google alongside the existing Cognito user-pool provider.
- Enable **Authorization code grant** and the `openid`, `email`, `profile` scopes.
- Preserve the existing password authentication and refresh settings.
- Allow reading `email`, `email_verified`, `name` and `identities`. Allow writing
  mapped writable attributes such as `email` and `name`. The verification flag
  is handled by the provider mapping rather than normal client write permission.
- Add these exact **Allowed callback URLs**:

  ```text
  https://www.rhhealthcaresimulation.com/api/auth/callback/cognito
  http://localhost:3000/api/auth/callback/cognito
  ```

The localhost callback is for local testing. Add callbacks for other deployed
origins only if they actually serve this app. Existing callbacks should remain.
The website retains its existing Auth.js logout behavior.

See [AWS Google federation](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-social-idp-google.html),
[attribute mapping](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-specifying-attribute-mapping.html)
and [app-client settings](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-client-apps.html).

## 4. Website environment

Set these server-side variables for the website deployment:

```dotenv
# New: the actual Cognito managed-login domain, without a trailing slash.
COGNITO_DOMAIN=https://YOUR-PREFIX.auth.YOUR-REGION.amazoncognito.com

# Keep the existing website origin; use http://localhost:3000 in local development.
NEXTAUTH_URL=https://www.rhhealthcaresimulation.com

# Keep the same values already used by password login.
USER_POOL_ID=YOUR_EXISTING_POOL_ID
USER_POOL_CLIENT_ID=YOUR_EXISTING_APP_CLIENT_ID
USER_POOL_CLIENT_SECRET=YOUR_EXISTING_APP_CLIENT_SECRET
AWS_COGNITO_REGION=YOUR_EXISTING_POOL_REGION
AUTH_SECRET=YOUR_EXISTING_STABLE_AUTH_SECRET
```

The website uses the existing `NEXTAUTH_URL`; no additional URL variable is needed.
If the deployment already uses `NEXTAUTH_SECRET`, keep that existing stable
secret, or use the same value for `AUTH_SECRET`. Do not rotate the session secret
just to enable Google. Existing database, Redis and AWS settings remain in use.
Google's client ID and secret belong in the **Cognito Google provider settings**;
there are no `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` or `NEXT_PUBLIC_*` values
to add to this website. Do not put the Google secret into the Cognito app-client
secret variable.

Rebuild and restart/redeploy the website after configuring the environment. Leaving
`COGNITO_DOMAIN` unset keeps the Google buttons hidden.

## Verification

Run the local authentication tests, including `tests/cognito-google.test.cjs`.
They do not contact the live database, Google or Cognito.

After deploying and completing the console setup, verify with consented test
accounts: an imported database email, an email absent from the database, repeat
Google sign-in, cancellation, and an existing email/password login. The imported
user must retain its original database ID and purchases. Google supplies email
verification, so the application's signup email-code screen is skipped for this
flow. Live OAuth delivery requires the external console setup.
