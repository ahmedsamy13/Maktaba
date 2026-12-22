import nodemailer from 'nodemailer';

/**
 * sendEmail — sends one plain-text email through the configured SMTP server.
 *
 * Used only by forgotPassword. Throws if mail is not configured (or sending
 * fails) so the caller can clear the reset token and return a 500 instead of
 * telling the user "email sent" when nothing was sent.
 *
 * @param {{email: string, subject: string, message: string}} options
 * @returns {Promise<void>}
 */
const sendEmail = async (options) => {
  if (!process.env.EMAIL_HOST || !process.env.EMAIL_USERNAME) {
    throw new Error(
      'Email is not configured (EMAIL_HOST / EMAIL_USERNAME missing)',
    );
  }
  // One transporter per email: simple and fine at template scale.
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT) || 587,
    auth: {
      user: process.env.EMAIL_USERNAME,
      pass: process.env.EMAIL_PASSWORD,
    },
  });

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || 'Template <no-reply@example.com>',
    to: options.email,
    subject: options.subject,
    text: options.message,
  });
};

export default sendEmail;
