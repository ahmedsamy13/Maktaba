import nodemailer from 'nodemailer';

// Sends one plain-text email. Throws when SMTP is not configured, so the
// caller can clear the reset token instead of pretending the email was sent.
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
