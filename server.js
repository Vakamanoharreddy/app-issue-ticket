require("dotenv").config();
const express = require("express");
const path = require("path");
const fs = require("fs");
const nodemailer = require("nodemailer");
const cors = require("cors");

const envPath = path.join(__dirname, ".env");
if (!fs.existsSync(envPath)) {
  console.warn("Warning: .env file not found. Create a .env file with SMTP credentials to enable email notifications.");
}

const requiredEnvVars = ["SMTP_USERNAME", "SMTP_PASSWORD", "SENDER_EMAIL"];
const missingEnvVars = requiredEnvVars.filter(name => !process.env[name]);
if (missingEnvVars.length > 0) {
  console.warn(`Warning: Missing environment variables: ${missingEnvVars.join(", ")}. Email notifications will be disabled until they are configured.`);
}

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

const SMTP_SERVER = process.env.SMTP_SERVER || "smtp.gmail.com";
const SMTP_PORT = Number(process.env.SMTP_PORT) || 587;
const SMTP_USERNAME = process.env.SMTP_USERNAME || "";
const SMTP_PASSWORD = process.env.SMTP_PASSWORD || "";
const SENDER_EMAIL = process.env.SENDER_EMAIL || SMTP_USERNAME || "no-reply@example.com";

const transportOptions = {
  host: SMTP_SERVER,
  port: SMTP_PORT,
  secure: SMTP_PORT === 465,
  auth: {
    user: SMTP_USERNAME,
    pass: SMTP_PASSWORD
  },
  tls: {
    rejectUnauthorized: false
  }
};

const transporter = nodemailer.createTransport(transportOptions);
transporter.verify((error, success) => {
  if (error) {
    console.warn("SMTP transport verification failed:", error.message);
  } else {
    console.log("SMTP transport verified. Ready to send email.");
  }
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", smtp: SMTP_SERVER, port: SMTP_PORT, sender: SENDER_EMAIL });
});

app.post("/api/send-email", async (req, res) => {
  const { to = [], cc = [], subject = "Notification", text = "", html = "" } = req.body;

  if (!SMTP_USERNAME || !SMTP_PASSWORD) {
    return res.status(400).json({ error: "SMTP credentials are not configured. Set SMTP_USERNAME and SMTP_PASSWORD." });
  }

  if (!Array.isArray(to) || to.length === 0) {
    return res.status(400).json({ error: "At least one recipient is required." });
  }

  try {
    const info = await transporter.sendMail({
      from: SENDER_EMAIL,
      to: to.join(", "),
      cc: Array.isArray(cc) ? cc.join(", ") : cc,
      subject,
      text,
      html
    });

    res.json({ message: "Email queued successfully.", messageId: info.messageId });
  } catch (error) {
    console.error("SMTP send error:", error);
    res.status(500).json({ error: error.message || "Failed to send email." });
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

const DEFAULT_PORT = Number(process.env.PORT || 5000);
function startServer(port) {
  const server = app.listen(port, () => {
    console.log(`BridgeThings app and SMTP backend running on http://localhost:${port}`);
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      const fallbackPort = port + 1;
      console.warn(`Port ${port} is in use. Trying ${fallbackPort} instead...`);
      startServer(fallbackPort);
    } else {
      console.error("Server startup error:", err);
      process.exit(1);
    }
  });
}

startServer(DEFAULT_PORT);
