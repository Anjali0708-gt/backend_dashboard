import { sendmail } from "./sendOtp.js";

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const wrapEmailLayout = (title, bodyHtml) => `
  <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden;">
    <div style="background: #111629; padding: 24px 28px; text-align: center; border-bottom: 3px solid #d4af37;">
      <h1 style="margin: 0; color: #d4af37; font-size: 22px; letter-spacing: 2px;">VK STITCH STUDIO</h1>
      <p style="margin: 6px 0 0; color: #d1d5db; font-size: 13px;">${escapeHtml(title)}</p>
    </div>
    <div style="padding: 28px; color: #1f2937; font-size: 14px; line-height: 1.6;">
      ${bodyHtml}
    </div>
    <div style="background: #f9fafb; padding: 16px 28px; text-align: center; font-size: 12px; color: #6b7280; border-top: 1px solid #e5e7eb;">
      © ${new Date().getFullYear()} VK Stitch Studio • Crafted for Your Story
    </div>
  </div>
`;

export const sendSafeMail = async (to, subject, html) => {
  const cleanTo = String(to || "").trim();
  if (!cleanTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
    return { sent: false, reason: "missing-or-invalid-email" };
  }

  try {
    await sendmail(cleanTo, subject, html);
    return { sent: true };
  } catch (err) {
    console.error(`Email send failed (${subject} -> ${cleanTo}):`, err.message);
    return { sent: false, reason: err.message };
  }
};

export const buildRegisterEmail = ({ name, email }) =>
  wrapEmailLayout(
    "Welcome to VK Stitch Studio",
    `
      <h2 style="margin-top: 0; color: #111629;">Welcome, ${escapeHtml(name || "Customer")}!</h2>
      <p>Your account with <strong>VK Stitch Studio</strong> has been created successfully.</p>
      <p><strong>Registered Email:</strong> ${escapeHtml(email)}</p>
      <p>You can now browse our designer collection, place orders, and book bespoke fitting appointments anytime.</p>
    `
  );

export const buildLoginEmail = ({ name, email }) =>
  wrapEmailLayout(
    "Login Notification",
    `
      <h2 style="margin-top: 0; color: #111629;">Hello ${escapeHtml(name || "Customer")},</h2>
      <p>You have successfully logged in to your <strong>VK Stitch Studio</strong> account.</p>
      <p><strong>Account:</strong> ${escapeHtml(email)}<br/>
      <strong>Time:</strong> ${escapeHtml(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }))}</p>
      <p style="color: #6b7280; font-size: 12px;">If this wasn't you, please reset your password immediately.</p>
    `
  );

export const buildAppointmentEmail = ({ name, serviceName, date, time, phone, appointmentId, notes }) =>
  wrapEmailLayout(
    "Appointment Confirmation",
    `
      <h2 style="margin-top: 0; color: #111629;">Appointment Confirmed!</h2>
      <p>Dear ${escapeHtml(name)}, thank you for booking a fitting with <strong>VK Stitch Studio</strong>.</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #f9fafb; border-radius: 8px;">
        <tr><td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb;"><strong>Booking ID</strong></td><td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb;">${escapeHtml(appointmentId)}</td></tr>
        <tr><td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb;"><strong>Service</strong></td><td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb;">${escapeHtml(serviceName)}</td></tr>
        <tr><td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb;"><strong>Date</strong></td><td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb;">${escapeHtml(date)}</td></tr>
        <tr><td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb;"><strong>Time</strong></td><td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb;">${escapeHtml(time)}</td></tr>
        <tr><td style="padding: 10px 14px;"><strong>Phone</strong></td><td style="padding: 10px 14px;">${escapeHtml(phone)}</td></tr>
      </table>
      ${notes ? `<p><strong>Notes:</strong> ${escapeHtml(notes)}</p>` : ""}
      <p>We look forward to welcoming you at the studio!</p>
    `
  );

export const buildPaymentEmail = ({ name, paymentRef, amount, items }) => {
  const rowsHtml = (items || [])
    .map(
      (item) => `
        <tr>
          <td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb;">${escapeHtml(item.name)}</td>
          <td style="padding: 10px 14px; border-bottom: 1px solid #e5e7eb; text-align: right;">Qty: ${escapeHtml(item.quantity)}</td>
        </tr>
      `
    )
    .join("");

  return wrapEmailLayout(
    "Payment & Order Confirmation",
    `
      <h2 style="margin-top: 0; color: #111629;">Payment Successful!</h2>
      <p>Dear ${escapeHtml(name || "Customer")}, we have received your payment for your order at <strong>VK Stitch Studio</strong>.</p>
      <p><strong>Payment Reference:</strong> ${escapeHtml(paymentRef)}<br/>
      <strong>Total Paid:</strong> ₹${escapeHtml(Number(amount || 0).toLocaleString("en-IN"))}</p>
      ${
        rowsHtml
          ? `<table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #f9fafb; border-radius: 8px;">${rowsHtml}</table>`
          : ""
      }
      <p>Thank you for shopping with VK Stitch Studio!</p>
    `
  );
};
