import dotenv from 'dotenv';
import { appendFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import express from 'express';
import cors from 'cors';
import { format } from 'util';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '.env') });

const BACKEND_LOG_PATH = join(__dirname, 'backend.log');
const originalConsoleLog = console.log.bind(console);
const originalConsoleWarn = console.warn.bind(console);
const originalConsoleError = console.error.bind(console);

const appendBackendLog = (level, text) => {
  try {
    appendFileSync(BACKEND_LOG_PATH, `[${new Date().toISOString()}] ${level.toUpperCase()} ${text}\n`, 'utf8');
  } catch {
    // Never let logging failures break the server.
  }
};

const writeToConsole = (level, args) => {
  try {
    const text = format(...args);

    // write to file
    appendBackendLog(level, text);

    // 🔥 use ORIGINAL console methods (THIS FIXES YOUR ISSUE)
    if (level === 'error') {
      originalConsoleError(...args);
    } else if (level === 'warn') {
      originalConsoleWarn(...args);
    } else {
      originalConsoleLog(...args);
    }

  } catch (e) {
    originalConsoleError('Logging failed:', e);
  }
};

console.log = (...args) => writeToConsole('log', args);
console.warn = (...args) => writeToConsole('warn', args);
console.error = (...args) => writeToConsole('error', args);

import { startEmailListener } from './emailService.js';
import { 
  listSupplierContacts, 
  listSupplierRequests,
  upsertSupplierContact, 
  updateSupplierRequestStatusWithNotification,
  approveSupplierRequestWithAutomation,
  voidSupplierRequestWithReason,
} from './supplierService.js';
import { logSystemEvent } from './supplierService.js';
import {
  closeShiftSession,
  listPaymentReconciliationReports,
  listRefundAuditLogs,
  listShiftSessions,
  logPaymentReconciliation,
  logRefundAudit,
  openShiftSession,
} from './operationsService.js';

const shutdownHandlers = new Set();

const registerShutdown = (stop) => {
  shutdownHandlers.add(stop);

  const shutdown = async () => {
    for (const handler of shutdownHandlers) {
      try {
        await handler();
      } catch (error) {
        console.error('Shutdown handler failed:', error);
      }
    }
    process.exit(0);
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
};

const ADMIN_PORT = Number(process.env.ADMIN_PORT || 8787);
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
// ADMIN_KEY: set this to a random secret in production. If unset, and ADMIN_MODE !== 'dev', requests are rejected.
const ADMIN_KEY = process.env.ADMIN_KEY ?? '';
// ADMIN_MODE: 'prod' (default) enforces admin key; 'dev' disables auth for quick local testing.
const ADMIN_MODE = process.env.ADMIN_MODE === 'dev' ? 'dev' : 'prod';

const createAdminServer = () => {
  const app = express();
  app.use(cors());
  // Increase JSON body limit significantly to handle large sync payloads and history events.
  app.use(express.json({ limit: '50mb' }));

  // Lightweight request logger to trace incoming admin requests and debug routing.
  // Log only write requests by default so the terminal stays readable.
  // Enable ADMIN_PROXY_DEBUG=true to include proxy/read diagnostics.
  app.use((req, res, next) => {
    try {
      const isWriteRequest = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      const isRelevantRoute = /^(\/api\/|\/operations\/|\/refunds$|\/supplier_requests\/|\/supplier_contacts$)/.test(req.originalUrl);
      if (process.env.ADMIN_PROXY_DEBUG === 'true' || (isWriteRequest && isRelevantRoute)) {
        console.log('[REQ]', req.method, req.originalUrl);
      }
      if (isWriteRequest && isRelevantRoute) {
        res.on('finish', () => {
          try {
            console.log('[RES]', req.method, req.originalUrl, res.statusCode);
          } catch {
            // ignore logging errors
          }
        });
      }
    } catch (e) {
      // ignore logging errors
    }
    return next();
  });

  const logWriteRequest = (req) => {
    console.log('[REQ]', req.method, req.originalUrl);
  };

  const proxySupabaseRequest = async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase proxy not configured' });
    }

    const targetPath = String(req.originalUrl.replace(/^\/supabase\/?/, '').split('?')[0] ?? '');
    const queryString = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    const upstreamUrl = `${SUPABASE_URL}/${targetPath}${queryString}`;
    const PROXY_DEBUG = process.env.ADMIN_PROXY_DEBUG === 'true';

    // Minimal logging by default to avoid spamming logs. Enable full proxy debug with ADMIN_PROXY_DEBUG=true.
    if (PROXY_DEBUG) {
      console.log('[PROXY] forwarding to upstream:', upstreamUrl);
      console.log('[PROXY] method:', req.method);
      console.log('[PROXY] incoming headers (selected):', {
        prefer: req.header('prefer'),
        range: req.header('range'),
        'content-type': req.header('content-type'),
      });
      if (!['GET', 'HEAD'].includes(req.method)) {
        try {
          console.log('[PROXY] request body:', JSON.stringify(req.body ?? {}));
        } catch (e) {
          console.log('[PROXY] request body: <unserializable>');
        }
      }
    }

    try {
      const upstreamResponse = await fetch(upstreamUrl, {
        method: req.method,
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': req.header('content-type') || 'application/json',
          Prefer: req.header('prefer') || '',
          Range: req.header('range') || '',
        },
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : JSON.stringify(req.body ?? {}),
      });

      const text = await upstreamResponse.text();
      // Only log upstream response details when debugging or when upstream returned an error status.
      if (PROXY_DEBUG || !upstreamResponse.ok) {
        console.log('[PROXY] upstream response status:', upstreamResponse.status);
        if (text) console.log('[PROXY] upstream response body (truncated 200 chars):', text.slice(0, 200));
      }

      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range', 'content-location', 'location'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (error) {
      console.error('Supabase proxy failed:', error?.message ?? error);
      res.status(500).json({ error: 'supabase proxy failed' });
    }
  };

  // Simple header auth to protect service-role endpoints.
  // If ADMIN_MODE='dev', auth is skipped so you can easily test locally.
  const requireAdmin = (req, res, next) => {
    if (ADMIN_MODE === 'dev') return next();
    const key = req.header('x-admin-key') || req.query.admin_key || (req.body && req.body.admin_key);
    if (!ADMIN_KEY) {
      console.warn('Admin key is not configured; rejecting admin requests. Set ADMIN_KEY or ADMIN_MODE=dev to override.');
      return res.status(401).json({ error: 'unauthorized' });
    }
    if (!key || key !== ADMIN_KEY) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    return next();
  };

  app.get('/supplier_contacts', requireAdmin, async (req, res) => {
    try {
      const rows = await listSupplierContacts();
      res.json(rows);
    } catch (err) {
      console.error('listSupplierContacts failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.post('/supplier_contacts', requireAdmin, async (req, res) => {
    try {
      const { email, displayName, notes, active } = req.body || {};
      if (!email) return res.status(400).json({ error: 'missing email' });
      const created = await upsertSupplierContact({ email, displayName, notes, active });
      res.status(201).json(created);
    } catch (err) {
      console.error('upsertSupplierContact failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/supplier_requests', requireAdmin, async (req, res) => {
    try {
      const rows = await listSupplierRequests();
      res.json(rows);
    } catch (err) {
      console.error('listSupplierRequests failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  // Admin read endpoints for common tables — used by frontend to avoid CORS/proxy 404s.
  // These proxy read requests directly to Supabase to avoid complexity with the generic proxy.
  console.log('[INIT] Registering admin read endpoints for products, orders, inventory, etc.');

  app.get('/products', requireAdmin, async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase not configured' });
    }
    try {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/products${query}`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('admin /products failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/orders', requireAdmin, async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase not configured' });
    }
    try {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/orders${query}`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('admin /orders failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/inventory_items', requireAdmin, async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase not configured' });
    }
    try {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/inventory_items${query}`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('admin /inventory_items failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/product_recipes', requireAdmin, async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase not configured' });
    }
    try {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/product_recipes${query}`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('admin /product_recipes failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/order_items', requireAdmin, async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase not configured' });
    }
    try {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/order_items${query}`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('admin /order_items failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/system_history_events', requireAdmin, async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase not configured' });
    }
    try {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/system_history_events${query}`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('admin /system_history_events failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/waste_logs', requireAdmin, async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase not configured' });
    }
    try {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/waste_logs${query}`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('admin /waste_logs failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/inventory_adjustments', requireAdmin, async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase not configured' });
    }
    try {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/inventory_adjustments${query}`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('admin /inventory_adjustments failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  // Dedicated proxy endpoint for supplier_requests to avoid CORS from the frontend.
  app.get('/proxy/supplier_requests', requireAdmin, async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase proxy not configured' });
    }
    try {
      const queryString = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/supplier_requests${queryString}`;
      console.log('[PROXY-SR] fetching upstream:', upstreamUrl);
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range', 'content-location', 'location'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('proxy supplier_requests failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  // Unprotected test proxy to quickly verify routing during local dev.
  app.get('/proxy_noauth/supplier_requests', async (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'supabase proxy not configured' });
    }
    try {
      const queryString = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/supplier_requests${queryString}`;
      console.log('[PROXY-TEST] fetching upstream:', upstreamUrl);
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
      });
      const text = await upstreamResponse.text();
      res.status(upstreamResponse.status);
      upstreamResponse.headers.forEach((value, key) => {
        if (['content-type', 'content-range', 'content-location', 'location'].includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.send(text);
    } catch (err) {
      console.error('proxy_noauth supplier_requests failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.post('/supplier_requests/:id/status', requireAdmin, async (req, res) => {
    try {
      const requestId = String(req.params.id ?? '').trim();
      const status = String(req.body?.status ?? '').trim().toLowerCase();
      const reason = String(req.body?.reason ?? '').trim();

      if (!requestId) return res.status(400).json({ error: 'missing request id' });
      if (!['pending', 'approved', 'void'].includes(status)) return res.status(400).json({ error: 'invalid status' });

      // Hard guard: only pending requests can transition to approved/void.
      if (status === 'approved' || status === 'void') {
        const rows = await listSupplierRequests();
        const target = rows.find((row) => row.id === requestId);
        if (!target) {
          return res.status(400).json({ error: 'Supplier request not found' });
        }
        if (target.status !== 'pending') {
          return res.status(400).json({ error: 'Only pending supplier requests can be approved or voided' });
        }
      }

      let updated;
      if (status === 'approved') {
        // Use automation function for approval (includes inventory increase + event logging)
        updated = await approveSupplierRequestWithAutomation(requestId);
      } else if (status === 'void') {
        // Use automation function for void (includes event logging with reason)
        updated = await voidSupplierRequestWithReason(requestId, reason);
      } else {
        // For pending, just update status
        updated = await updateSupplierRequestStatusWithNotification(requestId, status);
      }

      res.json(updated);
    } catch (err) {
      const message = String(err?.message ?? err ?? 'failed');
      console.error('supplier request status update failed:', message);
      if (/only pending supplier requests can/i.test(message) || /invalid status/i.test(message) || /not found/i.test(message)) {
        res.status(400).json({ error: message });
        return;
      }
      res.status(500).json({ error: 'failed' });
    }
  });

  // Mount the generic supabase proxy at `/supabase`.
  app.use('/supabase', requireAdmin, proxySupabaseRequest);

  // Debug route: list registered routes (for local troubleshooting only)
  app.get('/_debug_routes', (req, res) => {
    try {
      const routes = [];
      (app._router && app._router.stack || []).forEach((layer) => {
        if (layer.route && layer.route.path) {
          routes.push({ path: layer.route.path, methods: Object.keys(layer.route.methods || {}) });
        } else if (layer.name === 'router' && layer.handle && layer.handle.stack) {
          layer.handle.stack.forEach((l) => {
            if (l.route && l.route.path) routes.push({ path: l.route.path, methods: Object.keys(l.route.methods || {}) });
          });
        }
      });
      res.json({ routes });
    } catch (err) {
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/operations/shifts', requireAdmin, async (req, res) => {
    try {
      const rows = await listShiftSessions();
      res.json(rows);
    } catch (err) {
      console.error('listShiftSessions failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.post('/operations/shifts/open', requireAdmin, async (req, res) => {
    try {
      const { openedBy, openedByName, openedByRole, openingCash, notes } = req.body || {};
      const created = await openShiftSession({ openedBy, openedByName, openedByRole, openingCash, notes });
      res.status(201).json(created);
    } catch (err) {
      console.error('openShiftSession failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.post('/operations/shifts/:id/close', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { expectedCash, countedCash, closedBy, closedByName, notes } = req.body || {};
      const closed = await closeShiftSession({
        sessionId: id,
        expectedCash,
        countedCash,
        closedBy,
        closedByName,
        notes,
      });
      res.json(closed);
    } catch (err) {
      console.error('closeShiftSession failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/operations/reconciliation', requireAdmin, async (req, res) => {
    try {
      const rows = await listPaymentReconciliationReports();
      res.json(rows);
    } catch (err) {
      console.error('listPaymentReconciliationReports failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.post('/operations/reconciliation', requireAdmin, async (req, res) => {
    try {
      const { reportDate, cashSales, cashReceived, cashChange, ewalletSales, note, createdBy } = req.body || {};
      const created = await logPaymentReconciliation({
        reportDate,
        cashSales,
        cashReceived,
        cashChange,
        ewalletSales,
        note,
        createdBy,
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('logPaymentReconciliation failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.get('/refunds', requireAdmin, async (req, res) => {
    try {
      const rows = await listRefundAuditLogs();
      res.json(rows);
    } catch (err) {
      console.error('listRefundAuditLogs failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  app.post('/refunds', requireAdmin, async (req, res) => {
    try {
      const { orderId, orderNumber, amount, reason, processedBy, processedByName, note } = req.body || {};
      if (!orderNumber) return res.status(400).json({ error: 'missing orderNumber' });
      const created = await logRefundAudit({
        orderId,
        orderNumber,
        amount,
        reason,
        processedBy,
        processedByName,
        note,
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('logRefundAudit failed:', err?.message ?? err);
      res.status(500).json({ error: 'failed' });
    }
  });

  // POST /api/orders
  app.post('/api/orders', requireAdmin, async (req, res) => {
    try {
      logWriteRequest(req);
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/orders`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(req.body ?? {}),
      });
      const data = await upstreamResponse.json().catch(() => null);
      res.status(upstreamResponse.status).json(data ?? { error: 'failed' });
    } catch (error) {
      console.error('POST /api/orders failed:', error?.message ?? error);
      res.status(500).json({ error: 'failed' });
    }
  });

  // POST /api/order-items
  app.post('/api/order-items', requireAdmin, async (req, res) => {
    try {
      logWriteRequest(req);
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/order_items`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(req.body ?? []),
      });
      const data = await upstreamResponse.json().catch(() => null);
      res.status(upstreamResponse.status).json(data ?? { error: 'failed' });
    } catch (error) {
      console.error('POST /api/order-items failed:', error?.message ?? error);
      res.status(500).json({ error: 'failed' });
    }
  });

  // PATCH /api/orders/:id/status
  app.patch('/api/orders/:id/status', requireAdmin, async (req, res) => {
    try {
      logWriteRequest(req);
      const { id } = req.params;
      const { status } = req.body || {};
      if (!status) return res.status(400).json({ error: 'missing status' });
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/rpc/set_order_status`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({ p_order_id: id, p_status: status }),
      });
      const data = await upstreamResponse.json().catch(() => null);
      res.status(upstreamResponse.status).json(data ?? { error: 'failed' });
    } catch (error) {
      console.error('PATCH /api/orders/:id/status failed:', error?.message ?? error);
      res.status(500).json({ error: 'failed' });
    }
  });

  // PATCH /api/inventory/:id
  app.patch('/api/inventory/:id', requireAdmin, async (req, res) => {
    try {
      logWriteRequest(req);
      const { id } = req.params;
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/inventory_items?on_conflict=id`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=representation',
        },
        body: JSON.stringify([{ id, ...req.body }]),
      });
      const data = await upstreamResponse.json().catch(() => null);
      if (!upstreamResponse.ok) {
        console.error('PATCH /api/inventory/:id upstream failed:', {
          status: upstreamResponse.status,
          statusText: upstreamResponse.statusText,
          response: data ?? null,
        });
      }
      res.status(upstreamResponse.status).json(data ?? { error: 'failed' });
    } catch (error) {
      console.error('PATCH /api/inventory/:id failed:', error?.message ?? error);
      res.status(500).json({ error: 'failed' });
    }
  });

  // DELETE /api/inventory/:id
  app.delete('/api/inventory/:id', requireAdmin, async (req, res) => {
    try {
      logWriteRequest(req);
      const { id } = req.params;
      const inventoryItemName = String(req.body?.inventoryItemName ?? req.body?.name ?? id).trim();

      const deleteRows = async (table, column, value) => {
        const upstreamUrl = `${SUPABASE_URL}/rest/v1/${table}?${column}=eq.${encodeURIComponent(value)}`;
        const upstreamResponse = await fetch(upstreamUrl, {
          method: 'DELETE',
          headers: {
            apikey: SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
        });
        if (!upstreamResponse.ok) {
          const responseText = await upstreamResponse.text().catch(() => '');
          throw new Error(`${table} delete failed: ${upstreamResponse.status} ${upstreamResponse.statusText}${responseText ? ` - ${responseText}` : ''}`);
        }
      };

      await deleteRows('product_recipes', 'inventory_item_id', id);
      await deleteRows('add_on_inventory_usage', 'inventory_item_id', id);
      await deleteRows('inventory_adjustments', 'inventory_item_id', id);
      await deleteRows('waste_logs', 'inventory_item_id', id);
      await deleteRows('inventory_items', 'id', id);

      await logSystemEvent({
        domain: 'inventory',
        kind: 'correction',
        title: `${inventoryItemName} deleted`,
        detail: 'Inventory item removed',
        entityId: id,
        metadata: { inventoryItemId: id, inventoryItemName },
      });

      console.log('[Inventory Delete]', { id, inventoryItemName });
      res.status(204).send();
    } catch (error) {
      console.error('DELETE /api/inventory/:id failed:', error?.message ?? error);
      res.status(500).json({ error: 'failed' });
    }
  });

  // JSON 404 for any unhandled admin route (avoid sending HTML pages to the client)
  app.use((req, res) => {
    try {
      console.warn('[404] Unhandled admin route:', req.method, req.originalUrl);
    } catch (e) {
      // ignore logging errors
    }
    res.status(404).json({ error: 'not_found', path: req.originalUrl });
  });

  // Generic JSON error handler for the admin API
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    try {
      console.error('Admin API error handler caught:', err && err.stack ? err.stack : err);
    } catch (e) {
      // ignore logging errors
    }
    if (res.headersSent) return next(err);
    res.status(500).json({ error: 'internal_server_error', message: String(err?.message ?? '') });
  });

  // POST /api/inventory/adjust
  app.post('/api/inventory/adjust', requireAdmin, async (req, res) => {
    try {
      logWriteRequest(req);
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/inventory_adjustments`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(req.body ?? {}),
      });
      const data = await upstreamResponse.json().catch(() => null);
      res.status(upstreamResponse.status).json(data ?? { error: 'failed' });
    } catch (error) {
      console.error('POST /api/inventory/adjust failed:', error?.message ?? error);
      res.status(500).json({ error: 'failed' });
    }
  });

  // POST /api/inventory/waste
  app.post('/api/inventory/waste', requireAdmin, async (req, res) => {
    try {
      logWriteRequest(req);
      const upstreamUrl = `${SUPABASE_URL}/rest/v1/waste_logs`;
      const upstreamResponse = await fetch(upstreamUrl, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(req.body ?? {}),
      });
      const data = await upstreamResponse.json().catch(() => null);
      res.status(upstreamResponse.status).json(data ?? { error: 'failed' });
    } catch (error) {
      console.error('POST /api/inventory/waste failed:', error?.message ?? error);
      res.status(500).json({ error: 'failed' });
    }
  });

  const server = app.listen(ADMIN_PORT, () => {
    // At startup, dump the registered route table for debugging.
    try {
      const routes = [];
      (app._router && app._router.stack || []).forEach((layer) => {
        if (layer.route && layer.route.path) {
          routes.push({ path: layer.route.path, methods: Object.keys(layer.route.methods || {}) });
        } else if (layer.name === 'router' && layer.handle && layer.handle.stack) {
          layer.handle.stack.forEach((l) => {
            if (l.route && l.route.path) routes.push({ path: l.route.path, methods: Object.keys(l.route.methods || {}) });
          });
        }
      });
      console.log('Registered admin routes:', JSON.stringify(routes, null, 2));
    } catch (e) {
      console.log('Failed to enumerate routes:', e?.message ?? e);
    }
    console.log(`Admin API listening on http://localhost:${ADMIN_PORT} (mode=${ADMIN_MODE})`);
    if (ADMIN_MODE === 'dev') console.log('Admin auth is DISABLED (ADMIN_MODE=dev).');
  });

  return async () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
};

const main = async () => {
  const stopAdmin = createAdminServer();
  registerShutdown(stopAdmin);

  try {
    const listener = await startEmailListener();
    registerShutdown(listener.stop);
    console.log('Supplier email listener started and polling every 10 seconds.');
  } catch (error) {
    console.warn('Supplier email listener failed to start; admin API will stay online:', error?.message ?? error);
  }
};

main().catch((error) => {
  console.error('Failed to start supplier email listener or admin server:', error);
  process.exit(1);
});
