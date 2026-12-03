# Workshop registration with an RH Membership Card

Users can follow **Register for a workshop** from their website card panel, choose an upcoming workshop, and select **RH member · 20% off**. Regular registration remains available.

1. Enter the card's RH registration ID (case insensitive).
2. Request an OTP. SES emails the code to the address stored on the card; this is email verification, not SMS.
3. Enter the six-digit code to unlock the registration form with saved card details.
4. Enter the billing state, choose an available attendance mode and pay 80% of that mode's listed price, rounded to whole rupees. Membership and coupon discounts cannot be combined.

The server requires an active user and an active, paid card with a current activation/validity period. It reloads the card at checkout and uses its owner, name, email, phone, profession, city and organization rather than client-supplied identity. If the card has no organization, the user can supply the institute name.

## Required database preparation

`db/workshopMemberSchema.ts`, exported by `db/index.ts`, defines `workshop_member_verification`; its creation is included in `db/migrations/0007_giant_toad.sql`. Ensure that migration has been applied before enabling membership verification in a deployed environment. Workshop registration also defines a nullable `state` column (`varchar(100)`) for billing; new regular and member registrations require it. The column must exist before deploying the updated website and invoice worker. No migration was generated or applied for the state field. Changing the OTP/session lifetimes requires an application rebuild/restart, with no database migration; existing challenges and sessions retain their saved expiry times.

The table stores one row per card with the workshop, email, a keyed OTP hash, and a hashed verification session. Send timestamps and incorrect-attempt counts live in Redis; the table's legacy counters are unused. Card-row locking serializes concurrent sends, including the first request. Limits persist across application instances/restarts and apply across workshops for the same card.

- Maximum 3 OTP send requests in any rolling 5-minute window, including resends and failed SES sends. A blocked request returns HTTP 429 and `Retry-After` seconds.
- Codes expire after 15 minutes, allow at most 5 incorrect attempts, and are consumed on successful verification. Resending replaces the previous code and verification session.
- A verified session lasts 30 minutes from successful OTP verification, is restricted to its workshop, and uses an HttpOnly, SameSite=Strict cookie scoped to `/api/workshop` (Secure in production). The browser holds a random token; the database stores its SHA-256 hash and expiry. It grants workshop registration access, not a general account sign-in.
- Existing `AUTH_SECRET` (or `NEXTAUTH_SECRET`) must be configured, along with the existing SES credentials/sender configuration. Codes and raw session tokens are never persisted or returned in JSON.

Before verification, the API returns only a masked email address. Registered details are returned after successful verification. Membership cancellation, expiration, deactivation or email changes prevent further discounted checkout.

Membership validity is separate from OTP and session validity. A newly issued paid card activates at payment fulfillment and is valid for two years. A workshop verification expiry requires another OTP; it does not expire the membership. Because there is one verification row per card, requesting another OTP in another tab or for another workshop replaces an existing session even before its 30-minute expiry.

Eligibility compares absolute timestamps. Card activation/validity columns currently use PostgreSQL timestamps without a timezone; the application writes UTC ISO values and Drizzle reads them as UTC. Manual imports must preserve that UTC convention. OTP and session expiry columns use timestamps with a timezone.

## Payments and invoices

The registration stores the listed `workshopAmount`, `couponDiscount: 0`, discounted `payableAmount` and submitted billing `state`. The source selector is removed from the form; registration source defaults to `website`, while UTM tracking is retained. The payment amount uses the same server-calculated price, and payment notes snapshot `memberDiscount`, `rhCardId`, `memberShipId` and `originalAmount`. The invoice worker includes the saved membership discount when reconciling totals and uses the saved state for CGST/SGST versus IGST. Deploy the accompanying `invoice-lambda/invoiceData.mjs` and schema changes with this feature.

Live SES delivery, HDFC payment and deployment must be verified separately after database preparation.
