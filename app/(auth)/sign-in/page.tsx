import LoginForm from "@/components/auth/login-form";
import AuthLayout from "@/components/auth/auth-layout";
import { Suspense } from "react";
import { COGNITO_DOMAIN } from "@/env";

export default function Page() {
  return (
    <AuthLayout
      title="Sign In"
      description="Enter your credentials to access your clinical dashboard."
    >
      <Suspense fallback={<div>Loading...</div>}>
        <LoginForm googleEnabled={Boolean(COGNITO_DOMAIN)} />
      </Suspense>
    </AuthLayout>
  );
}
