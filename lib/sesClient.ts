import { RATE_LIMITS } from "@/lib/constants";
import { runLoggedOperation } from "@/lib/logging/operations";
import { SendEmailCommand } from "@aws-sdk/client-ses";
import { sendLoggedEmail } from "@/lib/sendLoggedEmail";

const EMAIL_SOURCE = "no-reply@rhhealthcaresimulation.com";
const ACCOUNT_REQUEST_ADMIN_EMAIL = "bishnoi11011@gmail.com";

export async function sendContactEnquiryEmail(enquiry: {
  name: string;
  email: string | null;
  mobileNumber: string | null;
  message: string;
  formSource: string | null;
  submittedAt: Date;
}) {
  return runLoggedOperation(
    "integration",
    "lib/sesClient.ts:sendContactEnquiryEmail",
    async () => {
      const fields = [
        ["Full name", enquiry.name],
        ["Email address", enquiry.email || "Not provided"],
        ["Mobile number", enquiry.mobileNumber || "Not provided"],
        ["Form source", enquiry.formSource || "Not specified"],
        [
          "Submitted at (IST)",
          enquiry.submittedAt.toLocaleString("en-IN", {
            dateStyle: "medium",
            timeStyle: "long",
            timeZone: "Asia/Kolkata",
          }),
        ],
        ["Message", enquiry.message || "Not provided"],
      ];
      await sendLoggedEmail(
        new SendEmailCommand({
          Source: EMAIL_SOURCE,
          Destination: {
            ToAddresses: ["rhhealthcaresimulationcenter@gmail.com"],
          },
          Message: {
            Subject: {
              Data: "New website contact enquiry - RH Healthcare",
              Charset: "UTF-8",
            },
            Body: {
              Html: {
                Charset: "UTF-8",
                Data: `<h2>New website contact enquiry</h2>
<table>${fields.map(([label, value]) => `<tr><th style="text-align:left;vertical-align:top;padding:8px">${escapeHtml(label)}</th><td style="padding:8px;white-space:pre-wrap">${escapeHtml(value)}</td></tr>`).join("")}</table>
<p><a href="https://www.rhhealthcaresimulation.com/admin/contact-enquiries">View contact enquiries in the admin panel</a></p>`,
              },
              Text: {
                Charset: "UTF-8",
                Data: `New website contact enquiry\n\n${fields.map(([label, value]) => `${label}: ${value}`).join("\n\n")}\n\nView contact enquiries: https://www.rhhealthcaresimulation.com/admin/contact-enquiries`,
              },
            },
          },
        }),
      );
    },
  );
}

export async function sendWorkshopMemberOtpEmail({
  toEmail,
  otp,
}: {
  toEmail: string;
  otp: string;
}) {
  return runLoggedOperation(
    "integration",
    "lib/sesClient.ts:sendWorkshopMemberOtpEmail",
    async () => {
      await sendLoggedEmail(
        new SendEmailCommand({
          Source: EMAIL_SOURCE,
          Destination: { ToAddresses: [toEmail] },
          Message: {
            Subject: {
              Data: "Verify your RH Membership Card for workshop registration",
            },
            Body: {
              Text: {
                Data: `Your RH Healthcare workshop verification code is ${otp}. It expires in ${RATE_LIMITS.workshopMember.otpValidityMs / 60_000} minutes. Use the latest code if you requested another OTP. Do not share this code. If you did not request it, you can ignore this email.`,
              },
            },
          },
        }),
      );
    },
  );
}

export async function sendRhIdCardCreatedEmail({
  toEmail,
  name,
  memberShipId,
  validityDate,
  orderId,
  amount,
}: {
  toEmail: string;
  name: string;
  memberShipId: string;
  validityDate: Date | null;
  orderId: string;
  amount: number;
}) {
  return runLoggedOperation(
    "integration",
    "lib/sesClient.ts:sendRhIdCardCreatedEmail",
    async () => {
      const paidAmount = new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(amount);
      const validTill =
        validityDate?.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        }) || "Not provided";
      await sendLoggedEmail(
        new SendEmailCommand({
          Source: EMAIL_SOURCE,
          Destination: { ToAddresses: [toEmail] },
          Message: {
            Subject: {
              Data: "Your RH Membership Card Has Been Created - RH Healthcare",
            },
            Body: {
              Html: {
                Data: `
<p>Dear ${escapeHtml(name)},</p>
<p>Your payment has been confirmed and your RH Membership Card has been created successfully.</p>
<p><strong>RH Member ID:</strong> ${escapeHtml(memberShipId)}<br/>
<strong>Valid until:</strong> ${escapeHtml(validTill)}<br/>
<strong>Amount paid:</strong> ${escapeHtml(paidAmount)}<br/>
<strong>Order number:</strong> ${escapeHtml(orderId)}</p>
<p>You can view your card on your dashboard and in the RH Healthcare mobile app.</p>
<p><a href="https://www.rhhealthcaresimulation.com/dashboard/id-card">View your RH Membership Card</a></p>
<p>Warm regards,<br/>RH Healthcare Simulation Team<br/>
Call: +91 9928907780, +91 9829507781<br/>Email: connect.rhhealth@gmail.com</p>`,
              },
              Text: {
                Data: `Dear ${name},\nYour payment is confirmed and your RH Membership Card has been created.\nRH Member ID: ${memberShipId}\nValid until: ${validTill}\nAmount paid: ${paidAmount}\nOrder number: ${orderId}\nView your card: https://www.rhhealthcaresimulation.com/dashboard/id-card`,
              },
            },
          },
        }),
      );
    },
  );
}

type AccountDeletionRequestUser = {
  id?: string | null;
  name?: string | null;
  email: string;
  mobileNumber?: string | null;
  designation?: string | null;
  instituteName?: string | null;
  city?: string | null;
};

function escapeHtml(value: string | null | undefined) {
  return String(value || "N/A")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendAccountDeletionRequestEmails(
  user: AccountDeletionRequestUser,
) {
  return runLoggedOperation(
    "integration",
    "lib/sesClient.ts:sendAccountDeletionRequestEmails",
    async () => {
      const requestedAt = new Date().toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      });

      const adminHtml = `
<p>Hello Admin,</p>

<p>A user has requested account deletion or deactivation from the RH Healthcare dashboard.</p>

<h3>User Details</h3>
<ul>
  <li><strong>User ID:</strong> ${escapeHtml(user.id)}</li>
  <li><strong>Name:</strong> ${escapeHtml(user.name)}</li>
  <li><strong>Email:</strong> ${escapeHtml(user.email)}</li>
  <li><strong>Mobile Number:</strong> ${escapeHtml(user.mobileNumber)}</li>
  <li><strong>Designation:</strong> ${escapeHtml(user.designation)}</li>
  <li><strong>Institute/Hospital:</strong> ${escapeHtml(user.instituteName)}</li>
  <li><strong>City:</strong> ${escapeHtml(user.city)}</li>
  <li><strong>Requested At:</strong> ${escapeHtml(requestedAt)} IST</li>
</ul>

<p>Please review this request and delete or deactivate the account from the admin systems as appropriate.</p>

<p>Regards,<br/>RH Healthcare Simulation Center</p>
`;

      const userHtml = `
<p>Dear ${escapeHtml(user.name || "User")},</p>

<p>Your account deletion or deactivation request has been raised successfully.</p>

<p>Our admin team has been notified and will review your request. You will receive an update once the request has been processed.</p>

<p>
Warm Regards,<br/>
<strong>RH Healthcare Simulation Center</strong><br/>
📧 rhhealthcaresimulationcenter@gmail.com<br/>
🌐 https://www.rhhealthcaresimulation.com
</p>
`;

      await Promise.all([
        sendLoggedEmail(
          new SendEmailCommand({
            Source: EMAIL_SOURCE,
            Destination: {
              ToAddresses: [ACCOUNT_REQUEST_ADMIN_EMAIL],
            },
            Message: {
              Subject: {
                Data: "Account deletion/deactivation request - RH Healthcare",
              },
              Body: {
                Html: { Data: adminHtml },
              },
            },
          }),
        ),
        sendLoggedEmail(
          new SendEmailCommand({
            Source: EMAIL_SOURCE,
            Destination: {
              ToAddresses: [user.email],
            },
            Message: {
              Subject: {
                Data: "Account deletion/deactivation request received",
              },
              Body: {
                Html: { Data: userHtml },
              },
            },
          }),
        ),
      ]);
    },
  );
}

type PaymentEventName =
  "ORDER_FAILED" | "ORDER_SUCCEEDED" | "ORDER_REFUNDED" | "ORDER_REFUND_FAILED";

const paymentEventCopy: Record<
  PaymentEventName,
  { subject: string; heading: string; body: string }
> = {
  ORDER_FAILED: {
    subject: "Payment Failed - RH Healthcare",
    heading: "Payment Failed",
    body: "We could not complete your payment. If any amount was deducted, please contact our support team with your order number.",
  },
  ORDER_SUCCEEDED: {
    subject: "Payment Successful - RH Healthcare",
    heading: "Payment Successful",
    body: "Your payment has been confirmed successfully.",
  },
  ORDER_REFUNDED: {
    subject: "Payment Refunded - RH Healthcare",
    heading: "Payment Refunded",
    body: "Your payment refund has been processed successfully.",
  },
  ORDER_REFUND_FAILED: {
    subject: "Refund Failed - RH Healthcare",
    heading: "Refund Failed",
    body: "We could not complete the refund for this payment. Our team will review this and assist you.",
  },
};

export async function sendPaymentEventEmail({
  toEmail,
  name,
  eventName,
  orderId,
  amount,
  currency,
}: {
  toEmail: string;
  name?: string | null;
  eventName: PaymentEventName;
  orderId: string;
  amount: number;
  currency: string;
}) {
  return runLoggedOperation(
    "integration",
    "lib/sesClient.ts:sendPaymentEventEmail",
    async () => {
      const copy = paymentEventCopy[eventName];
      const formattedAmount = new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: currency || "INR",
        maximumFractionDigits: 2,
      }).format(amount);
      const html = `
<p>Dear ${name || "Participant"},</p>

<p>Greetings from RH Healthcare Simulation Centre.</p>

<h3>${copy.heading}</h3>

<p>${copy.body}</p>

<p>
<strong>Order Number:</strong> ${orderId}<br/>
<strong>Amount:</strong> ${formattedAmount}
</p>

<p>
Warm regards,<br/>
RH Healthcare Simulation Team<br/>
Call: +91 9928907780, +91 9829507781<br/>
Email: connect.rhhealth@gmail.com<br/>
Website: www.rhhealthcaresimulation.com
</p>
`;

      const command = new SendEmailCommand({
        Source: "no-reply@rhhealthcaresimulation.com",
        Destination: {
          ToAddresses: [toEmail],
        },
        Message: {
          Subject: {
            Data: copy.subject,
          },
          Body: {
            Html: { Data: html },
          },
        },
      });

      await sendLoggedEmail(command);
    },
  );
}

export async function sendWorkshopEmail({
  toEmail,
  // name,
}: {
  toEmail: string;
  // name: string;
}) {
  return runLoggedOperation(
    "integration",
    "lib/sesClient.ts:sendWorkshopEmail",
    async () => {
      const html = `
<p>Dear Participant,</p>

<p>Greetings from <strong>RH Healthcare Simulation Center</strong>.</p>

<p>
Thank you for registering for our upcoming workshop. We are delighted to have you join us for:
</p>

<h2 style="color:#0b5e2b;margin-bottom:0;">🩺 PULSE 360°</h2>
<h3 style="margin-top:6px;">National Workshop on Advanced Emergency Care</h3>

<p><em>"Learn. Practice. Respond. Save Lives."</em></p>

<p>
PULSE 360° is a hands-on workshop designed to strengthen your emergency care skills through practical training and expert guidance. Whether you're a student or a healthcare professional, this workshop will help you build confidence in handling critical medical emergencies.
</p>

<p>
The workshop will be conducted in <strong>both Online and Offline modes</strong>, allowing participants to join in the way that's most convenient for them.
</p>

<hr/>

<h3>📅 Workshop Details</h3>

<p>
<strong>📅 Date:</strong> 8 August<br/>
<strong>⏰ Time:</strong> 9:00 AM – 4:00 PM<br/>
<strong>📍 Venue:</strong> RH Healthcare Simulation Center, Triveni Choraha, Gopalpura Road, Jaipur, Rajasthan
</p>

<p>
The workshop focuses on developing essential emergency care skills through practical demonstrations and evidence-based learning.
</p>

<h3>🔑 Workshop Topics</h3>

<ul>
  <li>ABG Sampling and Interpretation</li>
  <li>Pressure Injury Assessment and Advanced Wound Dressing</li>
  <li>DVT Assessment, Prevention and Compression Therapy</li>
  <li>Anaphylactic Shock and Emergency Response</li>
</ul>

<h3>🎯 Who Can Participate?</h3>

<ul>
  <li>Nursing Students</li>
  <li>Nursing Faculty</li>
  <li>Medical Students</li>
  <li>PhD Scholars</li>
</ul>

<h3>📜 Certification & Benefits</h3>

<ul>
  <li>5 CNE Credit Hours</li>
</ul>

<h3>📢 Important Instructions</h3>

<p>
Please join our official WhatsApp group to receive workshop updates, important announcements, and further communication.
</p>

<p>
👉 <a href="https://chat.whatsapp.com/CJ7NRqWx1RL9SCJfuv3x3Q">
Join the Official WhatsApp Group
</a>
</p>

<p>
We look forward to welcoming you to <strong>PULSE 360°</strong> and hope you have a valuable learning experience.
</p>

<br/>

<p>
Warm Regards,<br/><br/>

<strong>RH Healthcare Simulation Center</strong><br/>

📞 +91 9928907780<br/>
📧 rhhealthcaresimulationcenter@gmail.com<br/>
🌐 https://www.rhhealthcaresimulation.com
</p>
`;

      const command = new SendEmailCommand({
        Source: "no-reply@rhhealthcaresimulation.com",
        Destination: {
          ToAddresses: [toEmail],
        },
        Message: {
          Subject: {
            Data: "Workshop Registration Confirmation - RH Healthcare",
          },
          Body: {
            Html: { Data: html },
          },
        },
      });

      await sendLoggedEmail(command);
    },
  );
}

export async function sendSeminarEmail({
  toEmail,
  // name,
}: {
  toEmail: string;
  // name: string;
}) {
  return runLoggedOperation(
    "integration",
    "lib/sesClient.ts:sendSeminarEmail",
    async () => {
      const html = `
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1"
    />
    <meta name="x-apple-disable-message-reformatting" />

    <title>RH Healthcare</title>

    <style>
      html,
      body {
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
      }

      table,
      td {
        border-collapse: collapse;
      }

      table {
        border-spacing: 0;
      }

      img {
        display: block;
        max-width: 100%;
        height: auto;
        border: 0;
      }

      a {
        text-decoration: none;
      }

      @media only screen and (max-width: 600px) {
        .email-wrapper {
          padding: 16px 8px !important;
        }

        .email-container {
          width: 100% !important;
          max-width: 100% !important;
        }

        .header {
          padding: 18px 16px !important;
        }

        .hero-section {
          padding: 32px 20px 16px !important;
        }

        .hero-title {
          font-size: 24px !important;
          line-height: 1.2 !important;
        }

        .title-highlight {
          width: 220px !important;
          max-width: 85% !important;
        }

        .content-section {
          padding: 16px 22px 4px !important;
        }

        .details-section {
          padding: 22px 22px 8px !important;
        }

        .credit-section {
          padding: 14px 22px 0 !important;
        }

        .cta-section {
          padding: 22px 22px 30px !important;
        }

        .footer-section {
          padding: 22px !important;
        }

        .detail-label,
        .detail-value {
          display: block !important;
          width: 100% !important;
          box-sizing: border-box !important;
        }

        .detail-label {
          padding: 14px 16px 5px !important;
        }

        .detail-value {
          padding: 0 16px 14px !important;
          line-height: 1.5 !important;
        }

        .mobile-button {
          display: block !important;
          width: 100% !important;
          box-sizing: border-box !important;
          text-align: center !important;
        }
      }
    </style>
  </head>

  <body
    style="
      width: 100%;
      margin: 0;
      padding: 0;
      background-color: #f6f8f7;
      color: #1f2933;
      font-family: Arial, Helvetica, sans-serif;
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
    "
  >
    <!-- Email preheader -->
    <div
      style="
        display: none;
        max-height: 0;
        max-width: 0;
        overflow: hidden;
        opacity: 0;
        color: transparent;
        font-size: 1px;
        line-height: 1px;
      "
    >
      Your summit registration is confirmed.
    </div>

    <table
      role="presentation"
      width="100%"
      cellpadding="0"
      cellspacing="0"
      border="0"
      class="email-wrapper"
      style="
        width: 100%;
        margin: 0;
        padding: 32px 14px;
        background-color: #f6f8f7;
      "
    >
      <tr>
        <td align="center">
          <!--[if mso]>
          <table role="presentation" width="660" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td>
          <![endif]-->

          <table
            role="presentation"
            width="100%"
            cellpadding="0"
            cellspacing="0"
            border="0"
            class="email-container"
            style="
              width: 100%;
              max-width: 660px;
              margin: 0 auto;
              background-color: #ffffff;
              border: 1px solid #edf1ee;
            "
          >
            <!-- Header -->
            <tr>
              <td
                align="center"
                class="header"
                style="
                  padding: 22px 24px;
                  background-color: #123f2a;
                "
              >
                <p
                  style="
                    margin: 0;
                    color: #ffffff;
                    font-size: 18px;
                    line-height: 1.4;
                    font-weight: 700;
                    letter-spacing: 0.2px;
                  "
                >
                  RH Healthcare
                </p>
              </td>
            </tr>

            <!-- Hero -->
            <tr>
              <td
                align="center"
                class="hero-section"
                style="padding: 42px 36px 20px"
              >
                <h1
                  class="hero-title"
                  style="
                    margin: 8px 0 0;
                    color: #0b0f0d;
                    font-size: 28px;
                    line-height: 1.12;
                    font-weight: 800;
                  "
                >
                  Registration Confirmed
                </h1>

                <div
                  class="title-highlight"
                  style="
                    width: 260px;
                    height: 6px;
                    margin: -5px auto 0;
                    background-color: #b8f05a;
                    font-size: 0;
                    line-height: 0;
                  "
                >
                  &nbsp;
                </div>

                <p
                  style="
                    margin: 12px 0 0;
                    color: #667085;
                    font-size: 15px;
                    line-height: 1.6;
                  "
                >
                  <em>
                    Global Nursing &amp; Summit 2026
                  </em>
                </p>
              </td>
            </tr>

            <!-- Introduction -->
            <tr>
              <td
                class="content-section"
                style="padding: 18px 52px 4px"
              >
                <p
                  style="
                    margin: 0 0 18px;
                    color: #111827;
                    font-size: 16px;
                    line-height: 1.75;
                  "
                >
                  Hey,
                </p>

                <p
                  style="
                    margin: 0;
                    color: #111827;
                    font-size: 16px;
                    line-height: 1.75;
                  "
                >
                  Your seat is confirmed. We are delighted to confirm your
                  registration for the summit. Please keep the details below
                  handy.
                </p>
              </td>
            </tr>

            <!-- Event details -->
            <tr>
              <td
                class="details-section"
                style="padding: 26px 52px 10px"
              >
                <table
                  role="presentation"
                  width="100%"
                  cellpadding="0"
                  cellspacing="0"
                  border="0"
                  style="
                    width: 100%;
                    background-color: #f7fbf8;
                    border: 1px solid #dfeee5;
                  "
                >
                  <tr>
                    <td
                      class="detail-label"
                      width="110"
                      valign="top"
                      style="
                        width: 110px;
                        padding: 16px 18px;
                        color: #667085;
                        font-size: 13px;
                        line-height: 1.4;
                        font-weight: 700;
                        text-transform: uppercase;
                      "
                    >
                      Date
                    </td>

                    <td
                      class="detail-value"
                      valign="top"
                      style="
                        padding: 16px 18px;
                        color: #111827;
                        font-size: 15px;
                        line-height: 1.5;
                        font-weight: 700;
                      "
                    >
                      5th &amp; 6th September 2026
                    </td>
                  </tr>

                  <tr>
                    <td
                      class="detail-label"
                      width="110"
                      valign="top"
                      style="
                        width: 110px;
                        padding: 0 18px 16px;
                        color: #667085;
                        font-size: 13px;
                        line-height: 1.4;
                        font-weight: 700;
                        text-transform: uppercase;
                      "
                    >
                      Mode
                    </td>

                    <td
                      class="detail-value"
                      valign="top"
                      style="
                        padding: 0 18px 16px;
                        color: #111827;
                        font-size: 15px;
                        line-height: 1.5;
                        font-weight: 700;
                      "
                    >
                      Offline &amp; Online
                    </td>
                  </tr>

                  <tr>
                    <td
                      class="detail-label"
                      width="110"
                      valign="top"
                      style="
                        width: 110px;
                        padding: 0 18px 16px;
                        color: #667085;
                        font-size: 13px;
                        line-height: 1.4;
                        font-weight: 700;
                        text-transform: uppercase;
                      "
                    >
                      Venue
                    </td>

                    <td
                      class="detail-value"
                      valign="top"
                      style="
                        padding: 0 18px 16px;
                        color: #111827;
                        font-size: 15px;
                        line-height: 1.5;
                        font-weight: 700;
                        word-break: break-word;
                      "
                    >
                      Rajasthan International Centre (RIC), Jhalana Doongri,
                      Jaipur, Rajasthan
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Credit hours -->
            <tr>
              <td
                class="credit-section"
                style="padding: 16px 52px 0"
              >
                <p
                  style="
                    margin: 0 0 8px;
                    color: #123f2a;
                    font-size: 15px;
                    line-height: 1.5;
                    font-weight: 800;
                  "
                >
                  Credit Hours
                </p>

                <p
                  style="
                    margin: 0;
                    color: #667085;
                    font-size: 14px;
                    line-height: 1.7;
                  "
                >
                  5 CNE Credit Hours for attending 1 day<br />
                  10 CNE Credit Hours for attending both days
                </p>
              </td>
            </tr>

            <!-- WhatsApp CTA -->
            <tr>
              <td
                align="center"
                class="cta-section"
                style="padding: 24px 52px 34px"
              >
                <p
                  style="
                    margin: 0 0 18px;
                    color: #111827;
                    font-size: 15px;
                    line-height: 1.7;
                  "
                >
                  Please join the WhatsApp group for updates and important
                  announcements.
                </p>

                <a
                  href="https://chat.whatsapp.com/D700DEYAzTsIfCe8Nh5Uss"
                  target="_blank"
                  class="mobile-button"
                  style="
                    display: inline-block;
                    padding: 14px 24px;
                    background-color: #15803d;
                    color: #ffffff;
                    font-size: 16px;
                    line-height: 1.3;
                    font-weight: 700;
                    text-align: center;
                    text-decoration: none;
                  "
                >
                  Join WhatsApp Group
                </a>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td
                class="footer-section"
                style="
                  padding: 24px 52px 30px;
                  border-top: 1px solid #e5e7eb;
                  color: #667085;
                  font-size: 13px;
                  line-height: 1.7;
                  word-break: break-word;
                "
              >
                Warm regards,<br />

                <strong style="color: #123f2a">
                  RH Healthcare Simulation Team
                </strong>
                <br />

                <a
                  href="tel:+919928907780"
                  style="color: #667085; text-decoration: none"
                >
                  +91 9928907780
                </a>,
                <a
                  href="tel:+919829507781"
                  style="color: #667085; text-decoration: none"
                >
                  +91 9829507781
                </a>
                <br />

                <a
                  href="mailto:rhhealthcaresimulationcenter@gmail.com"
                  style="
                    color: #15803d;
                    text-decoration: none;
                    word-break: break-all;
                  "
                >
                  rhhealthcaresimulationcenter@gmail.com
                </a>
              </td>
            </tr>

            <!-- Bottom accent -->
            <tr>
              <td
                style="
                  height: 8px;
                  background-color: #15803d;
                  font-size: 0;
                  line-height: 0;
                "
              >
                &nbsp;
              </td>
            </tr>
          </table>

          <!--[if mso]>
              </td>
            </tr>
          </table>
          <![endif]-->
        </td>
      </tr>
    </table>
  </body>
</html>
`;

      const command = new SendEmailCommand({
        Source: "no-reply@rhhealthcaresimulation.com",
        Destination: {
          ToAddresses: [toEmail],
        },
        Message: {
          Subject: {
            Data: "Seminar Registration Confirmation - RH Healthcare",
          },
          Body: {
            Html: { Data: html },
          },
        },
      });

      await sendLoggedEmail(command);
    },
  );
}

export async function sendCoursePurchaseEmail({
  toEmail,
  name,
  courseTitle,
}: {
  toEmail: string;
  name?: string | null;
  courseTitle: string;
}) {
  return runLoggedOperation(
    "integration",
    "lib/sesClient.ts:sendCoursePurchaseEmail",
    async () => {
      const html = `
<p>Dear ${name || "Participant"},</p>

<p>Greetings from RH Healthcare Simulation Centre.</p>

<p>Your course purchase has been confirmed successfully.</p>

<h3>${courseTitle}</h3>

<p>
You can now access this course from your RH Healthcare dashboard under <b>My Courses</b>.
</p>

<p>
If you have any questions or need help accessing your course, please contact our team.
</p>

<p>
Warm regards,<br/>
RH Healthcare Simulation Team<br/>
📞 +91 9928907780, +91 9829507781<br/>
📧 connect.rhhealth@gmail.com<br/>
🌐 www.rhhealthcaresimulation.com
</p>
`;

      const command = new SendEmailCommand({
        Source: "no-reply@rhhealthcaresimulation.com",
        Destination: {
          ToAddresses: [toEmail],
        },
        Message: {
          Subject: {
            Data: "Course Purchase Confirmation - RH Healthcare",
          },
          Body: {
            Html: { Data: html },
          },
        },
      });

      await sendLoggedEmail(command);
    },
  );
}
