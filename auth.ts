import { instrumentAwsClient } from "@/lib/logging/aws";

import { createLogger } from "@/lib/logging/logger";
import NextAuth, { CredentialsSignin } from "next-auth";
import Cognito from "next-auth/providers/cognito";
import Credentials from "next-auth/providers/credentials";
import {
  USER_POOL_CLIENT_ID,
  USER_POOL_ID,
  AWS_COGNITO_REGION,
  USER_POOL_CLIENT_SECRET,
  COGNITO_DOMAIN,
} from "./env";
import crypto from "crypto";
import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { resolveCognitoLoginError } from "@/lib/login-errors";
import { enforceAuthRateLimit, RateLimitError } from "@/lib/rateLimit";
import { RedisUnavailableError } from "@/lib/redis";
import {
  ensureCognitoGoogleAccount,
  GoogleAccountError,
} from "@/lib/cognitoGoogleAccount";

const logger = createLogger("integration", "auth.ts");

const cognitoClient = new CognitoIdentityProviderClient({
  region: AWS_COGNITO_REGION,
});
instrumentAwsClient(cognitoClient, "auth.ts");

class CognitoLoginError extends CredentialsSignin {
  constructor(code: string) {
    super();
    this.code = code;
  }
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  logger: {
    error(error) {
      logger.error("Authentication failed", { error });
    },
    warn(code) {
      logger.warning("Authentication warning", { code });
    },
    debug(code) {
      logger.diagnostic("Authentication diagnostic", { code });
    },
  },
  pages: {
    signIn: "/sign-in",
    error: "/sign-in",
  },
  providers: [
    Cognito({
      clientId: USER_POOL_CLIENT_ID,
      issuer: `https://cognito-idp.${AWS_COGNITO_REGION}.amazonaws.com/${USER_POOL_ID}`,
      clientSecret: USER_POOL_CLIENT_SECRET || "",
      checks: ["pkce", "state", "nonce"],
      authorization: {
        ...(COGNITO_DOMAIN && { url: `${COGNITO_DOMAIN}/oauth2/authorize` }),
        params: { scope: "openid email profile", identity_provider: "Google" },
      },
      ...(COGNITO_DOMAIN && {
        token: `${COGNITO_DOMAIN}/oauth2/token`,
        userinfo: `${COGNITO_DOMAIN}/oauth2/userInfo`,
      }),
    }),
    Credentials({
      name: "Cognito Credentials",
      credentials: {
        email: { label: "Email", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) return null;
        const email = (credentials.email as string).trim().toLowerCase();

        try {
          await enforceAuthRateLimit("login", email, request.headers);
          const secretHash = crypto
            .createHmac("sha256", USER_POOL_CLIENT_SECRET)
            .update(email + USER_POOL_CLIENT_ID)
            .digest("base64");

          const command = new InitiateAuthCommand({
            AuthFlow: "USER_PASSWORD_AUTH",
            ClientId: USER_POOL_CLIENT_ID,
            AuthParameters: {
              USERNAME: email,
              PASSWORD: credentials.password as string,
              SECRET_HASH: secretHash,
            },
          });

          const response = await cognitoClient.send(command);

          if (response.AuthenticationResult) {
            return {
              id: email,
              email,
            };
          }
          return null;
        } catch (error) {
          if (error instanceof RateLimitError)
            throw new CognitoLoginError("TOO_MANY_ATTEMPTS");
          if (error instanceof RedisUnavailableError)
            throw new CognitoLoginError("LOGIN_UNAVAILABLE");
          logger.error("Cognito auth error", { error });
          const loginError = await resolveCognitoLoginError(error, email);
          throw new CognitoLoginError(loginError.code);
        }
      },
    }),
  ],
  callbacks: {
    async signIn({ account, profile, user }) {
      if (account?.provider !== "cognito") return true;
      if (!COGNITO_DOMAIN) return "/sign-in?error=GoogleNotConfigured";
      try {
        const linkedUser = await ensureCognitoGoogleAccount(profile || {});
        // The existing dashboard and API flows resolve the application user by email.
        user.email = linkedUser.email;
        return true;
      } catch (error) {
        logger.error("Google sign-in account provisioning failed", { error });
        const code =
          error instanceof GoogleAccountError
            ? error.code
            : "GoogleSignInUnavailable";
        return `/sign-in?error=${code}`;
      }
    },
    async jwt({ token }) {
      if (token.email) token.email = token.email.trim().toLowerCase();
      return token;
    },
  },
});
