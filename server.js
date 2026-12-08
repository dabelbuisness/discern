require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'db.json');

/* ============================================================
   BASE DE DONNÉES JSON SIMPLE
   ============================================================ */
function loadDB() {
  if (!fs.existsSync(DB_PATH)) {
    const initial = { orders: [], stats: { visits: 0 } };
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  try { return JSON.parse(fs.readFileSync(DB_PATH, 'utf8')); }
  catch(e) { return { orders: [], stats: { visits: 0 } }; }
}
function saveDB(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

/* ============================================================
   MIDDLEWARES
   ============================================================ */
app.use(cors({
  origin: [process.env.FRONTEND_URL || 'http://localhost:5500', 'http://localhost:3000'],
  credentials: true
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, '..', 'frontend')));

/* Rate limiting sur le login */
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Trop de tentatives. Réessayez dans 15 minutes.' }
});

/* ============================================================
   AUTHENTIFICATION ADMIN (JWT en cookie httpOnly)
   ============================================================ */
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'DiscernAdmin2026!';
const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';
const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 8 * 60 * 60 * 1000 // 8h
};

function authMiddleware(req, res, next) {
  const token = req.cookies.discern_admin;
  if (!token) return res.status(401).json({ error: 'Non authentifié' });
  try {
    req.admin = jwt.verify(token, JWT_SECRET);
    next();
  } catch(e) {
    return res.status(401).json({ error: 'Session expirée' });
  }
}

/* ============================================================
   EMAIL (optionnel)
   ============================================================ */
let transporter = null;
if (process.env.SMTP_HOST && process.env.SMTP_USER) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: false,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}

async function sendOrderEmail(order) {
  if (!transporter) return;
  const itemsHtml = order.items.map(i =>
    `<li>${i.qty}× ${i.title} — ${i.priceNum.toFixed(2)}€</li>`
  ).join('');
  const html = `
    <h2>Nouvelle commande Discern</h2>
    <p><strong>Référence :</strong> ${order.ref}</p>
    <p><strong>Date :</strong> ${new Date(order.date).toLocaleString('fr-FR')}</p>
    <p><strong>Client :</strong> ${order.customer.nom}</p>
    <p><strong>Email :</strong> ${order.customer.email}</p>
    <p><strong>Téléphone :</strong> ${order.customer.tel || '—'}</p>
    <p><strong>Détails :</strong><br>${order.customer.details}</p>
    <h3>Articles</h3>
    <ul>${itemsHtml}</ul>
    <p><strong>Total :</strong> ${order.total.toFixed(2)}€</p>
    <p><strong>Statut :</strong> ${order.status}</p>
  `;
  try {
    await transporter.sendMail({
      from: `"Discern" <${process.env.SMTP_USER}>`,
      to: process.env.MAIL_TO || process.env.SMTP_USER,
      subject: `[Discern] Commande ${order.ref} — ${order.total.toFixed(2)}€`,
      html
    });
  } catch(e) { console.error('Email error:', e.message); }
}

/* ============================================================
   ROUTES PUBLIQUES
   ============================================================ */
app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString(), version: '1.0.0' });
});

/* Création de commande */
app.post('/api/orders', async (req, res) => {
  const { customer, items } = req.body;
  if (!customer || !customer.nom || !customer.email || !customer.details) {
    return res.status(400).json({ error: 'Champs manquants (nom, email, détails requis)' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Panier vide' });
  }
  const db = loadDB();
  const total = items.reduce((s, i) => s + i.priceNum * i.qty, 0);
  const ref = 'DSC-' + Date.now().toString(36).toUpperCase() +
              '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const order = {
    ref,
    date: new Date().toISOString(),
    status: 'pending',
    customer: {
      nom: String(customer.nom).slice(0, 200),
      email: String(customer.email).slice(0, 200),
      tel: String(customer.tel || '').slice(0, 50),
      details: String(customer.details).slice(0, 2000)
    },
    items: items.map(i => ({
      id: String(i.id).slice(0, 50),
      title: String(i.title).slice(0, 200),
      priceNum: Number(i.priceNum),
      qty: Math.min(Math.max(parseInt(i.qty) || 1, 1), 99)
    })),
    total: Math.round(total * 100) / 100
  };
  db.orders.unshift(order);
  saveDB(db);
  sendOrderEmail(order);
  res.json({ success: true, ref: order.ref, total: order.total });
});

/* ============================================================
   ROUTES ADMIN
   ============================================================ */
app.post('/api/admin/login', loginLimiter, (req, res) => {
  const { password } = req.body;
  if (!password || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Mot de passe incorrect' });
  }
  const token = jwt.sign({ role: 'admin' }, JWT_SECRET, { expiresIn: '8h' });
  res.cookie('discern_admin', token, COOKIE_OPTS);
  res.json({ success: true });
});

app.post('/api/admin/logout', (req, res) => {
  res.clearCookie('discern_admin');
  res.json({ success: true });
});

app.get('/api/admin/me', authMiddleware, (req, res) => {
  res.json({ ok: true, role: 'admin' });
});

/* Liste des commandes + statistiques */
app.get('/api/admin/orders', authMiddleware, (req, res) => {
  const db = loadDB();
  const orders = db.orders || [];
  const stats = {
    total: orders.length,
    pending: orders.filter(o => o.status === 'pending').length,
    paid: orders.filter(o => o.status === 'paid').length,
    revenue: orders.filter(o => o.status === 'paid').reduce((s, o) => s + o.total, 0),
    potential: orders.reduce((s, o) => s + o.total, 0)
  };
  res.json({ orders, stats });
});

/* Mise à jour du statut */
app.patch('/api/admin/orders/:ref', authMiddleware, (req, res) => {
  const { status } = req.body;
  if (!['pending', 'paid', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: 'Statut invalide' });
  }
  const db = loadDB();
  const order = db.orders.find(o => o.ref === req.params.ref);
  if (!order) return res.status(404).json({ error: 'Commande introuvable' });
  order.status = status;
  order.updatedAt = new Date().toISOString();
  saveDB(db);
  res.json({ success: true, order });
});

/* Suppression d'une commande */
app.delete('/api/admin/orders/:ref', authMiddleware, (req, res) => {
  const db = loadDB();
  const idx = db.orders.findIndex(o => o.ref === req.params.ref);
  if (idx === -1) return res.status(404).json({ error: 'Commande introuvable' });
  db.orders.splice(idx, 1);
  saveDB(db);
  res.json({ success: true });
});

/* Export CSV */
app.get('/api/admin/export.csv', authMiddleware, (req, res) => {
  const db = loadDB();
  const rows = [
    ['Ref', 'Date', 'Statut', 'Client', 'Email', 'Téléphone', 'Articles', 'Total (€)', 'Détails'],
    ...db.orders.map(o => [
      o.ref,
      new Date(o.date).toLocaleString('fr-FR'),
      o.status,
      o.customer.nom,
      o.customer.email,
      o.customer.tel,
      o.items.map(i => `${i.qty}x ${i.title}`).join(' | '),
      o.total.toFixed(2),
      (o.customer.details || '').replace(/\n/g, ' ')
    ])
  ];
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="discern-commandes.csv"');
  res.send('\uFEFF' + csv); // BOM pour Excel
});

/* ============================================================
   WEBHOOK PAYPAL IPN (optionnel mais recommandé)
   Pour activer : dans PayPal > Paramètres > Notifications IPN,
   renseigner https://discern.app/api/paypal/ipn
   ============================================================ */
app.post('/api/paypal/ipn', express.urlencoded({ extended: false }), async (req, res) => {
  // Renvoyer la notification à PayPal pour validation
  const body = 'cmd=_notify-validate&' + new URLSearchParams(req.body).toString();
  try {
    const r = await fetch('https://ipnpb.paypal.com/cgi-bin/webscr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
    const text = await r.text();
    if (text === 'VERIFIED') {
      const invoice = req.body.invoice;
      const paymentStatus = req.body.payment_status;
      if (paymentStatus === 'Completed' && invoice) {
        const db = loadDB();
        const order = db.orders.find(o => o.ref === invoice);
        if (order) {
          order.status = 'paid';
          order.paypalTxn = req.body.txn_id;
          order.updatedAt = new Date().toISOString();
          saveDB(db);
        }
      }
    }
  } catch(e) { console.error('IPN error:', e.message); }
  res.sendStatus(200);
});

/* ============================================================
   FALLBACK → SPA / page admin
   ============================================================ */
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'admin.html'));
});

/* ============================================================
   DÉMARRAGE
   ============================================================ */
app.listen(PORT, () => {
  console.log(`\n✅ Discern backend en écoute sur http://localhost:${PORT}`);
  console.log(`   Admin : http://localhost:${PORT}/admin`);
  console.log(`   Mot de passe : ${ADMIN_PASSWORD}`);
  console.log(`   DB : ${DB_PATH}\n`);
});
