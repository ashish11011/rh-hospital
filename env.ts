export const DATABASE_URL: string = process.env.DATABASE_URL!;
export const AWS_BUCKET: string = process.env.BUCKET!;
export const AWS_REGION: string = process.env.REGION!;
export const AWS_SECRET_KEY: string = process.env.SECRET_KEY!;
export const AWS_ACCESS_KEY: string = process.env.ACCESS_KEY!;
export const HDFC_SMARTGATEWAY_AUTHORIZATION =
  process.env.HDFC_SMARTGATEWAY_AUTHORIZATION || process.env.HDFC_AUTHORIZATION || process.env.HDFC_API_KEY_BASE64!;
export const HDFC_SMARTGATEWAY_MERCHANT_ID = process.env.HDFC_SMARTGATEWAY_MERCHANT_ID!;
export const HDFC_SMARTGATEWAY_HEADER_CUSTOMER_ID =
  process.env.HDFC_SMARTGATEWAY_HEADER_CUSTOMER_ID || process.env.HDFC_SMARTGATEWAY_CUSTOMER_ID!;
export const HDFC_SMARTGATEWAY_RESELLER_ID = process.env.HDFC_SMARTGATEWAY_RESELLER_ID;
export const HDFC_SMARTGATEWAY_SESSION_URL = process.env.HDFC_SMARTGATEWAY_SESSION_URL;
export const HDFC_SMARTGATEWAY_ORDER_STATUS_URL = process.env.HDFC_SMARTGATEWAY_ORDER_STATUS_URL;
export const HDFC_SMARTGATEWAY_PAYMENT_PAGE_CLIENT_ID = process.env.HDFC_SMARTGATEWAY_PAYMENT_PAGE_CLIENT_ID;
export const HDFC_SMARTGATEWAY_RETURN_URL = process.env.HDFC_SMARTGATEWAY_RETURN_URL;
export const USER_POOL_ID = process.env.USER_POOL_ID!;
export const USER_POOL_CLIENT_ID = process.env.USER_POOL_CLIENT_ID!;
export const AWS_COGNITO_REGION = process.env.AWS_COGNITO_REGION!;
export const USER_POOL_CLIENT_SECRET = process.env.USER_POOL_CLIENT_SECRET!;
// Full HTTPS user-pool domain, e.g. https://rh-login.auth.ap-south-1.amazoncognito.com.
// Optional until Google federation is configured; credentials login stays available.
export const COGNITO_DOMAIN = process.env.COGNITO_DOMAIN?.trim().replace(
  /\/+$/,
  "",
);
export const SECRET_HASH = process.env.SECRET_HASH!;
