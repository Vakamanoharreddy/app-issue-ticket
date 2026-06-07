/* --- TheBridge Things IoT Pvt Ltd JavaScript Engine --- */

// --- DYNAMIC DATA STORAGE & INITIALIZATION ---
// Simple localStorage persistence wrapper
const storage = {
  get: (key, defaultValue) => {
    const val = localStorage.getItem(`thebridge_${key}`);
    return val ? JSON.parse(val) : defaultValue;
  },
  set: (key, value) => {
    localStorage.setItem(`thebridge_${key}`, JSON.stringify(value));
  }
};

// Default Users (with roles and activation statuses)
const defaultUsers = [
  { id: "U-101", username: "manohar", role: "customer", email: "vakamanohar1@gmail.com", active: true, plainPassword: "Mano@1234" },
  { id: "U-102", username: "mani", role: "agent", email: "vakamanoharreddy15@gmail.com", active: true, plainPassword: "Agent@1234" },
  { id: "U-103", username: "quality", role: "agent", email: "quality@gmail.com", active: true, plainPassword: "Qual@1234" },
  { id: "U-104", username: "amma", role: "agent", email: "sriyanshiayanshreddy2223@gmail.com", active: true, plainPassword: "Amma@1234" },
  { id: "U-105", username: "ravi", role: "admin", email: "admin@bridgeiot.io", active: true, plainPassword: "Admin@1234" },
  { id: "U-106", username: "raja", role: "customer", email: "raja@gmail.com", active: false, plainPassword: "Raja@1234" } // Deactivated customer
];

const authStorageKey = "thebridge_auth";
let currentUser = null;
let failedLoginAttempts = 0;
let currentCaptcha = null;
const SESSION_TIMEOUT_MINUTES = 15;
const REMEMBER_ME_DAYS = 14;

function bufferToHex(buffer) {
  return Array.from(new Uint8Array(buffer)).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function hashPassword(password) {
  const data = new TextEncoder().encode(password);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bufferToHex(digest);
}

function isValidEmailOrUsername(value) {
  const normalized = value.trim();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const usernameRegex = /^[a-zA-Z0-9._-]{3,30}$/;
  return emailRegex.test(normalized) || usernameRegex.test(normalized);
}

function isValidPassword(value) {
  return /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[\W_]).{8,}$/.test(value);
}

function generateCaptchaChallenge() {
  const a = Math.floor(Math.random() * 8) + 2;
  const b = Math.floor(Math.random() * 8) + 2;
  return { label: `${a} + ${b}`, answer: String(a + b) };
}

function updateCaptchaChallenge() {
  currentCaptcha = generateCaptchaChallenge();
  const challenge = document.getElementById("captcha-challenge");
  if (challenge) {
    challenge.textContent = currentCaptcha.label;
  }
}

function showLoginFeedback(message, type = "danger") {
  const el = document.getElementById("login-feedback");
  if (!el) return;
  el.textContent = message;
  el.style.color = type === "success" ? "var(--success)" : type === "warning" ? "var(--warning)" : "var(--danger)";
}

function showStep(step) {
  ["credentials", "mfa", "reset", "register"].forEach(key => {
    const panel = document.getElementById(`auth-step-${key}`);
    if (!panel) return;
    if (key === step) {
      panel.classList.remove("auth-step-hidden");
      panel.classList.add("auth-step-active");
    } else {
      panel.classList.add("auth-step-hidden");
      panel.classList.remove("auth-step-active");
    }
  });
}

async function ensureUserHashes(list) {
  let changed = false;
  for (const user of list) {
    if (user.plainPassword) {
      user.passwordHash = await hashPassword(user.plainPassword);
      delete user.plainPassword;
      changed = true;
    } else if (!user.passwordHash) {
      user.passwordHash = await hashPassword(user.username + "@demo");
      changed = true;
    }
  }
  if (changed) {
    storage.set("users", list);
  }
}

function clearStoredAuth() {
  localStorage.removeItem(`thebridge_${authStorageKey}`);
}

function saveStoredAuth(auth) {
  storage.set("auth", auth);
}

function loadStoredAuth() {
  return storage.get("auth", null);
}

function getSessionExpiry(remember) {
  return Date.now() + (remember ? REMEMBER_ME_DAYS * 24 * 60 * 60 * 1000 : SESSION_TIMEOUT_MINUTES * 60 * 1000);
}

function applyLoginMode(isLogin) {
  document.body.classList.toggle("login-mode", isLogin);
}

function updateRoleSelector() {
  const roleSelect = document.getElementById("role-select");
  if (!roleSelect || !currentUser) return;
  roleSelect.value = currentUser.role;
}

function showLoginView() {
  switchView("login");
  showStep("credentials");
  document.getElementById("login-feedback").textContent = "";
  const captchaArea = document.getElementById("captcha-section");
  if (captchaArea) captchaArea.classList.add("hidden");
  updateCaptchaChallenge();
}

function logoutUser() {
  currentUser = null;
  clearStoredAuth();
  showLoginView();
}

async function resumeSession() {
  const auth = loadStoredAuth();
  if (!auth || !auth.userId || !auth.expiry || Date.now() > auth.expiry) {
    clearStoredAuth();
    return false;
  }
  const user = users.find(u => u.id === auth.userId && u.active);
  if (!user) {
    clearStoredAuth();
    return false;
  }
  currentUser = user;
  currentRole = user.role;
  applyLoginMode(false);
  updateRoleSelector();
  return true;
}

async function startLoginFlow() {
  document.getElementById("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const identity = document.getElementById("login-identity").value.trim();
    const password = document.getElementById("login-password").value;
    const remember = document.getElementById("remember-me").checked;

    if (!identity || !password) {
      showLoginFeedback("Please fill in both fields.");
      return;
    }
    if (!isValidEmailOrUsername(identity)) {
      showLoginFeedback("Enter a valid username or email address.");
      return;
    }
    if (!isValidPassword(password)) {
      showLoginFeedback("Password must be at least 8 characters and include uppercase, number, and special character.");
      return;
    }
    if (failedLoginAttempts >= 3) {
      const answer = document.getElementById("captcha-answer").value.trim();
      if (!answer || answer !== currentCaptcha.answer) {
        showLoginFeedback("Captcha answer is incorrect. Please try again.");
        updateCaptchaChallenge();
        return;
      }
    }

    const hash = await hashPassword(password);
    const user = users.find(u => u.active && u.passwordHash === hash && (u.username.toLowerCase() === identity.toLowerCase() || u.email.toLowerCase() === identity.toLowerCase()));

    if (!user) {
      failedLoginAttempts += 1;
      if (failedLoginAttempts >= 3) {
        document.getElementById("captcha-section").classList.remove("hidden");
        updateCaptchaChallenge();
      }
      showLoginFeedback("Invalid credentials. Please try again.");
      return;
    }
    failedLoginAttempts = 0;
    currentUser = user;
    currentRole = user.role;
    saveStoredAuth({ userId: user.id, expiry: getSessionExpiry(remember) });
    applyLoginMode(false);
    updateRoleSelector();
    showLoginFeedback("", "success");

    if (currentRole === "agent") {
      switchView("agent-dashboard");
    } else if (currentRole === "admin") {
      switchView("admin-panel");
    } else {
      switchView("customer-dashboard");
    }
  });

  document.getElementById("toggle-password-btn").addEventListener("click", () => {
    const input = document.getElementById("login-password");
    if (!input) return;
    if (input.type === "password") {
      input.type = "text";
      document.getElementById("toggle-password-btn").textContent = "Hide";
    } else {
      input.type = "password";
      document.getElementById("toggle-password-btn").textContent = "Show";
    }
  });

  document.getElementById("forgot-password-link").addEventListener("click", () => {
    showStep("reset");
    document.getElementById("reset-feedback").textContent = "";
  });

  document.getElementById("register-link").addEventListener("click", (event) => {
    event.preventDefault();
    document.getElementById("register-feedback").textContent = "";
    switchView("register");
  });

  document.getElementById("return-login-link").addEventListener("click", () => {
    showStep("credentials");
    showLoginFeedback("");
  });

  document.getElementById("return-login-from-register-link").addEventListener("click", () => {
    switchView("login");
    showLoginFeedback("");
  });

  document.getElementById("reset-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const email = document.getElementById("reset-email").value.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      document.getElementById("reset-feedback").textContent = "Enter a valid registered email address.";
      return;
    }
    const user = users.find(u => u.email.toLowerCase() === email.toLowerCase());
    if (!user) {
      document.getElementById("reset-feedback").textContent = "No account was found for that email.";
      return;
    }
    document.getElementById("reset-feedback").style.color = "var(--success)";
    document.getElementById("reset-feedback").textContent = "Reset instructions have been sent to your email (simulated).";
    console.log(`[Reset Password] Email request for ${email}`);
  });

  document.getElementById("register-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = document.getElementById("register-username").value.trim();
    const email = document.getElementById("register-email").value.trim();
    const password = document.getElementById("register-password").value;
    const confirmPassword = document.getElementById("register-confirm-password").value;
    const feedback = document.getElementById("register-feedback");

    if (!username || !email || !password || !confirmPassword) {
      feedback.textContent = "All fields are required.";
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      feedback.textContent = "Please enter a valid email address.";
      return;
    }
    if (!isValidEmailOrUsername(username)) {
      feedback.textContent = "Username must be 3-30 characters and may include letters, numbers, dots, underscores, or dashes.";
      return;
    }
    if (password !== confirmPassword) {
      feedback.textContent = "Passwords do not match.";
      return;
    }
    if (!isValidPassword(password)) {
      feedback.textContent = "Password must be at least 8 characters and include uppercase, number, and special character.";
      return;
    }
    if (users.some(u => u.username.toLowerCase() === username.toLowerCase())) {
      feedback.textContent = "That username is already taken.";
      return;
    }
    if (users.some(u => u.email.toLowerCase() === email.toLowerCase())) {
      feedback.textContent = "An account with that email already exists.";
      return;
    }

    const passwordHash = await hashPassword(password);
    const newUserId = `U-${100 + users.length + 1}`;
    const newUser = { id: newUserId, username, role: "customer", email, active: true, passwordHash };
    users.push(newUser);
    saveAllState();

    feedback.style.color = "var(--success)";
    feedback.textContent = "Registration successful. Please sign in with your new account.";
    document.getElementById("register-username").value = "";
    document.getElementById("register-email").value = "";
    document.getElementById("register-password").value = "";
    document.getElementById("register-confirm-password").value = "";
    showStep("credentials");
    showLoginFeedback("Registration complete. Log in to continue.", "success");
  });

  ["social-google", "social-github", "social-microsoft"].forEach(id => {
    const button = document.getElementById(id);
    if (!button) return;
    button.addEventListener("click", () => {
      showLoginFeedback(`Logging in with ${button.textContent.trim()} is not yet connected, but this demo flow is ready.`, "warning");
    });
  });

  const logoutBtn = document.getElementById("logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
      logoutUser();
    });
  }
}

function checkSessionTimeout() {
  const auth = loadStoredAuth();
  if (auth && auth.expiry && Date.now() > auth.expiry) {
    logoutUser();
    alert("Your session has expired due to inactivity. Please log in again.");
  }
}

// Default Knowledge Base
const defaultFAQs = [
  {
    id: "KB-201",
    title: "How to Reset Your Account Password",
    category: "Account Access",
    content: "To reset your password, click on the 'Forgot Password' link on the login page. An email containing a secure link will be sent. The link expires in 15 minutes. Ensure your new password contains 8 characters, a number, and a special character.",
    rating: 4.8,
    votes: 45
  },
  {
    id: "KB-202",
    title: "Understanding Invoice Billing Cycles",
    category: "Billing & Payments",
    content: "Invoices are generated on the 1st of every month. Payments are auto-debited on the 5th using your primary credit card. If a payment fails, we will retry every 48 hours for a total of three attempts before sending a suspension alert.",
    rating: 4.2,
    votes: 22
  },
  {
    id: "KB-203",
    title: "Enabling Single Sign-On (SSO)",
    category: "Account Access",
    content: "SSO can be configured from the admin system integrations panel. TheBridge Things IoT Pvt Ltd supports SAML 2.0, Okta, Azure AD, and Google Workspace. Contact your company IT administrator to retrieve the XML metadata file before setup.",
    rating: 4.9,
    votes: 18
  },
  {
    id: "KB-204",
    title: "Troubleshooting Application Loading Issues",
    category: "Technical Support",
    content: "If the application stalls on loading, clear your browser cache (Ctrl+F5) or try in Incognito mode. Ensure your local firewall is not blocking port 443. Keep your browser updated to Chrome 90+ or Safari 14+ for ideal performance.",
    rating: 4.5,
    votes: 37
  },
  {
    id: "KB-205",
    title: "Requesting Refund or Credit Details",
    category: "Billing & Payments",
    content: "Refund requests must be filed within 14 days of invoice generation. If approved, credits will reflect on your account in 3-5 business days. Please attach billing receipt details when creating a credit ticket.",
    rating: 3.9,
    votes: 31
  }
];

// Default Tickets
const defaultTickets = [
  {
    id: "TKT-1001",
    subject: "Unable to sync Salesforce CRM dashboard data",
    customer: "Sarah Jenkins",
    category: "Technical Support",
    priority: "High",
    status: "In Progress",
    description: "The Salesforce integration has stopped loading CRM pipelines since this morning. The console reports a 401 Unauthorized token mismatch error. We have tried re-authenticating but it failed.",
    createdOn: new Date(Date.now() - 3600000 * 2).toISOString(), // 2 hours ago
    lastUpdated: new Date(Date.now() - 600000).toISOString(), // 10 mins ago
    assignedAgent: "Agent Smith",
    slaDueDate: new Date(Date.now() + 3600000 * 2).toISOString(), // SLA due in 2 hours
    slaBreached: false,
    sentiment: "Negative",
    attachments: [{ name: "error_console_log.txt", size: "12 KB" }],
    history: [
      { action: "Ticket Created", user: "Sarah Jenkins", time: new Date(Date.now() - 3600000 * 2).toISOString() },
      { action: "Auto-Assigned Agent Smith via routing rules", user: "System", time: new Date(Date.now() - 3550000 * 2).toISOString() },
      { action: "Status updated to In Progress", user: "Agent Smith", time: new Date(Date.now() - 600000).toISOString() }
    ],
    comments: [
      { author: "Sarah Jenkins", role: "Customer", body: "We need this fixed urgently as sales reps cannot pull records.", time: new Date(Date.now() - 3600000 * 1.8).toISOString(), isInternal: false },
      { author: "Agent Smith", role: "Agent", body: "Checking integration logs. Looks like a refresh token expired. I'll test authorization.", time: new Date(Date.now() - 600000).toISOString(), isInternal: false },
      { author: "Agent Smith", role: "Agent", body: "Customer sentiment detected as Negative. Keep update frequency high.", time: new Date(Date.now() - 590000).toISOString(), isInternal: true }
    ],
    nps: null, starRating: null, feedbackComments: ""
  },
  {
    id: "TKT-1002",
    subject: "Charged twice for subscription upgrade",
    customer: "Sarah Jenkins",
    category: "Billing & Payments",
    priority: "Medium",
    status: "Open",
    description: "We upgraded to the Business Plan yesterday and my credit card was billed twice for $149.00. I have attached the bank invoice copies.",
    createdOn: new Date(Date.now() - 3600000 * 4).toISOString(), // 4 hours ago
    lastUpdated: new Date(Date.now() - 3600000 * 4).toISOString(),
    assignedAgent: "",
    slaDueDate: new Date(Date.now() + 3600000 * 4).toISOString(), // Due in 4 hours
    slaBreached: false,
    sentiment: "Neutral",
    attachments: [{ name: "bank_receipt.pdf", size: "145 KB" }],
    history: [
      { action: "Ticket Created", user: "Sarah Jenkins", time: new Date(Date.now() - 3600000 * 4).toISOString() }
    ],
    comments: [],
    nps: null, starRating: null, feedbackComments: ""
  },
  {
    id: "TKT-1003",
    subject: "How can I configure MFA for our team?",
    customer: "James R.",
    category: "Account Access",
    priority: "Low",
    status: "Resolved",
    description: "We want to roll out Google Authenticator MFA for all 20 employees. Is there a bulk toggle?",
    createdOn: new Date(Date.now() - 3600000 * 24).toISOString(), // 24 hours ago
    lastUpdated: new Date(Date.now() - 3600000 * 22).toISOString(),
    assignedAgent: "Agent Miller",
    slaDueDate: new Date(Date.now() - 3600000 * 2).toISOString(), // Overdue SLA (Breached)
    slaBreached: true,
    sentiment: "Positive",
    attachments: [],
    history: [
      { action: "Ticket Created", user: "James R.", time: new Date(Date.now() - 3600000 * 24).toISOString() },
      { action: "Assigned Agent Miller", user: "System", time: new Date(Date.now() - 3600000 * 23.9).toISOString() },
      { action: "Ticket resolved. Sent MFA settings guidelines.", user: "Agent Miller", time: new Date(Date.now() - 3600000 * 22).toISOString() }
    ],
    comments: [
      { author: "Agent Miller", role: "Agent", body: "Hello James! You can enable MFA for all users from Admin Panel -> Security Settings. Here is the link to KB-201 for step details.", time: new Date(Date.now() - 3600000 * 22).toISOString(), isInternal: false }
    ],
    nps: 9, starRating: 5, feedbackComments: "Fast support, resolved very quickly! Thank you."
  }
];

// Default SLA Configurations (Response target in minutes, Resolution in minutes)
const defaultSLAs = {
  Critical: { response: 15, resolve: 60 },
  High: { response: 60, resolve: 240 },
  Medium: { response: 120, resolve: 480 },
  Low: { response: 240, resolve: 1440 }
};

// Default Routing Rules
const defaultRouting = [
  { id: "R-101", criteria: "Category === 'Billing & Payments'", targetAgent: "Agent Miller" },
  { id: "R-102", criteria: "Category === 'Technical Support'", targetAgent: "Agent Smith" },
  { id: "R-103", criteria: "Priority === 'Critical'", targetAgent: "Agent Davis" }
];

// System Settings
const defaultSettings = {
  emailNotif: true,
  smsNotif: true,
  slackIntegration: true,
  teamsIntegration: true,
  mfaEnforced: false,
  ssoEnabled: true,
  ipWhitelist: "0.0.0.0/0",
  autoAssignment: true,
  aiClassify: true,
  aiBot: true,
  sentimentAnalysis: true
};

const defaultMailConfig = {
  smtpServer: "smtp.gmail.com",
  smtpPort: 587,
  smtpUsername: "vakamanohar1@gmail.com",
  smtpPassword: "",
  senderEmail: "vakamanohar1@gmail.com",
  ccList: "admin@example.com,info@example.com",
  notifyCustomer: true,
  notifyAgent: true,
  notifyAdmins: true,
  notifyCc: true
};

// Audit Logs
const defaultAuditLogs = [
  { time: new Date(Date.now() - 100000).toISOString(), user: "Super Admin", action: "STATUS_CHANGE", ip: "192.168.1.100", details: "Saved system settings configuration matrix" },
  { time: new Date(Date.now() - 3600000 * 5).toISOString(), user: "Agent Smith", action: "LOGIN", ip: "192.168.1.102", details: "User logged into agent portal dashboard" },
  { time: new Date(Date.now() - 3600000 * 24).toISOString(), user: "Sarah Jenkins", action: "TICKET_CREATE", ip: "192.168.1.105", details: "Created support ticket TKT-1002" }
];

// Notifications
const defaultNotifications = [
  { id: "N-1", title: "New Ticket Assigned", desc: "Ticket TKT-1002 has been automatically routed to your queue.", time: new Date(Date.now() - 600000).toISOString(), unread: true, type: "info" },
  { id: "N-2", title: "SLA Warning Alert", desc: "Critical Ticket TKT-1001 response SLA due in 15 minutes!", time: new Date(Date.now() - 300000).toISOString(), unread: true, type: "warning" },
  { id: "N-3", title: "Slack Integration Status", desc: "Channel #support-feed successfully connected.", time: new Date(Date.now() - 7200000).toISOString(), unread: false, type: "success" }
];

// Initialize application state
let users = storage.get("users", defaultUsers);
let faqs = storage.get("faqs", defaultFAQs);
let tickets = storage.get("tickets", defaultTickets);
let slaPolicies = storage.get("slaPolicies", defaultSLAs);
let routingRules = storage.get("routingRules", defaultRouting);
let settings = storage.get("settings", defaultSettings);
let mailConfig = storage.get("mailConfig", defaultMailConfig);
let auditLogs = storage.get("auditLogs", defaultAuditLogs);
let notifications = storage.get("notifications", defaultNotifications);

let currentRole = "customer"; // Default active role in simulation
let currentView = "customer-dashboard"; // Active view inside the main frame
let activeTicketId = null; // For the detail modal
let selectedUploadFiles = []; // Track files in ticket creation form
let activeCommentTab = "comments"; // Comments vs Internal Notes tab in modal
let activeAdminView = "admin-tab-users"; // Sub-view in Admin Panel

// Translation keys for multilingual support
const translations = {
  en: {
    dashboard: "Dashboard", createTicket: "Create Ticket", myTickets: "My Tickets", kb: "Knowledge Base",
    queue: "My Queue", performance: "Performance & SLA", controlPanel: "Control Panel", auditTrails: "Audit Trails",
    welcome: "Welcome back", newTicket: "Submit New Ticket", openTickets: "Open Tickets", resolvedIssues: "Resolved Issues",
    awaiting: "Awaiting Your Reply"
  },
  es: {
    dashboard: "Tablero", createTicket: "Crear Ticket", myTickets: "Mis Tickets", kb: "Base de Conocimientos",
    queue: "Mi Cola", performance: "Rendimiento y SLA", controlPanel: "Panel de Control", auditTrails: "Auditorías",
    welcome: "Bienvenido de nuevo", newTicket: "Enviar Nuevo Ticket", openTickets: "Tickets Abiertos", resolvedIssues: "Problemas Resueltos",
    awaiting: "Esperando Respuesta"
  },
  de: {
    dashboard: "Dashboard", createTicket: "Ticket Erstellen", myTickets: "Meine Tickets", kb: "Wissensdatenbank",
    queue: "Meine Warteschlange", performance: "Leistung & SLA", controlPanel: "Systemsteuerung", auditTrails: "Prüfpfade",
    welcome: "Willkommen zurück", newTicket: "Neues Ticket Einreichen", openTickets: "Offene Tickets", resolvedIssues: "Gelöste Probleme",
    awaiting: "Warten auf Antwort"
  },
  fr: {
    dashboard: "Tableau de Bord", createTicket: "Créer un Ticket", myTickets: "Mes Tickets", kb: "Base de Connaissances",
    queue: "Ma File d'Attente", performance: "Performance & SLA", controlPanel: "Panneau de Contrôle", auditTrails: "Pistes d'Audit",
    welcome: "Bon retour", newTicket: "Créer un Nouveau Ticket", openTickets: "Tickets Ouverts", resolvedIssues: "Incidents Résolus",
    awaiting: "En Attente de Réponse"
  }
};
let currentLang = "en";

// --- CORE UTILITY FUNCTIONS ---
function saveAllState() {
  storage.set("users", users);
  storage.set("faqs", faqs);
  storage.set("tickets", tickets);
  storage.set("slaPolicies", slaPolicies);
  storage.set("routingRules", routingRules);
  storage.set("settings", settings);
  storage.set("mailConfig", mailConfig);
  storage.set("auditLogs", auditLogs);
  storage.set("notifications", notifications);
}

function parseEmailList(value) {
  return (value || "").split(",").map(item => item.trim()).filter(Boolean);
}

function findUserByDisplayName(displayName) {
  return users.find(u => u.displayName === displayName || u.username === displayName.toLowerCase() || u.email === displayName.toLowerCase());
}

function getCustomerEmail(customerName) {
  const user = findUserByDisplayName(customerName) || users.find(u => u.role === "customer");
  return user ? user.email : "customer@unknown.com";
}

function getAgentEmail(agentName) {
  const user = findUserByDisplayName(agentName) || users.find(u => u.role === "agent" && agentName.includes(u.username));
  if (user) return user.email;
  if (agentName === "Agent Smith") return "smith.support@bridgeiot.com";
  if (agentName === "Agent Miller") return "miller.support@bridgeiot.com";
  if (agentName === "Agent Davis") return "davis.support@bridgeiot.com";
  return "agent@bridgeiot.com";
}

function getAdminEmails() {
  return users.filter(u => u.role === "admin" && u.active).map(u => u.email);
}

function buildTicketEmailRecipients(ticket, includeCustomer = true, includeAgent = true) {
  const recipients = [];
  if (includeCustomer && ticket.customer) {
    recipients.push(getCustomerEmail(ticket.customer));
  }
  if (includeAgent && ticket.assignedAgent) {
    recipients.push(getAgentEmail(ticket.assignedAgent));
  }
  return [...new Set(recipients.filter(Boolean))];
}

function buildTicketEmailCC(ticket) {
  let cc = [];
  if (mailConfig.notifyAdmins) {
    cc = cc.concat(getAdminEmails());
  }
  if (mailConfig.notifyCc) {
    cc = cc.concat(parseEmailList(mailConfig.ccList));
  }
  return [...new Set(cc.filter(Boolean))];
}

async function sendEmailNotification({ to = [], cc = [], subject = "Notification", text = "", html = "" }) {
  if (!settings.emailNotif) {
    addIntegrationLog("Email", "Skipped email notification because email notifications are disabled.", subject);
    return { success: false, message: "Email notifications are disabled." };
  }

  if (!mailConfig.smtpUsername || !mailConfig.smtpPassword || !mailConfig.senderEmail) {
    addIntegrationLog("Email", "Client-side SMTP settings incomplete; using server-side SMTP if available.", subject);
  }

  try {
    const response = await fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to,
        cc,
        subject,
        text,
        html
      })
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "SMTP service error");
    }

    addIntegrationLog("Email", subject, `To: ${to.join(", ")} CC: ${cc.join(", ")}`);
    return { success: true, message: result.message || "Email sent." };
  } catch (error) {
    addIntegrationLog("Email", `Email send failed: ${error.message}`, subject);
    return { success: false, message: error.message };
  }
}

function buildEmailBody(ticket, eventType, extraBody = "") {
  const lines = [];
  lines.push(`Ticket: ${ticket.id}`);
  lines.push(`Subject: ${ticket.subject}`);
  lines.push(`Customer: ${ticket.customer}`);
  if (ticket.assignedAgent) lines.push(`Assigned Agent: ${ticket.assignedAgent}`);
  lines.push(`Priority: ${ticket.priority}`);
  lines.push(`Status: ${ticket.status}`);
  lines.push(`Category: ${ticket.category}`);
  lines.push(`Description: ${ticket.description}`);
  if (extraBody) lines.push(`\n${extraBody}`);
  lines.push(`\nView the ticket in the ticket portal after signing in.`);
  return lines.join("\n");
}

// Write to Audit Trail
function addAuditLog(user, action, details) {
  const log = {
    time: new Date().toISOString(),
    user: user,
    action: action,
    ip: "192.168.1." + Math.floor(Math.random() * 100 + 10),
    details: details
  };
  auditLogs.unshift(log);
  saveAllState();
  renderAuditLogs();
}

// Log integration event to bottom drawer
function addIntegrationLog(channel, text, meta) {
  const logContainer = document.getElementById("integration-logs");
  const emptyMsg = logContainer.querySelector(".drawer-empty");
  if (emptyMsg) emptyMsg.remove();

  const item = document.createElement("div");
  item.className = "integration-log-item";
  item.innerHTML = `
    <div><span class="log-channel-badge ${channel.toLowerCase()}">${channel}</span> ${text}</div>
    <div class="log-meta">${new Date().toLocaleTimeString()} &bull; ${meta}</div>
  `;
  logContainer.prepend(item);
  
  // Open the drawer slightly or bounce to alert the user
  const drawer = document.getElementById("integration-drawer");
  if (!drawer.classList.contains("active")) {
    drawer.classList.add("pulse-alert");
    setTimeout(() => drawer.classList.remove("pulse-alert"), 1000);
  }
}

// Push toast message
function showToast(title, desc, type = "info") {
  // Push into notifications list
  const notif = {
    id: "N-" + Date.now(),
    title: title,
    desc: desc,
    time: new Date().toISOString(),
    unread: true,
    type: type
  };
  notifications.unshift(notif);
  saveAllState();
  renderNotifications();
  
  // Play simulated sound/toast visual using DOM element
  const toast = document.createElement("div");
  toast.className = `notif-item unread`;
  toast.style.position = "fixed";
  toast.style.top = "20px";
  toast.style.right = "20px";
  toast.style.zIndex = "300";
  toast.style.width = "300px";
  toast.style.backgroundColor = "var(--bg-sidebar)";
  toast.style.border = "1px solid var(--primary)";
  toast.style.boxShadow = "0 8px 30px rgba(0,0,0,0.5)";
  toast.style.borderRadius = "8px";
  toast.style.padding = "12px";
  toast.style.animation = "slideDown 0.3s ease-out";
  toast.innerHTML = `
    <div style="display:flex; gap:10px; align-items:center;">
      <div class="notif-icon-circle ${type}">🔔</div>
      <div>
        <div style="font-weight:600; font-size:0.85rem;">${title}</div>
        <div style="font-size:0.75rem; color:var(--text-secondary);">${desc}</div>
      </div>
    </div>
  `;
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.animation = "fadeIn 0.3s reverse forwards";
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// --- RENDERING ROUTINES ---

// Multilingual translations applier
function applyLanguage(lang) {
  currentLang = lang;
  const t = translations[lang];
  
  // Set translated texts
  document.querySelector('[data-view="customer-dashboard"] span').textContent = t.dashboard;
  document.querySelector('[data-view="customer-new-ticket"] span').textContent = t.createTicket;
  document.querySelector('[data-view="customer-tickets"] span').textContent = t.myTickets;
  document.querySelector('[data-view="knowledge-base"] span').textContent = t.kb;
  
  document.querySelector('[data-view="agent-dashboard"] span').textContent = t.queue;
  document.querySelector('[data-view="agent-performance"] span').textContent = t.performance;
  
  document.querySelector('[data-view="admin-panel"] span').textContent = t.controlPanel;
  document.querySelector('[data-view="admin-audit-logs"] span').textContent = t.auditTrails;

  // Header and quick layout adjusts
  const wl = document.querySelector(".welcome-text h1");
  if (wl && wl.querySelector(".user-highlight-name")) {
    wl.innerHTML = `${t.welcome}, <span class="user-highlight-name">${currentRole === 'customer' ? 'Sarah' : currentRole === 'agent' ? 'Agent Smith' : 'Super Admin'}</span>!`;
  }
}

const viewHashMap = {
  login: "login",
  register: "register",
  "customer-dashboard": "customer",
  "customer-tickets": "customer-tickets",
  "knowledge-base": "knowledge-base",
  "agent-dashboard": "agent-dashboard",
  "agent-performance": "agent-performance",
  "admin-panel": "admin-panel",
  "admin-audit-logs": "admin-audit-logs"
};

const hashViewMap = Object.fromEntries(Object.entries(viewHashMap).map(([view, hash]) => [hash, view]));

function getViewFromHash(hash) {
  if (!hash) return null;
  const cleaned = hash.replace(/^#\/?/, "");
  return hashViewMap[cleaned] || null;
}

function updateHashForView(viewId, replace = false) {
  const hash = viewHashMap[viewId];
  if (!hash) return;
  const newHash = `#${hash}`;
  if (window.location.hash !== newHash) {
    if (replace) {
      window.history.replaceState(null, "", newHash);
    } else {
      window.location.hash = newHash;
    }
  }
}

// Switch active view in DOM
function switchView(viewId) {
  currentView = viewId;
  applyLoginMode(viewId === "login" || viewId === "register");
  document.querySelectorAll(".content-view").forEach(v => v.classList.remove("active"));
  document.querySelectorAll(".nav-link").forEach(l => l.classList.remove("active"));
  
  const targetView = document.getElementById(`view-${viewId}`);
  if (targetView) targetView.classList.add("active");
  
  const activeLink = document.querySelector(`.nav-link[data-view="${viewId}"]`);
  if (activeLink) activeLink.classList.add("active");
  
  updateHashForView(viewId);

  // Reload corresponding views
  if (viewId === "customer-dashboard") {
    renderCustomerDashboard();
  } else if (viewId === "customer-tickets") {
    renderCustomerTicketsTable();
  } else if (viewId === "knowledge-base") {
    renderKBGrid();
  } else if (viewId === "agent-dashboard") {
    renderAgentQueue();
  } else if (viewId === "agent-performance") {
    renderAgentPerformanceAndCharts();
  } else if (viewId === "admin-panel") {
    renderAdminPanel();
  } else if (viewId === "admin-audit-logs") {
    renderAuditLogs();
  }
}

// Render Notifications
function renderNotifications() {
  const container = document.getElementById("notif-list-container");
  const countBadge = document.getElementById("notif-badge-count");
  container.innerHTML = "";
  
  const unread = notifications.filter(n => n.unread);
  countBadge.textContent = unread.length;
  countBadge.style.display = unread.length > 0 ? "flex" : "none";
  
  if (notifications.length === 0) {
    container.innerHTML = `<div style="padding: 20px; font-size: 0.8rem; color: var(--text-muted); text-align: center;">No new alerts.</div>`;
    return;
  }
  
  notifications.forEach(n => {
    const item = document.createElement("div");
    item.className = `notif-item ${n.unread ? 'unread' : ''}`;
    
    // Choose icon
    let icon = "⚙️";
    if (n.type === "info") icon = "ℹ️";
    if (n.type === "warning") icon = "⚠️";
    if (n.type === "danger") icon = "🚨";
    if (n.type === "success") icon = "✅";

    item.innerHTML = `
      <div class="notif-icon-circle ${n.type}">${icon}</div>
      <div class="notif-content">
        <div class="notif-title">${n.title}</div>
        <div class="notif-desc">${n.desc}</div>
        <div class="notif-time">${new Date(n.time).toLocaleTimeString()}</div>
      </div>
    `;
    item.addEventListener("click", () => {
      n.unread = false;
      saveAllState();
      renderNotifications();
    });
    container.appendChild(item);
  });
}

// Render Customer Dashboard
function renderCustomerDashboard() {
  const customerTickets = tickets.filter(t => t.customer === "Sarah Jenkins");
  
  // Update counts
  const openCount = customerTickets.filter(t => ["Open", "Assigned", "In Progress"].includes(t.status)).length;
  const resolvedCount = customerTickets.filter(t => ["Resolved", "Closed"].includes(t.status)).length;
  const awaitingCount = customerTickets.filter(t => t.status === "Pending Customer Response").length;
  
  document.getElementById("cust-open-count").textContent = openCount;
  document.getElementById("cust-resolved-count").textContent = resolvedCount;
  document.getElementById("cust-replies-count").textContent = awaitingCount;
  
  // Render recent tickets table
  const tbody = document.querySelector("#customer-recent-tickets-table tbody");
  tbody.innerHTML = "";
  
  // Take top 4 recent
  const sorted = [...customerTickets].sort((a,b) => new Date(b.createdOn) - new Date(a.createdOn)).slice(0, 4);
  
  if (sorted.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">No tickets created yet.</td></tr>`;
    return;
  }
  
  sorted.forEach(t => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${t.id}</strong></td>
      <td>${t.subject}</td>
      <td>${t.category}</td>
      <td><span class="badge priority-${t.priority.toLowerCase()}">${t.priority}</span></td>
      <td><span class="badge status-${t.status.replace(/\s+/g, '').toLowerCase()}">${t.status}</span></td>
      <td>${new Date(t.lastUpdated).toLocaleDateString()}</td>
      <td><button class="btn btn-secondary btn-sm" onclick="openTicketDetail('${t.id}')">View</button></td>
    `;
    tbody.appendChild(tr);
  });
}

// Render Customer Tickets View Table
function renderCustomerTicketsTable() {
  const custStatus = document.getElementById("cust-filter-status").value;
  const custPriority = document.getElementById("cust-filter-priority").value;
  const custSearch = document.getElementById("cust-tickets-search").value.toLowerCase();
  
  const tbody = document.querySelector("#customer-tickets-table tbody");
  tbody.innerHTML = "";
  
  let filtered = tickets.filter(t => t.customer === "Sarah Jenkins");
  
  if (custStatus !== "All") {
    filtered = filtered.filter(t => t.status === custStatus || (custStatus === "Pending Customer Response" && t.status === "Pending Customer Response"));
  }
  if (custPriority !== "All") {
    filtered = filtered.filter(t => t.priority === custPriority);
  }
  if (custSearch) {
    filtered = filtered.filter(t => t.subject.toLowerCase().includes(custSearch) || t.id.toLowerCase().includes(custSearch));
  }
  
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-muted);">No matching tickets found.</td></tr>`;
    return;
  }
  
  filtered.forEach(t => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${t.id}</strong></td>
      <td>${t.subject}</td>
      <td>${t.category}</td>
      <td><span class="badge priority-${t.priority.toLowerCase()}">${t.priority}</span></td>
      <td><span class="badge status-${t.status.replace(/\s+/g, '').toLowerCase()}">${t.status}</span></td>
      <td>${new Date(t.createdOn).toLocaleDateString()}</td>
      <td>${new Date(t.lastUpdated).toLocaleDateString()}</td>
      <td><button class="btn btn-secondary btn-sm" onclick="openTicketDetail('${t.id}')">Open File</button></td>
    `;
    tbody.appendChild(tr);
  });
}

// Render KB Articles Grid
function renderKBGrid(filteredCategory = "All", searchWord = "") {
  const grid = document.getElementById("kb-articles-grid");
  grid.innerHTML = "";
  
  let filtered = faqs;
  if (filteredCategory !== "All") {
    filtered = filtered.filter(f => f.category === filteredCategory);
  }
  if (searchWord) {
    filtered = filtered.filter(f => f.title.toLowerCase().includes(searchWord.toLowerCase()) || f.content.toLowerCase().includes(searchWord.toLowerCase()));
  }
  
  if (filtered.length === 0) {
    grid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 40px 0;">No articles match your query.</div>`;
    return;
  }
  
  filtered.forEach(f => {
    const card = document.createElement("div");
    card.className = "article-card";
    card.innerHTML = `
      <span class="article-cat-badge">${f.category}</span>
      <h3>${f.title}</h3>
      <p>${f.content}</p>
      <div class="article-footer">
        <span class="ratings-stars">★ ${f.rating.toFixed(1)} (${f.votes} votes)</span>
        <button class="btn btn-secondary btn-sm" onclick="rateFAQ('${f.id}')">Rate</button>
      </div>
    `;
    grid.appendChild(card);
  });
}

// FAQ dynamic rating simulation
function rateFAQ(id) {
  const faq = faqs.find(f => f.id === id);
  if (faq) {
    faq.votes += 1;
    // Add small random change to rating
    faq.rating = Math.min(5, Math.max(1, faq.rating + (Math.random() > 0.4 ? 0.1 : -0.1)));
    saveAllState();
    renderKBGrid(document.querySelector(".kb-cat-link.active").getAttribute("data-cat"));
    showToast("Feedback Logged", `Thank you for rating article: "${faq.title}"`, "success");
  }
}

// Render Agent queue
let selectedTickets = new Set();
function renderAgentQueue() {
  const tabFilter = document.querySelector(".left-controls .btn-primary") ? document.querySelector(".left-controls .btn-primary").id : "btn-queue-assigned";
  const priorityFilter = document.getElementById("agent-filter-priority").value;
  const categoryFilter = document.getElementById("agent-filter-category").value;
  const searchVal = document.getElementById("agent-search-queue").value.toLowerCase();
  
  const tbody = document.querySelector("#agent-queue-table tbody");
  tbody.innerHTML = "";
  
  let filtered = [...tickets];
  
  // Left menu filter
  if (tabFilter === "btn-queue-assigned") {
    filtered = filtered.filter(t => t.assignedAgent === "Agent Smith" && t.status !== "Closed");
  } else if (tabFilter === "btn-queue-unassigned") {
    filtered = filtered.filter(t => !t.assignedAgent && t.status !== "Closed");
  } else {
    // All active
    filtered = filtered.filter(t => t.status !== "Closed");
  }
  
  // Top selectors
  if (priorityFilter !== "All") {
    filtered = filtered.filter(t => t.priority === priorityFilter);
  }
  if (categoryFilter !== "All") {
    filtered = filtered.filter(t => t.category === categoryFilter);
  }
  if (searchVal) {
    filtered = filtered.filter(t => t.subject.toLowerCase().includes(searchVal) || t.id.toLowerCase().includes(searchVal) || t.customer.toLowerCase().includes(searchVal));
  }
  
  // Render
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; color: var(--text-muted); padding: 20px;">No tickets found in this queue.</td></tr>`;
    return;
  }
  
  filtered.forEach(t => {
    const tr = document.createElement("tr");
    
    // SLA Ticking display
    let slaText = "N/A";
    let slaClass = "normal";
    
    if (t.status !== "Resolved" && t.status !== "Closed") {
      const diffMs = new Date(t.slaDueDate) - Date.now();
      if (diffMs < 0) {
        slaText = "Breached";
        slaClass = "breached";
      } else {
        const mins = Math.floor(diffMs / 60000);
        if (mins < 60) {
          slaText = `${mins}m left`;
          slaClass = "warning";
        } else {
          const hrs = Math.floor(mins / 60);
          slaText = `${hrs}h ${mins % 60}m`;
          slaClass = "normal";
        }
      }
    } else {
      slaText = t.slaBreached ? "Breached" : "Compliant";
      slaClass = t.slaBreached ? "breached" : "normal";
    }

    // Sentiment badge styling
    const sentClass = t.sentiment.toLowerCase();

    const isChecked = selectedTickets.has(t.id) ? "checked" : "";

    tr.innerHTML = `
      <td><input type="checkbox" class="row-selector" data-id="${t.id}" ${isChecked}></td>
      <td><strong>${t.id}</strong></td>
      <td>${t.subject}</td>
      <td>${t.customer}</td>
      <td><span class="badge priority-${t.priority.toLowerCase()}">${t.priority}</span></td>
      <td><span class="sla-timer-pill ${slaClass}">${slaText}</span></td>
      <td><span class="badge status-${t.status.replace(/\s+/g, '').toLowerCase()}">${t.status}</span></td>
      <td><span class="sentiment-badge ${sentClass}">${t.sentiment}</span></td>
      <td><button class="btn btn-secondary btn-sm" onclick="openTicketDetail('${t.id}')">Manage</button></td>
    `;
    
    // Bind checkbox change
    tr.querySelector(".row-selector").addEventListener("change", (e) => {
      if (e.target.checked) {
        selectedTickets.add(t.id);
      } else {
        selectedTickets.delete(t.id);
      }
      updateBulkPanelVisibility();
    });

    tbody.appendChild(tr);
  });
}

function updateBulkPanelVisibility() {
  const panel = document.getElementById("bulk-panel");
  const countSpan = document.getElementById("bulk-select-count");
  if (selectedTickets.size > 0) {
    panel.style.display = "flex";
    countSpan.textContent = selectedTickets.size;
  } else {
    panel.style.display = "none";
    document.getElementById("bulk-select-all").checked = false;
  }
}

// Bulk Actions Logic
document.getElementById("bulk-select-all").addEventListener("change", (e) => {
  const visibleCheckboxes = document.querySelectorAll("#agent-queue-table tbody .row-selector");
  if (e.target.checked) {
    visibleCheckboxes.forEach(cb => {
      cb.checked = true;
      selectedTickets.add(cb.getAttribute("data-id"));
    });
  } else {
    visibleCheckboxes.forEach(cb => {
      cb.checked = false;
      selectedTickets.delete(cb.getAttribute("data-id"));
    });
  }
  updateBulkPanelVisibility();
});

document.getElementById("bulk-assign-me").addEventListener("click", () => {
  selectedTickets.forEach(id => {
    const t = tickets.find(tkt => tkt.id === id);
    if (t) {
      t.assignedAgent = "Agent Smith";
      t.status = "Assigned";
      t.lastUpdated = new Date().toISOString();
      t.history.push({ action: "Assigned Agent Smith (Bulk)", user: "Agent Smith", time: new Date().toISOString() });
    }
  });
  saveAllState();
  selectedTickets.clear();
  updateBulkPanelVisibility();
  renderAgentQueue();
  showToast("Bulk Assign Complete", "Selected tickets successfully routed to your queue.", "success");
});

document.getElementById("bulk-status-inprog").addEventListener("click", () => {
  selectedTickets.forEach(id => {
    const t = tickets.find(tkt => tkt.id === id);
    if (t) {
      t.status = "In Progress";
      t.lastUpdated = new Date().toISOString();
      t.history.push({ action: "Status set to In Progress (Bulk)", user: "Agent Smith", time: new Date().toISOString() });
    }
  });
  saveAllState();
  selectedTickets.clear();
  updateBulkPanelVisibility();
  renderAgentQueue();
  showToast("Bulk Update Complete", "Selected tickets set to In Progress.", "success");
});

document.getElementById("bulk-status-resolve").addEventListener("click", () => {
  selectedTickets.forEach(id => {
    const t = tickets.find(tkt => tkt.id === id);
    if (t) {
      t.status = "Resolved";
      t.lastUpdated = new Date().toISOString();
      t.history.push({ action: "Ticket marked Resolved (Bulk)", user: "Agent Smith", time: new Date().toISOString() });
    }
  });
  saveAllState();
  selectedTickets.clear();
  updateBulkPanelVisibility();
  renderAgentQueue();
  showToast("Bulk Resolutions Complete", "Selected tickets successfully resolved.", "success");
});

document.getElementById("bulk-close").addEventListener("click", () => {
  selectedTickets.forEach(id => {
    const t = tickets.find(tkt => tkt.id === id);
    if (t) {
      t.status = "Closed";
      t.lastUpdated = new Date().toISOString();
      t.history.push({ action: "Closed (Bulk)", user: "Agent Smith", time: new Date().toISOString() });
    }
  });
  saveAllState();
  selectedTickets.clear();
  updateBulkPanelVisibility();
  renderAgentQueue();
  showToast("Bulk Close Complete", "Selected tickets closed successfully.", "success");
});

document.getElementById("bulk-cancel").addEventListener("click", () => {
  selectedTickets.clear();
  updateBulkPanelVisibility();
  document.querySelectorAll("#agent-queue-table tbody .row-selector").forEach(cb => cb.checked = false);
});

// Render Reports & Analytics
function renderAgentPerformanceAndCharts() {
  // 1. Volumes calculations
  const total = tickets.length;
  const openCount = tickets.filter(t => ["Open", "Assigned", "In Progress", "Pending Customer Response"].includes(t.status)).length;
  const closedCount = tickets.filter(t => ["Resolved", "Closed"].includes(t.status)).length;
  
  // Calculate average compliance
  const resolvedAndClosed = tickets.filter(t => ["Resolved", "Closed"].includes(t.status));
  const compliantCount = resolvedAndClosed.filter(t => !t.slaBreached).length;
  const complianceRate = resolvedAndClosed.length > 0 ? ((compliantCount / resolvedAndClosed.length) * 100).toFixed(1) : "100";
  
  // Calculate CSAT
  const feedbackTickets = tickets.filter(t => t.starRating !== null);
  const avgCsat = feedbackTickets.length > 0 ? (feedbackTickets.reduce((acc, t) => acc + t.starRating, 0) / feedbackTickets.length).toFixed(1) : "4.8";
  
  // NPS score: Promoters(9-10) % - Detractors(0-6) %
  const npsVotes = tickets.filter(t => t.nps !== null);
  let npsScore = 65; // Default mockup default if empty
  if (npsVotes.length > 0) {
    const promoters = npsVotes.filter(t => t.nps >= 9).length;
    const detractors = npsVotes.filter(t => t.nps <= 6).length;
    npsScore = Math.round(((promoters - detractors) / npsVotes.length) * 100);
  }

  document.getElementById("kpi-compliance").textContent = `${complianceRate}%`;
  document.getElementById("kpi-csat").textContent = `${avgCsat} ★`;
  document.getElementById("kpi-nps").textContent = npsScore >= 0 ? `+${npsScore}` : npsScore;
  
  // Draw Volumes SVG Pie Chart
  const volumeChart = document.getElementById("volume-chart-container");
  volumeChart.innerHTML = "";
  const openPct = total > 0 ? Math.round((openCount / total) * 100) : 50;
  const closedPct = 100 - openPct;
  
  // Simple clean circular progress dashboard look
  volumeChart.innerHTML = `
    <svg width="200" height="200" viewBox="0 0 200 200">
      <circle cx="100" cy="100" r="80" fill="none" stroke="var(--border-color)" stroke-width="12" />
      <circle cx="100" cy="100" r="80" fill="none" stroke="var(--primary)" stroke-width="12"
              stroke-dasharray="502.4" stroke-dashoffset="${502.4 - (502.4 * openPct) / 100}" 
              stroke-linecap="round" transform="rotate(-90 100 100)" />
      <text x="100" y="95" text-anchor="middle" font-family="var(--font-heading)" font-size="28" font-weight="700" fill="var(--text-primary)">${openPct}%</text>
      <text x="100" y="125" text-anchor="middle" font-size="12" fill="var(--text-muted)">Active / Open</text>
    </svg>
  `;

  // Draw Category Bar Chart (Horizontal)
  const catChart = document.getElementById("category-chart-container");
  catChart.innerHTML = "";
  
  const categories = ["Technical Support", "Billing & Payments", "Account Access", "Product Feedback"];
  const catCounts = categories.map(cat => tickets.filter(t => t.category === cat).length);
  const maxVal = Math.max(...catCounts, 1);
  
  let chartHtml = `<div style="display:flex; flex-direction:column; gap:16px; width:100%; padding: 10px 0;">`;
  categories.forEach((cat, idx) => {
    const val = catCounts[idx];
    const percentage = (val / maxVal) * 100;
    chartHtml += `
      <div style="display:flex; align-items:center; gap:12px; font-size:0.8rem;">
        <div style="width:140px; text-align:right; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${cat}</div>
        <div style="flex:1; background-color:var(--border-color); height:12px; border-radius:6px; overflow:hidden;">
          <div style="width:${percentage}%; background:linear-gradient(to right, var(--primary), var(--neutral)); height:100%; border-radius:6px;"></div>
        </div>
        <div style="width:30px; font-weight:600;">${val}</div>
      </div>
    `;
  });
  chartHtml += `</div>`;
  catChart.innerHTML = chartHtml;

  // Draw Agent Performance Table
  const tbody = document.getElementById("agent-performance-tbody");
  tbody.innerHTML = "";
  
  const agents = ["Agent Smith", "Agent Miller", "Agent Davis"];
  agents.forEach(ag => {
    const agTickets = tickets.filter(t => t.assignedAgent === ag);
    const agHandled = agTickets.length;
    const agCompliant = agTickets.filter(t => !t.slaBreached && ["Resolved", "Closed"].includes(t.status)).length;
    const compRate = agHandled > 0 ? ((agCompliant / agTickets.filter(t => ["Resolved", "Closed"].includes(t.status)).length || 1) * 100).toFixed(0) : "100";
    
    // csat
    const rated = agTickets.filter(t => t.starRating !== null);
    const csatVal = rated.length > 0 ? (rated.reduce((acc, t) => acc + t.starRating, 0) / rated.length).toFixed(1) + " ★" : "N/A";
    
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${ag}</strong></td>
      <td>${agHandled}</td>
      <td>${agHandled > 0 ? '18 mins' : 'N/A'}</td>
      <td><span class="sla-timer-pill ${compRate >= 90 ? 'normal' : 'warning'}">${compRate}%</span></td>
      <td>${csatVal}</td>
    `;
    tbody.appendChild(tr);
  });
}

// Render Admin Control Panel settings
function renderAdminPanel() {
  // 1. Users list
  const usersTbody = document.getElementById("admin-users-tbody");
  usersTbody.innerHTML = "";
  
  users.forEach(u => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${u.username}</strong></td>
      <td>${u.role.toUpperCase()}</td>
      <td>${u.email}</td>
      <td><span class="badge ${u.active ? 'status-resolved' : 'status-closed'}">${u.active ? 'Active' : 'Deactivated'}</span></td>
      <td>
        <button class="btn btn-secondary btn-sm" onclick="toggleUserActivation('${u.id}')">${u.active ? 'Deactivate' : 'Activate'}</button>
        <button class="btn btn-secondary btn-sm" onclick="changeUserRole('${u.id}')">Swap Role</button>
      </td>
    `;
    usersTbody.appendChild(tr);
  });

  // 2. Routing Rules
  const routingContainer = document.getElementById("routing-rules-list");
  routingContainer.innerHTML = "";
  routingRules.forEach(r => {
    const card = document.createElement("div");
    card.className = "routing-rule-card";
    card.innerHTML = `
      <div class="rule-details">
        <h4>Assign to: <strong>${r.targetAgent}</strong></h4>
        <p>Condition Rule: <code>${r.criteria}</code></p>
      </div>
      <button class="btn btn-danger btn-sm" onclick="deleteRoutingRule('${r.id}')">Remove</button>
    `;
    routingContainer.appendChild(card);
  });
}

// Toggle user activation
window.toggleUserActivation = function(userId) {
  const u = users.find(user => user.id === userId);
  if (u) {
    u.active = !u.active;
    saveAllState();
    renderAdminPanel();
    addAuditLog(currentRole === "admin" ? "Super Admin" : "System", "ROLE_CHANGE", `Toggled user activation status for ${u.username} to ${u.active}`);
    showToast("User Status Updated", `${u.username} is now ${u.active ? 'Active' : 'Deactivated'}.`, "info");
  }
};

// Toggle user role swapping
window.changeUserRole = function(userId) {
  const u = users.find(user => user.id === userId);
  if (u) {
    u.role = u.role === "customer" ? "agent" : u.role === "agent" ? "admin" : "customer";
    saveAllState();
    renderAdminPanel();
    addAuditLog("Super Admin", "ROLE_CHANGE", `Swapped role of ${u.username} to ${u.role}`);
    showToast("User Role Swapped", `${u.username} role updated to ${u.role.toUpperCase()}`, "success");
  }
};

// Delete routing rule
window.deleteRoutingRule = function(ruleId) {
  routingRules = routingRules.filter(r => r.id !== ruleId);
  saveAllState();
  renderAdminPanel();
  addAuditLog("Super Admin", "STATUS_CHANGE", `Deleted routing rule: ${ruleId}`);
};

// Add routing rule
document.getElementById("btn-add-routing-rule").addEventListener("click", () => {
  const criteria = prompt("Enter Javascript condition criteria (e.g. Category === 'Account Access'):");
  const agent = prompt("Enter Target Agent Name (Agent Smith, Agent Miller, Agent Davis):");
  if (criteria && agent) {
    const newRule = {
      id: "R-" + Date.now(),
      criteria: criteria,
      targetAgent: agent
    };
    routingRules.push(newRule);
    saveAllState();
    renderAdminPanel();
    addAuditLog("Super Admin", "STATUS_CHANGE", `Added new rule directing ${criteria} to ${agent}`);
    showToast("Routing Rule Created", "New auto-routing criteria configured.", "success");
  }
});

// Render Audit Logs
function renderAuditLogs() {
  const tbody = document.querySelector("#admin-audit-table tbody");
  tbody.innerHTML = "";
  
  const searchVal = document.getElementById("audit-logs-search").value.toLowerCase();
  const actionFilter = document.getElementById("audit-filter-action").value;
  
  let filtered = auditLogs;
  if (actionFilter !== "All") {
    filtered = filtered.filter(l => l.action === actionFilter);
  }
  if (searchVal) {
    filtered = filtered.filter(l => l.user.toLowerCase().includes(searchVal) || l.details.toLowerCase().includes(searchVal));
  }
  
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No logs match your filter.</td></tr>`;
    return;
  }
  
  filtered.forEach(l => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${new Date(l.time).toLocaleString()}</td>
      <td><strong>${l.user}</strong></td>
      <td><span class="badge priority-${l.action === 'SLA_BREACH' ? 'critical' : l.action === 'ROLE_CHANGE' ? 'medium' : 'low'}">${l.action}</span></td>
      <td><code>${l.ip}</code></td>
      <td>${l.details}</td>
    `;
    tbody.appendChild(tr);
  });
}

// --- TICKET DETAIL MODAL CONTROLS ---
window.openTicketDetail = function(ticketId) {
  activeTicketId = ticketId;
  const t = tickets.find(tkt => tkt.id === ticketId);
  if (!t) return;
  
  document.getElementById("modal-ticket-number").textContent = t.id;
  
  const statusBadge = document.getElementById("modal-ticket-status");
  statusBadge.textContent = t.status;
  statusBadge.className = `badge status-${t.status.replace(/\s+/g, '').toLowerCase()}`;
  
  document.getElementById("modal-ticket-subject").textContent = t.subject;
  document.getElementById("modal-ticket-customer").textContent = t.customer;
  document.getElementById("modal-ticket-agent").textContent = t.assignedAgent || "Unassigned";
  document.getElementById("modal-ticket-sentiment").textContent = t.sentiment;
  document.getElementById("modal-ticket-sentiment").className = `meta-val sentiment-badge ${t.sentiment.toLowerCase()}`;
  document.getElementById("modal-ticket-desc").textContent = t.description;
  
  // Attachments display
  const attachSect = document.getElementById("modal-attachments-section");
  const attachList = document.getElementById("modal-attachments-list");
  attachList.innerHTML = "";
  if (t.attachments && t.attachments.length > 0) {
    attachSect.style.display = "block";
    t.attachments.forEach(file => {
      attachList.innerHTML += `
        <a href="#" class="attachment-item" onclick="alert('Mock File Download: ${file.name}')">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
          ${file.name} (${file.size})
        </a>
      `;
    });
  } else {
    attachSect.style.display = "none";
  }

  // Set controls selectors
  document.getElementById("modal-change-status").value = t.status;
  document.getElementById("modal-change-priority").value = t.priority;
  document.getElementById("modal-change-agent").value = t.assignedAgent;
  
  // Show reopen button for customer if closed/resolved
  const reopenBtn = document.getElementById("btn-modal-reopen");
  if (currentRole === "customer" && ["Resolved", "Closed"].includes(t.status)) {
    reopenBtn.style.display = "block";
  } else {
    reopenBtn.style.display = "none";
  }

  // Render comments
  renderCommentsList();
  renderNotesList();
  renderTimelineHistory();
  
  // Display modal
  document.getElementById("ticket-detail-modal").classList.add("active");
};

// Render comments in modal
function renderCommentsList() {
  const t = tickets.find(tkt => tkt.id === activeTicketId);
  const container = document.getElementById("modal-comments-feed");
  container.innerHTML = "";
  
  const publicComments = t.comments.filter(c => !c.isInternal);
  if (publicComments.length === 0) {
    container.innerHTML = `<div style="text-align:center; color:var(--text-muted); font-size:0.8rem; padding: 20px;">No public comments on this ticket yet.</div>`;
    return;
  }
  
  publicComments.forEach(c => {
    const bubble = document.createElement("div");
    bubble.className = "comment-bubble";
    
    // Highlight @mentions in body
    let bodyText = c.body;
    bodyText = bodyText.replace(/(@\w+)/g, '<strong class="mention">$1</strong>');

    bubble.innerHTML = `
      <div class="comment-bubble-header">
        <span class="comment-author">${c.author} <span class="comment-author-role">(${c.role})</span></span>
        <span class="comment-time">${new Date(c.time).toLocaleTimeString()}</span>
      </div>
      <div class="comment-bubble-body">${bodyText}</div>
    `;
    container.appendChild(bubble);
  });
  container.scrollTop = container.scrollHeight;
}

// Render internal notes
function renderNotesList() {
  const t = tickets.find(tkt => tkt.id === activeTicketId);
  const container = document.getElementById("modal-notes-feed");
  container.innerHTML = "";
  
  const internalNotes = t.comments.filter(c => c.isInternal);
  if (internalNotes.length === 0) {
    container.innerHTML = `<div style="text-align:center; color:var(--text-muted); font-size:0.8rem; padding: 20px;">No internal notes logged. Only team members can read this.</div>`;
    return;
  }
  
  internalNotes.forEach(c => {
    const bubble = document.createElement("div");
    bubble.className = "comment-bubble internal-note";
    bubble.innerHTML = `
      <div class="comment-bubble-header">
        <span class="comment-author" style="color:var(--warning);">${c.author} <span class="comment-author-role">(Internal Team)</span></span>
        <span class="comment-time">${new Date(c.time).toLocaleTimeString()}</span>
      </div>
      <div class="comment-bubble-body">${c.body}</div>
    `;
    container.appendChild(bubble);
  });
  container.scrollTop = container.scrollHeight;
}

// Render timeline history
function renderTimelineHistory() {
  const t = tickets.find(tkt => tkt.id === activeTicketId);
  const container = document.getElementById("modal-ticket-timeline");
  container.innerHTML = "";
  
  t.history.forEach(h => {
    const item = document.createElement("div");
    item.className = "timeline-item";
    item.innerHTML = `
      <div class="timeline-desc"><strong>${h.action}</strong> by ${h.user}</div>
      <div class="timeline-time">${new Date(h.time).toLocaleTimeString()}</div>
    `;
    container.appendChild(item);
  });
  container.scrollTop = container.scrollHeight;
}

// Close modal
document.getElementById("modal-close-btn").addEventListener("click", () => {
  document.getElementById("ticket-detail-modal").classList.remove("active");
  activeTicketId = null;
});

// Handle comment submit
document.getElementById("btn-submit-comment").addEventListener("click", () => {
  const txt = document.getElementById("comment-textarea");
  if (!txt.value.trim() || !activeTicketId) return;
  
  const t = tickets.find(tkt => tkt.id === activeTicketId);
  
  const authorName = currentRole === "customer" ? "Sarah Jenkins" : currentRole === "agent" ? "Agent Smith" : "Super Admin";
  const authorRole = currentRole.charAt(0).toUpperCase() + currentRole.slice(1);
  
  const comment = {
    author: authorName,
    role: authorRole,
    body: txt.value.trim(),
    time: new Date().toISOString(),
    isInternal: false
  };
  
  t.comments.push(comment);
  t.lastUpdated = new Date().toISOString();
  t.history.push({ action: "Added public comment", user: authorName, time: new Date().toISOString() });
  
  // Trigger mock notification channels if selected
  const sendEmail = document.getElementById("chk-notify-email").checked;
  const sendSms = document.getElementById("chk-notify-sms").checked;
  
  if (sendEmail) {
    const recipients = buildTicketEmailRecipients(t, mailConfig.notifyCustomer, mailConfig.notifyAgent);
    const cc = [
      ...buildTicketEmailCC(t),
      ...parseEmailList(document.getElementById("comment-cc-input").value)
    ];

    sendEmailNotification({
      to: recipients,
      cc,
      subject: `New comment on ticket ${t.id}`,
      text: buildEmailBody(t, "New Comment Added", comment.body),
      html: `<p>A new comment has been posted by ${comment.author}.</p><p>${comment.body}</p>`
    }).then(result => {
      if (result.success) {
        showToast("Email Notification Sent", `Comment notification for ${t.id} has been queued.`, "success");
      }
    });
  }
  if (sendSms) {
    addIntegrationLog("SMS", `Alert notification: New comment on ticket ${t.id}`, `To: +1-555-019-3221`);
  }
  
  // Mock external notification logs
  if (settings.slackIntegration) {
    addIntegrationLog("Slack", `Post to #support-feed: Comment added to ${t.id}`, `Webhook OK`);
  }

  saveAllState();
  txt.value = "";
  renderCommentsList();
  renderTimelineHistory();
  
  // Refresh main queues
  if (currentView === "customer-dashboard") renderCustomerDashboard();
  if (currentView === "customer-tickets") renderCustomerTicketsTable();
  if (currentView === "agent-dashboard") renderAgentQueue();
});

// Handle internal note submit
document.getElementById("btn-submit-note").addEventListener("click", () => {
  const txt = document.getElementById("note-textarea");
  if (!txt.value.trim() || !activeTicketId) return;
  
  const t = tickets.find(tkt => tkt.id === activeTicketId);
  const authorName = currentRole === "agent" ? "Agent Smith" : "Super Admin";
  
  const comment = {
    author: authorName,
    role: "Agent",
    body: txt.value.trim(),
    time: new Date().toISOString(),
    isInternal: true
  };
  
  t.comments.push(comment);
  t.lastUpdated = new Date().toISOString();
  t.history.push({ action: "Logged internal note", user: authorName, time: new Date().toISOString() });
  
  saveAllState();
  txt.value = "";
  renderNotesList();
  renderTimelineHistory();
});

// Switch Comments / Notes tabs
document.getElementById("btn-tab-comments").addEventListener("click", (e) => {
  document.getElementById("btn-tab-comments").classList.add("active");
  document.getElementById("btn-tab-notes").classList.remove("active");
  document.getElementById("pane-comments").classList.add("active");
  document.getElementById("pane-notes").classList.remove("active");
});
document.getElementById("btn-tab-notes").addEventListener("click", (e) => {
  if (currentRole === "customer") {
    alert("Access Denied: Customer accounts do not have permission to view internal agent notes.");
    return;
  }
  document.getElementById("btn-tab-notes").classList.add("active");
  document.getElementById("btn-tab-comments").classList.remove("active");
  document.getElementById("pane-notes").classList.add("active");
  document.getElementById("pane-comments").classList.remove("active");
});

// Autocomplete Mentioning list for `@` trigger
const agentUsernames = ["@smith", "@miller", "@davis", "@admin"];
const textarea = document.getElementById("comment-textarea");
const autocompleteMenu = document.getElementById("mention-autocomplete-list");

textarea.addEventListener("input", (e) => {
  const val = e.target.value;
  const cursorIdx = e.target.selectionStart;
  const wordStart = val.lastIndexOf(" ", cursorIdx - 1) + 1;
  const currentWord = val.substring(wordStart, cursorIdx);
  
  if (currentWord.startsWith("@")) {
    const query = currentWord.toLowerCase();
    const matches = agentUsernames.filter(u => u.startsWith(query));
    
    if (matches.length > 0) {
      autocompleteMenu.innerHTML = "";
      matches.forEach(m => {
        const item = document.createElement("div");
        item.className = "mention-autocomplete-item";
        item.textContent = m;
        item.addEventListener("click", () => {
          const before = val.substring(0, wordStart);
          const after = val.substring(cursorIdx);
          textarea.value = before + m + " " + after;
          autocompleteMenu.style.display = "none";
          textarea.focus();
        });
        autocompleteMenu.appendChild(item);
      });
      autocompleteMenu.style.display = "flex";
    } else {
      autocompleteMenu.style.display = "none";
    }
  } else {
    autocompleteMenu.style.display = "none";
  }
});

// Close menu if clicking outside
document.addEventListener("click", (e) => {
  if (e.target !== textarea) autocompleteMenu.style.display = "none";
});

// Reopen Ticket button
document.getElementById("btn-modal-reopen").addEventListener("click", () => {
  if (!activeTicketId) return;
  const t = tickets.find(tkt => tkt.id === activeTicketId);
  if (t) {
    t.status = "Open";
    t.lastUpdated = new Date().toISOString();
    t.history.push({ action: "Ticket re-opened by Customer", user: "Sarah Jenkins", time: new Date().toISOString() });
    
    // reset SLA
    t.slaDueDate = new Date(Date.now() + 3600000 * 4).toISOString();
    t.slaBreached = false;
    
    saveAllState();
    openTicketDetail(activeTicketId);
    showToast("Ticket Re-opened", `Ticket ${t.id} status is now Open.`, "info");
    
    if (currentView === "customer-dashboard") renderCustomerDashboard();
    if (currentView === "customer-tickets") renderCustomerTicketsTable();
  }
});

// Modal detail fields edits
document.getElementById("modal-change-status").addEventListener("change", (e) => {
  if (!activeTicketId) return;
  const t = tickets.find(tkt => tkt.id === activeTicketId);
  const oldStatus = t.status;
  const newStatus = e.target.value;
  
  if (t) {
    t.status = newStatus;
    t.lastUpdated = new Date().toISOString();
    t.history.push({ action: `Status changed from ${oldStatus} to ${newStatus}`, user: currentRole === 'agent' ? 'Agent Smith' : 'Super Admin', time: new Date().toISOString() });
    
    // Log audit
    addAuditLog(currentRole === 'agent' ? 'Agent Smith' : 'Super Admin', "STATUS_CHANGE", `Updated ticket ${t.id} status to ${newStatus}`);
    
    // Trigger customer feedback survey modal if resolved
    if (newStatus === "Resolved") {
      triggerFeedbackSurvey(t.id);
    }
    
    saveAllState();
    openTicketDetail(t.id);
    
    if (currentView === "agent-dashboard") renderAgentQueue();
  }
});

document.getElementById("modal-change-priority").addEventListener("change", (e) => {
  if (!activeTicketId) return;
  const t = tickets.find(tkt => tkt.id === activeTicketId);
  const newPriority = e.target.value;
  
  if (t) {
    t.priority = newPriority;
    t.lastUpdated = new Date().toISOString();
    t.history.push({ action: `Priority set to ${newPriority}`, user: currentRole === 'agent' ? 'Agent Smith' : 'Super Admin', time: new Date().toISOString() });
    
    // Re-adjust SLA target based on settings
    const mins = slaPolicies[newPriority] ? slaPolicies[newPriority].resolve : 480;
    t.slaDueDate = new Date(Date.now() + mins * 60000).toISOString();
    
    saveAllState();
    openTicketDetail(t.id);
    if (currentView === "agent-dashboard") renderAgentQueue();
  }
});

document.getElementById("modal-change-agent").addEventListener("change", (e) => {
  if (!activeTicketId) return;
  const t = tickets.find(tkt => tkt.id === activeTicketId);
  const newAgent = e.target.value;
  
  if (t) {
    t.assignedAgent = newAgent;
    if (newAgent && t.status === "Open") {
      t.status = "Assigned";
    }
    t.lastUpdated = new Date().toISOString();
    t.history.push({ action: `Assigned ticket to ${newAgent || 'Unassigned'}`, user: currentRole === 'agent' ? 'Agent Smith' : 'Super Admin', time: new Date().toISOString() });
    
    // Log notification
    showToast("Ticket Re-assigned", `Ticket ${t.id} assigned to ${newAgent || 'unassigned list'}.`, "info");
    
    // Email notification for reassignment
    const recipients = buildTicketEmailRecipients(t, mailConfig.notifyCustomer, true);
    const cc = buildTicketEmailCC(t);
    if (newAgent) {
      sendEmailNotification({
        to: recipients,
        cc,
        subject: `Ticket ${t.id} Assigned to ${newAgent}`,
        text: buildEmailBody(t, "Ticket Reassigned", `The ticket has been assigned to ${newAgent}.`),
        html: `<p>The ticket has been assigned to <strong>${newAgent}</strong>.</p><p>Ticket subject: ${t.subject}</p>`
      }).then(result => {
        if (result.success) {
          showToast("Email Notification Sent", `Assignment notification for ${t.id} has been queued.`, "success");
        }
      });
    }

    // Integrations log
    if (settings.slackIntegration && newAgent) {
      addIntegrationLog("Slack", `Sent DM alert to ${newAgent}: Assigned ticket ${t.id}`, "Slackbot Response OK");
    }

    saveAllState();
    openTicketDetail(t.id);
    if (currentView === "agent-dashboard") renderAgentQueue();
  }
});

// --- CUSTOMER POST-RESOLUTION FEEDBACK MATRIX ---
let activeFeedbackTicketId = null;
let selectedRatingStars = 0;
let selectedNpsVal = null;

function triggerFeedbackSurvey(tktId) {
  activeFeedbackTicketId = tktId;
  selectedRatingStars = 0;
  selectedNpsVal = null;
  
  // reset visuals
  document.querySelectorAll(".star").forEach(s => s.classList.remove("active"));
  document.querySelectorAll(".nps-digit").forEach(n => n.classList.remove("active"));
  document.getElementById("feedback-comments").value = "";
  document.getElementById("star-rating-text").textContent = "Select rating";
  
  document.getElementById("feedback-modal").classList.add("active");
}

// Stars click hover
document.querySelectorAll(".star").forEach(star => {
  star.addEventListener("click", (e) => {
    const rating = parseInt(e.target.getAttribute("data-rating"));
    selectedRatingStars = rating;
    
    document.querySelectorAll(".star").forEach(s => {
      const sRating = parseInt(s.getAttribute("data-rating"));
      if (sRating <= rating) {
        s.classList.add("active");
      } else {
        s.classList.remove("active");
      }
    });
    
    const ratingLabels = ["Poor", "Fair", "Good", "Very Good", "Excellent"];
    document.getElementById("star-rating-text").textContent = ratingLabels[rating - 1];
  });
});

// NPS selection
document.querySelectorAll(".nps-digit").forEach(digit => {
  digit.addEventListener("click", (e) => {
    const val = parseInt(e.target.getAttribute("data-nps"));
    selectedNpsVal = val;
    
    document.querySelectorAll(".nps-digit").forEach(d => {
      d.classList.remove("active");
    });
    e.target.classList.add("active");
  });
});

// Submit Feedback
document.getElementById("submit-feedback-btn").addEventListener("click", () => {
  if (!activeFeedbackTicketId) return;
  if (selectedRatingStars === 0) {
    alert("Please select a star rating first.");
    return;
  }
  if (selectedNpsVal === null) {
    alert("Please select an NPS rating from the 0-10 scale.");
    return;
  }
  
  const t = tickets.find(tkt => tkt.id === activeFeedbackTicketId);
  if (t) {
    t.starRating = selectedRatingStars;
    t.nps = selectedNpsVal;
    t.feedbackComments = document.getElementById("feedback-comments").value.trim();
    t.history.push({ action: "Customer submitted feedback rating", user: t.customer, time: new Date().toISOString() });
    
    saveAllState();
    
    document.getElementById("feedback-modal").classList.remove("active");
    showToast("Feedback Submitted", "Thank you! Your response helps our support team improve.", "success");
    
    // If details modal is active, reload
    if (activeTicketId === activeFeedbackTicketId) {
      openTicketDetail(activeFeedbackTicketId);
    }
    
    activeFeedbackTicketId = null;
  }
});

document.getElementById("feedback-modal-close-btn").addEventListener("click", () => {
  document.getElementById("feedback-modal").classList.remove("active");
  activeFeedbackTicketId = null;
});

// --- NEW TICKET SUBMISSION ---
const titleInput = document.getElementById("ticket-title");
const categorySelect = document.getElementById("ticket-category");
const prioritySelect = document.getElementById("ticket-priority");
const descInput = document.getElementById("ticket-description");

// Suggest FAQ as-you-type and AI categorization
titleInput.addEventListener("input", (e) => {
  const query = e.target.value.toLowerCase().trim();
  const suggestionsBox = document.getElementById("suggested-kb-list");
  
  if (query.length < 3) {
    suggestionsBox.innerHTML = `<div class="no-suggestions">Type an issue title to load suggestions...</div>`;
    document.getElementById("ai-prediction-panel").style.display = "none";
    return;
  }
  
  // Suggest FAQ
  const matches = faqs.filter(f => f.title.toLowerCase().includes(query) || f.content.toLowerCase().includes(query));
  if (matches.length > 0) {
    suggestionsBox.innerHTML = "";
    matches.slice(0, 3).forEach(m => {
      suggestionsBox.innerHTML += `
        <div class="suggestion-card" onclick="alert('KB Content Preview: \\n\\n${m.content}')">
          <h4>${m.title}</h4>
          <p>${m.content}</p>
        </div>
      `;
    });
  } else {
    suggestionsBox.innerHTML = `<div class="no-suggestions">No matches found. Create a ticket.</div>`;
  }
  
  // Simulated AI Categorization & Sentiment analysis
  if (settings.aiClassify) {
    document.getElementById("ai-prediction-panel").style.display = "block";
    let predCat = "Technical Support";
    let confidence = "89%";
    let sentiment = "Neutral";
    
    if (query.includes("bill") || query.includes("invoice") || query.includes("charge") || query.includes("money") || query.includes("pay")) {
      predCat = "Billing & Payments";
      confidence = "95%";
    } else if (query.includes("login") || query.includes("password") || query.includes("mfa") || query.includes("sso") || query.includes("access")) {
      predCat = "Account Access";
      confidence = "98%";
    } else if (query.includes("great") || query.includes("feature") || query.includes("like") || query.includes("suggest")) {
      predCat = "Product Feedback";
      confidence = "92%";
    }
    
    if (query.includes("broken") || query.includes("error") || query.includes("crash") || query.includes("angry") || query.includes("refusing") || query.includes("bad")) {
      sentiment = "Negative";
    } else if (query.includes("please") || query.includes("thank") || query.includes("helpful") || query.includes("good")) {
      sentiment = "Positive";
    }
    
    document.getElementById("ai-pred-category").textContent = predCat;
    document.getElementById("ai-pred-conf").textContent = confidence;
    
    const sentBadge = document.getElementById("ai-pred-sentiment");
    sentBadge.textContent = sentiment;
    sentBadge.className = `sentiment-badge ${sentiment.toLowerCase()}`;
    
    // Auto-select category if confidence is very high
    if (categorySelect.value === "") {
      categorySelect.value = predCat;
    }
  }
});

// File Upload Drag and Drop
const dropzone = document.getElementById("file-dropzone");
const fileInput = document.getElementById("ticket-file-input");
const filesList = document.getElementById("selected-files");

dropzone.addEventListener("click", () => fileInput.click());

dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.style.borderColor = "var(--primary)";
});
dropzone.addEventListener("dragleave", () => {
  dropzone.style.borderColor = "var(--border-color)";
});
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.style.borderColor = "var(--border-color)";
  handleFiles(e.dataTransfer.files);
});
fileInput.addEventListener("change", (e) => {
  handleFiles(e.target.files);
});

function handleFiles(files) {
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    selectedUploadFiles.push({ name: file.name, size: `${Math.round(file.size / 1024)} KB` });
  }
  renderFilesList();
}

function renderFilesList() {
  filesList.innerHTML = "";
  selectedUploadFiles.forEach((file, idx) => {
    filesList.innerHTML += `
      <div class="file-pill">
        <span>${file.name} (${file.size})</span>
        <span class="file-pill-remove" onclick="removeSelectedFile(${idx})">&times;</span>
      </div>
    `;
  });
}

window.removeSelectedFile = function(idx) {
  selectedUploadFiles.splice(idx, 1);
  renderFilesList();
};

// Form Submit
document.getElementById("new-ticket-form").addEventListener("submit", (e) => {
  e.preventDefault();
  
  const title = titleInput.value.trim();
  const cat = categorySelect.value;
  const priority = prioritySelect.value;
  const desc = descInput.value.trim();
  
  if (!title || !cat || !desc) {
    alert("Please fill out all mandatory fields.");
    return;
  }
  
  // Calculate SLA due date
  const minutes = slaPolicies[priority] ? slaPolicies[priority].resolve : 480;
  const dueDate = new Date(Date.now() + minutes * 60000).toISOString();
  
  // AI Sentiment prediction on description
  let sentiment = "Neutral";
  const descLower = desc.toLowerCase();
  if (descLower.includes("broken") || descLower.includes("error") || descLower.includes("crash") || descLower.includes("angry") || descLower.includes("frustrated") || descLower.includes("urgent") || descLower.includes("failure")) {
    sentiment = "Negative";
  } else if (descLower.includes("thanks") || descLower.includes("helpful") || descLower.includes("great") || descLower.includes("awesome")) {
    sentiment = "Positive";
  }

  const nextTktNum = "TKT-" + (1000 + tickets.length + 1);
  
  // Auto assignment routing rules
  let assignedAgent = "";
  if (settings.autoAssignment) {
    // Check custom routing rules configured
    const matchingRule = routingRules.find(rule => {
      // Evaluate basic JS criteria match (safe evaluate mockup)
      if (rule.criteria.includes("Category === 'Billing & Payments'") && cat === 'Billing & Payments') return true;
      if (rule.criteria.includes("Category === 'Technical Support'") && cat === 'Technical Support') return true;
      if (rule.criteria.includes("Priority === 'Critical'") && priority === 'Critical') return true;
      return false;
    });
    
    if (matchingRule) {
      assignedAgent = matchingRule.targetAgent;
    } else {
      // Default to least loaded agent
      assignedAgent = "Agent Smith";
    }
  }

  const newTkt = {
    id: nextTktNum,
    subject: title,
    customer: "Sarah Jenkins",
    category: cat,
    priority: priority,
    status: assignedAgent ? "Assigned" : "Open",
    description: desc,
    createdOn: new Date().toISOString(),
    lastUpdated: new Date().toISOString(),
    assignedAgent: assignedAgent,
    slaDueDate: dueDate,
    slaBreached: false,
    sentiment: sentiment,
    attachments: [...selectedUploadFiles],
    history: [
      { action: "Ticket Created", user: "Sarah Jenkins", time: new Date().toISOString() }
    ],
    comments: [],
    nps: null, starRating: null, feedbackComments: ""
  };
  
  if (assignedAgent) {
    newTkt.history.push({ action: `Auto-Assigned ${assignedAgent} via routing rules`, user: "System", time: new Date().toISOString() });
    
    // Integration event trigger
    if (settings.slackIntegration) {
      addIntegrationLog("Slack", `Notification: Ticket ${nextTktNum} auto-assigned to ${assignedAgent}`, "Channel #support-feed");
    }
  }
  
  tickets.push(newTkt);
  
  // Log Audit
  addAuditLog("Sarah Jenkins", "TICKET_CREATE", `Created ticket ${nextTktNum} under ${cat} (${priority})`);
  
  saveAllState();

  const recipients = buildTicketEmailRecipients(newTkt, mailConfig.notifyCustomer, mailConfig.notifyAgent);
  const cc = buildTicketEmailCC(newTkt);
  if (recipients.length > 0) {
    sendEmailNotification({
      to: recipients,
      cc,
      subject: `New Ticket Created: ${nextTktNum}`,
      text: buildEmailBody(newTkt, "New Ticket Created", "A new ticket has been created and assigned if auto-assignment rules matched."),
      html: `<p>A new ticket has been created.</p><p><strong>${newTkt.subject}</strong></p><p>${newTkt.description}</p>`
    }).then(result => {
      if (result.success) {
        showToast("Email Notification Sent", `Ticket ${nextTktNum} email notifications queued.`, "success");
      }
    });
  }
  
  // Clear Form
  titleInput.value = "";
  categorySelect.value = "";
  prioritySelect.value = "Medium";
  descInput.value = "";
  selectedUploadFiles = [];
  renderFilesList();
  document.getElementById("ai-prediction-panel").style.display = "none";
  
  // Switch back to customer dashboard
  switchView("customer-dashboard");
  showToast("Ticket Created Successfully", `Your ticket ${nextTktNum} has been added.`, "success");
});

// Voice-to-ticket creation mock
const voiceBtn = document.getElementById("voice-record-btn");
const voiceStatus = document.getElementById("voice-status-msg");

voiceBtn.addEventListener("click", () => {
  voiceStatus.textContent = "Listening...";
  voiceStatus.className = "voice-status recording";
  
  setTimeout(() => {
    descInput.value = "Hello Support, I am currently facing an authorization issue on the primary SSO client login page. The dashboard loads a blank screen with error trace logs. Please check as our agents are stuck.";
    voiceStatus.textContent = "Transcription complete!";
    voiceStatus.className = "voice-status";
    
    // Trigger input change logic
    titleInput.value = "SSO client login authorization failing";
    titleInput.dispatchEvent(new Event("input"));
  }, 2000);
});

// --- SLA BACKGROUND ENGINE TICKER ---
// Ticks every second to decrement SLA times and trigger breach alerts
setInterval(() => {
  let hasChanges = false;
  
  tickets.forEach(t => {
    // Only check active tickets
    if (!["Resolved", "Closed"].includes(t.status)) {
      const diffMs = new Date(t.slaDueDate) - Date.now();
      
      // SLA breached alert
      if (diffMs <= 0 && !t.slaBreached) {
        t.slaBreached = true;
        hasChanges = true;
        
        // Auto-escalation: upgrade priority if critical/high
        let details = `SLA breached for ticket ${t.id}.`;
        if (t.priority === "Medium") {
          t.priority = "High";
          details += " Auto-escalated to High priority.";
        } else if (t.priority === "High") {
          t.priority = "Critical";
          details += " Auto-escalated to Critical priority.";
        }
        
        t.history.push({ action: "SLA Breached - Ticket Escaped SLA Target", user: "System", time: new Date().toISOString() });
        
        addAuditLog("System", "SLA_BREACH", details);
        showToast("SLA Policy Breach!", `${t.id} has violated resolution SLA target. Escalated.`, "danger");
        
        // Slack / Teams integration logs
        if (settings.slackIntegration) {
          addIntegrationLog("Slack", `🚨 SLA BREACH: Ticket ${t.id} is overdue. Escalated!`, "#ops-escalations");
        }
        if (settings.teamsIntegration) {
          addIntegrationLog("Teams", `Alert: Ticket ${t.id} exceeded policy response times.`, "Tier-2 Incident Board");
        }
      }
    }
  });
  
  if (hasChanges) {
    saveAllState();
    if (currentView === "agent-dashboard") renderAgentQueue();
  }
  
  // If detail modal is open, update countdown timer
  if (activeTicketId) {
    const t = tickets.find(tkt => tkt.id === activeTicketId);
    const timerElem = document.getElementById("modal-sla-countdown");
    const descElem = document.getElementById("modal-sla-status-text");
    
    if (t && !["Resolved", "Closed"].includes(t.status)) {
      const diffMs = new Date(t.slaDueDate) - Date.now();
      if (diffMs < 0) {
        timerElem.textContent = "BREACHED";
        timerElem.className = "sla-countdown-timer breached";
        descElem.textContent = `Breached past SLA window limit.`;
      } else {
        const totalSecs = Math.floor(diffMs / 1000);
        const hrs = Math.floor(totalSecs / 3600);
        const mins = Math.floor((totalSecs % 3600) / 60);
        const secs = totalSecs % 60;
        
        timerElem.textContent = `${hrs.toString().padStart(2, '0')}h ${mins.toString().padStart(2, '0')}m ${secs.toString().padStart(2, '0')}s`;
        
        if (mins < 15 && hrs === 0) {
          timerElem.className = "sla-countdown-timer warning";
          descElem.textContent = `Nearing breach! Less than 15 mins left.`;
        } else {
          timerElem.className = "sla-countdown-timer normal";
          descElem.textContent = `Goal Response Limit: ${t.priority} resolution`;
        }
      }
    } else if (t) {
      timerElem.textContent = t.slaBreached ? "BREACHED" : "COMPLIANT";
      timerElem.className = t.slaBreached ? "sla-countdown-timer breached" : "sla-countdown-timer normal";
      descElem.textContent = "Ticket resolved/closed.";
    }
  }
}, 1000);

// --- FLOATING AI CHATBOT SYSTEM ---
const chatToggle = document.getElementById("chatbot-toggle");
const chatWindow = document.getElementById("chatbot-window");
const chatClose = document.getElementById("chatbot-close-btn");
const chatSend = document.getElementById("chatbot-send-btn");
const chatInput = document.getElementById("chatbot-input");
const chatMessages = document.getElementById("chatbot-messages");

chatToggle.addEventListener("click", () => {
  const visible = chatWindow.style.display !== "none";
  chatWindow.style.display = visible ? "none" : "flex";
});

chatClose.addEventListener("click", () => {
  chatWindow.style.display = "none";
});

chatSend.addEventListener("click", handleChatSend);
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleChatSend();
});

function handleChatSend() {
  const query = chatInput.value.trim();
  if (!query) return;
  
  // Render user bubble
  chatMessages.innerHTML += `<div class="msg user-msg">${query}</div>`;
  chatInput.value = "";
  chatMessages.scrollTop = chatMessages.scrollHeight;
  
  // Simple smart answer mock
  setTimeout(() => {
    let reply = "I'm analyzing your request. I can help search FAQs or create a ticket. For password problems, look at KB-201. For billing, check KB-202.";
    const queryLower = query.toLowerCase();
    
    if (queryLower.includes("password") || queryLower.includes("login")) {
      reply = "It looks like you have an account access query. 💡 <strong>KB-201: How to Reset Account Password</strong> describes how. Simply click Forgot Password or toggle SSO config in Settings.";
    } else if (queryLower.includes("bill") || queryLower.includes("charge") || queryLower.includes("invoice")) {
      reply = "Billing issues are handled by Tier 1 billing queue. 💵 Refer to <strong>KB-202: Invoice Billing Cycles</strong>. Auto debits happen on the 5th.";
    } else if (queryLower.includes("create ticket") || queryLower.includes("submit ticket")) {
      reply = "Sure! Tell me the title and category of your issue, and I can create the ticket directly for you in the system.";
    } else if (queryLower.includes("sso") || queryLower.includes("single sign")) {
      reply = "Single Sign-on configurations details are available in 🔐 <strong>KB-203: Enabling Single Sign-On (SSO)</strong>. Make sure SAML metadata is loaded.";
    }
    
    chatMessages.innerHTML += `<div class="msg bot-msg">${reply}</div>`;
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }, 1000);
}

// --- ADMIN SETTINGS FORM SAVING ---
document.getElementById("admin-sla-form").addEventListener("submit", (e) => {
  e.preventDefault();
  
  // Read values
  document.querySelectorAll(".sla-val").forEach(input => {
    const priority = input.getAttribute("data-priority");
    const type = input.getAttribute("data-type");
    const val = parseInt(input.value);
    
    if (slaPolicies[priority]) {
      slaPolicies[priority][type] = val;
    }
  });
  
  saveAllState();
  addAuditLog("Super Admin", "STATUS_CHANGE", "Updated SLA target policy configuration thresholds");
  showToast("SLA Saved", "SLA Policy configuration guidelines updated.", "success");
});

// Settings checkboxes changes
const settingsCheckboxes = [
  { id: "setting-email", key: "emailNotif" },
  { id: "setting-sms", key: "smsNotif" },
  { id: "setting-auto-assign", key: "autoAssignment" },
  { id: "setting-ai-classify", key: "aiClassify" },
  { id: "setting-ai-bot", key: "aiBot" },
  { id: "setting-sentiment", key: "sentimentAnalysis" }
];

settingsCheckboxes.forEach(cb => {
  const el = document.getElementById(cb.id);
  if (el) {
    el.checked = settings[cb.key];
    el.addEventListener("change", (e) => {
      settings[cb.key] = e.target.checked;
      saveAllState();
      
      // Update visibility of elements
      if (cb.key === "aiBot") {
        document.getElementById("chatbot-toggle").style.display = e.target.checked ? "flex" : "none";
      }
      
      addAuditLog("Super Admin", "STATUS_CHANGE", `Toggled setting: ${cb.key} to ${e.target.checked}`);
      showToast("Settings Updated", "General system config options saved.", "info");
    });
  }
});

// Mail configuration fields
const smtpFields = [
  { id: "smtp-server", key: "smtpServer" },
  { id: "smtp-port", key: "smtpPort" },
  { id: "smtp-username", key: "smtpUsername" },
  { id: "smtp-password", key: "smtpPassword" },
  { id: "sender-email", key: "senderEmail" },
  { id: "smtp-cc-list", key: "ccList" }
];

smtpFields.forEach(field => {
  const el = document.getElementById(field.id);
  if (!el) return;
  el.value = mailConfig[field.key];
  el.addEventListener("blur", () => {
    mailConfig[field.key] = field.id === "smtp-port" ? Number(el.value) : el.value;
    saveAllState();
    addAuditLog("Super Admin", "STATUS_CHANGE", `Updated SMTP setting: ${field.key}`);
  });
});

const smtpToggleFields = [
  { id: "setting-notify-customer", key: "notifyCustomer" },
  { id: "setting-notify-agent", key: "notifyAgent" },
  { id: "setting-notify-admins", key: "notifyAdmins" }
];

smtpToggleFields.forEach(field => {
  const el = document.getElementById(field.id);
  if (!el) return;
  el.checked = mailConfig[field.key];
  el.addEventListener("change", (e) => {
    mailConfig[field.key] = e.target.checked;
    saveAllState();
    addAuditLog("Super Admin", "STATUS_CHANGE", `Toggled SMTP notification: ${field.key} to ${e.target.checked}`);
  });
});

// Whitelist IP edit
const ipInput = document.getElementById("setting-ips");
ipInput.addEventListener("blur", (e) => {
  settings.ipWhitelist = e.target.value;
  saveAllState();
  addAuditLog("Super Admin", "STATUS_CHANGE", `Updated IP whitelists to ${e.target.value}`);
});

// Role Switcher selection logic (RBAC)
const roleSelect = document.getElementById("role-select");
roleSelect.addEventListener("change", (e) => {
  currentRole = e.target.value;
  
  // Hide all groups
  document.querySelectorAll(".nav-group").forEach(g => g.classList.remove("active"));
  
  // Update sidebar profile
  const sidebarAvatar = document.getElementById("sidebar-avatar");
  const sidebarUsername = document.getElementById("sidebar-username");
  const sidebarUserrole = document.getElementById("sidebar-userrole");
  
  if (currentRole === "customer") {
    document.getElementById("nav-customer").classList.add("active");
    sidebarAvatar.textContent = "C";
    sidebarUsername.textContent = "Sarah Jenkins";
    sidebarUserrole.textContent = "Customer Profile";
    switchView("customer-dashboard");
  } else if (currentRole === "agent") {
    document.getElementById("nav-agent").classList.add("active");
    sidebarAvatar.textContent = "A";
    sidebarUsername.textContent = "Agent Smith";
    sidebarUserrole.textContent = "Support Specialist";
    switchView("agent-dashboard");
  } else if (currentRole === "admin") {
    document.getElementById("nav-admin").classList.add("active");
    sidebarAvatar.textContent = "AD";
    sidebarUsername.textContent = "Super Admin";
    sidebarUserrole.textContent = "Administrator";
    switchView("admin-panel");
  }
  
  addAuditLog("System", "LOGIN", `Simulated role switch: user active session set to ${currentRole}`);
  showToast("Role Shifted", `Switched portal context to ${currentRole.toUpperCase()}`, "info");
});

// Admin Sub Tabs Switch
document.querySelectorAll(".admin-tab-btn").forEach(btn => {
  btn.addEventListener("click", (e) => {
    document.querySelectorAll(".admin-tab-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".admin-tab-content").forEach(c => c.classList.remove("active"));
    
    e.target.classList.add("active");
    activeAdminView = e.target.getAttribute("data-admin-view");
    document.getElementById(activeAdminView).classList.add("active");
  });
});

// KB Sidebar Categories links
document.querySelectorAll(".kb-cat-link").forEach(link => {
  link.addEventListener("click", (e) => {
    e.preventDefault();
    document.querySelectorAll(".kb-cat-link").forEach(l => l.classList.remove("active"));
    e.target.classList.add("active");
    
    const cat = e.target.getAttribute("data-cat");
    const search = document.getElementById("kb-search-input").value;
    renderKBGrid(cat, search);
  });
});

document.getElementById("kb-search-input").addEventListener("input", (e) => {
  const cat = document.querySelector(".kb-cat-link.active").getAttribute("data-cat");
  renderKBGrid(cat, e.target.value);
});

// Global Header Search
document.getElementById("global-search-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const q = e.target.value.toLowerCase().trim();
    if (!q) return;
    
    if (currentRole === "customer") {
      switchView("customer-tickets");
      document.getElementById("cust-tickets-search").value = q;
      renderCustomerTicketsTable();
    } else if (currentRole === "agent") {
      switchView("agent-dashboard");
      document.getElementById("agent-search-queue").value = q;
      renderAgentQueue();
    }
  }
});

document.getElementById("cust-filter-status").addEventListener("change", renderCustomerTicketsTable);
document.getElementById("cust-filter-priority").addEventListener("change", renderCustomerTicketsTable);
document.getElementById("cust-tickets-search").addEventListener("input", renderCustomerTicketsTable);

// Multilingual change
document.getElementById("lang-select").addEventListener("change", (e) => {
  applyLanguage(e.target.value);
});

// Theme Toggle click
const themeToggle = document.getElementById("theme-toggle");
themeToggle.addEventListener("click", () => {
  document.body.classList.toggle("light-theme");
  const isLight = document.body.classList.contains("light-theme");
  addAuditLog(currentRole === "admin" ? "Super Admin" : "System", "STATUS_CHANGE", `Toggled theme styling: set to ${isLight ? 'light' : 'dark'}`);
});

// Live notifications trigger
const notifTrigger = document.getElementById("notif-trigger");
notifTrigger.addEventListener("click", (e) => {
  e.stopPropagation();
  notifTrigger.classList.toggle("active");
});
document.addEventListener("click", () => {
  notifTrigger.classList.remove("active");
});
document.getElementById("clear-notifs-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  notifications = [];
  saveAllState();
  renderNotifications();
  showToast("Notifications Cleared", "Cleared all alerts in the notifications feed.", "info");
});

// Integration logs drawer toggling
const drawer = document.getElementById("integration-drawer");
const drawerToggle = document.getElementById("drawer-toggle-btn");
drawerToggle.addEventListener("click", () => {
  drawer.classList.toggle("active");
});
document.getElementById("integration-drawer").querySelector(".drawer-header").addEventListener("click", (e) => {
  if (e.target !== drawerToggle && !drawerToggle.contains(e.target)) {
    drawer.classList.toggle("active");
  }
});

// Agent dashboard submenu queues toggling
document.getElementById("btn-queue-assigned").addEventListener("click", (e) => {
  toggleAgentQueueSubTab(e.target);
});
document.getElementById("btn-queue-unassigned").addEventListener("click", (e) => {
  toggleAgentQueueSubTab(e.target);
});
document.getElementById("btn-queue-all").addEventListener("click", (e) => {
  toggleAgentQueueSubTab(e.target);
});

function toggleAgentQueueSubTab(el) {
  document.querySelectorAll(".left-controls button").forEach(b => b.classList.remove("active", "btn-primary"));
  document.querySelectorAll(".left-controls button").forEach(b => b.classList.add("btn-secondary"));
  
  el.classList.remove("btn-secondary");
  el.classList.add("active", "btn-primary");
  renderAgentQueue();
}

// Agent priority / category dropdown filters
document.getElementById("agent-filter-priority").addEventListener("change", renderAgentQueue);
document.getElementById("agent-filter-category").addEventListener("change", renderAgentQueue);
document.getElementById("agent-search-queue").addEventListener("input", renderAgentQueue);

// --- INITIAL APP BOOTSTRAPPING ---
window.addEventListener("DOMContentLoaded", async () => {
  await ensureUserHashes(users);
  await startLoginFlow();

  // Pre-load layout
  renderNotifications();
  renderCustomerDashboard();
  
  // Seed initial notification
  showToast("Connection Alert", "TheBridge Things IoT Pvt Ltd live event integration logs drawer active.", "success");
  
  // Set default settings checkbox statuses
  const botToggle = document.getElementById("chatbot-toggle");
  if (botToggle) {
    botToggle.style.display = settings.aiBot ? "flex" : "none";
  }

  const resumed = await resumeSession();
  const initialRoute = getViewFromHash(window.location.hash);

  if (!resumed) {
    if (initialRoute === "register") {
      switchView("register");
    } else {
      showLoginView();
    }
  } else {
    if (initialRoute && initialRoute !== "login" && initialRoute !== "register") {
      switchView(initialRoute);
    } else if (currentRole === "agent") {
      switchView("agent-dashboard");
    } else if (currentRole === "admin") {
      switchView("admin-panel");
    } else {
      switchView("customer-dashboard");
    }
  }

  window.addEventListener("hashchange", () => {
    const route = getViewFromHash(window.location.hash);
    if (!route) return;

    if (!currentUser) {
      if (route === "register") {
        switchView("register");
      } else {
        showLoginView();
      }
      return;
    }

    if (route === "login" || route === "register") {
      if (currentRole === "agent") {
        switchView("agent-dashboard");
      } else if (currentRole === "admin") {
        switchView("admin-panel");
      } else {
        switchView("customer-dashboard");
      }
    } else {
      switchView(route);
    }
  });

  setInterval(checkSessionTimeout, 10000);
});
