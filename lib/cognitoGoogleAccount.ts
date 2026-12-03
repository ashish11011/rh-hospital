import { db } from "@/lib/dbConfig";
import { user } from "@/db";
import { eq, sql } from "drizzle-orm";

export class GoogleAccountError extends Error {
  constructor(public code: string) {
    super(code);
    this.name = "GoogleAccountError";
  }
}

/** Called only with the Cognito profile validated by Auth.js's OIDC callback. */
export async function ensureCognitoGoogleAccount(profile: {
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  identities?: unknown;
}) {
  if (profile.email_verified !== true || typeof profile.email !== "string") {
    throw new GoogleAccountError("GoogleEmailNotVerified");
  }
  const email = profile.email.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw new GoogleAccountError("GoogleEmailNotVerified");
  }
  // A caller cannot choose an arbitrary managed-login provider and use this path.
  if (
    !Array.isArray(profile.identities) ||
    !profile.identities.some(
      (identity: { providerName?: string }) =>
        identity?.providerName === "Google",
    )
  ) {
    throw new GoogleAccountError("GoogleIdentityRequired");
  }

  const findUsers = () =>
    db
      .select({ id: user.id, email: user.email, isActive: user.isActive })
      .from(user)
      .where(sql`lower(btrim(${user.email})) = ${email}`)
      .limit(2);

  let matches = await findUsers();
  if (matches.length === 0) {
    // The unique email constraint handles two first-time callbacks arriving together.
    await db
      .insert(user)
      .values({
        email,
        name:
          typeof profile.name === "string" && profile.name.trim()
            ? profile.name.trim()
            : email.split("@")[0],
        mobileNumber: "",
        designation: "",
        instituteName: "",
        password: null,
        isVarifiedEmail: true,
      })
      .onConflictDoNothing({ target: user.email });
    matches = await findUsers();
  }
  if (matches.length !== 1) {
    // Never guess between legacy records with case variants of the same email.
    throw new GoogleAccountError("GoogleAccountConflict");
  }
  const existing = matches[0];
  if (existing.isActive === false) {
    throw new GoogleAccountError("GoogleAccountDisabled");
  }
  // Keep the original ID, profile, password and all existing relationships. Only
  // normalize legacy email casing so existing exact-email queries keep working.
  await db
    .update(user)
    .set({ email, isVarifiedEmail: true })
    .where(eq(user.id, existing.id));

  return { id: existing.id, email };
}
