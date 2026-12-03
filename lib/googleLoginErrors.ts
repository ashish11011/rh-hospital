const googleLoginErrors: Record<string, string> = {
  GoogleNotConfigured:
    "Google sign-in is not available yet. Please use email and password.",
  GoogleEmailNotVerified:
    "Google did not provide a verified email. Please use a verified Google account.",
  GoogleIdentityRequired: "Please continue with Google to sign in.",
  GoogleAccountConflict:
    "Multiple profiles match this email. Please contact support to link your account.",
  GoogleAccountDisabled: "Your account is disabled. Please contact support.",
  GoogleSignInUnavailable:
    "Unable to finish Google sign-in. Please try again later.",
  AccessDenied:
    "Google sign-in was cancelled or could not be completed. Please try again.",
  OAuthSignin: "Unable to start Google sign-in. Please try again later.",
  OAuthSignInError: "Unable to start Google sign-in. Please try again later.",
  OAuthCallbackError: "Unable to complete Google sign-in. Please try again.",
  CallbackRouteError: "Unable to complete Google sign-in. Please try again.",
};

export function getGoogleLoginError(code: string | null) {
  if (!code) return null;
  return Object.hasOwn(googleLoginErrors, code)
    ? googleLoginErrors[code]
    : "Unable to complete sign-in. Please try again.";
}
