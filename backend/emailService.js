import { ImapFlow } from 'imapflow';
import { createSupplierRequest, listActiveSupplierEmails, listSupplierRequests, logSystemEvent, updateSupplierRequestStatus, deleteSupplierRequest } from './supplierService.js';

const RESTOCK_APPROVAL_SUBJECT = 'restock approval';

const getImapConfig = () => {
  const host = process.env.IMAP_HOST || 'imap.gmail.com';
  const port = Number(process.env.IMAP_PORT || 993);
  const user = process.env.IMAP_USER;
  const pass = process.env.IMAP_PASS;

  if (!user || !pass) {
    throw new Error('Missing IMAP_USER or IMAP_PASS');
  }

  return {
    host,
    port,
    secure: String(process.env.IMAP_SECURE || 'true') === 'true',
    auth: { user, pass },
  };
};

const getEnvFallbackSupplierEmails = () => String(process.env.SUPPLIER_EMAILS || process.env.SUPPLIER_EMAIL || '')
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

const normalizeText = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

const decodeHtmlEntities = (value) => String(value || '')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;/gi, "'");

const stripHtml = (value) => decodeHtmlEntities(String(value || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<br\s*\/?\s*>/gi, '\n')
  .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
  .replace(/<[^>]+>/g, ' '));

const normalizeUnit = (value) => {
  const unit = String(value || '').trim().toLowerCase();
  if (unit === 'l') return 'L';
  if (['g', 'kg', 'ml', 'pcs', 'units', 'bottles'].includes(unit)) return unit;
  return null;
};

// Enhanced email validation function
const validateSupplierEmail = (sender, supplierEmails) => {
  const validations = [];
  const sender_lower = String(sender || '').trim().toLowerCase();
  const isAllowedSender = Boolean(sender_lower && supplierEmails.includes(sender_lower));

  if (!sender) {
    validations.push({ valid: false, reason: 'No sender email found' });
  } else if (!isAllowedSender) {
    validations.push({ valid: false, reason: `Sender ${sender_lower} not in active supplier registry` });
  } else {
    validations.push({ valid: true, reason: 'Email format valid' });
  }

  return validations;
};

// Enhanced parsing with validation logging
const parseAndValidateRequest = (body) => {
  const rawBody = String(body || '');
  const plainBody = stripHtml(rawBody);
  const bodyCandidates = [rawBody, plainBody].filter((candidate) => String(candidate || '').trim().length > 0);

  const findMatch = (patterns) => {
    for (const candidate of bodyCandidates) {
      for (const pattern of patterns) {
        const match = candidate.match(pattern);
        if (match) return match;
      }
    }
    return null;
  };

  // Check for minimum body length
  if (plainBody.length < 3 && rawBody.length < 3) {
    return { valid: false, errors: ['Email body is too short'], parsed: null };
  }

  const labeledItemMatch = findMatch([
    /^\s*item\s*[:=-]\s*(.+)$/im,
    /\bitem\b\s*[:=-]\s*([^\r\n<]+)/i,
    /\bitem\s+name\b\s*[:=-]\s*([^\r\n<]+)/i,
  ]);
  const labeledItemIdMatch = findMatch([
    /^\s*(?:inventory[_\s-]*id|item[_\s-]*id|id)\s*[:=-]\s*([a-zA-Z0-9._-]+)\s*$/im,
    /\b(?:inventory[_\s-]*id|item[_\s-]*id|id)\b\s*[:=-]\s*([a-zA-Z0-9._-]+)/i,
  ]);
  // More flexible quantity parsing - catch quantity in multiple formats
  const labeledQuantityMatch = findMatch([
    /^\s*quantity\s*[:=-]\s*(\d+(?:\.\d+)?)\b/im,
    /\b(?:quantity|qty|amount)\b\s*[:=-]\s*(\d+(?:\.\d+)?)/i,
    /^\s*(\d+(?:\.\d+)?)\s*$/im,  // Just a number on its own line
    /(?:need|send|ship|provide|stock|restock|request|order|add)\s+(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s+(?:of|for|unit|units|piece|pieces|kg|g|liter|liters|L|ml)/i,
  ]);
  const labeledUnitMatch = findMatch([
    /^\s*unit\s*[:=-]\s*([a-zA-Z]+)\b/im,
    /\bunit\b\s*[:=-]\s*([a-zA-Z]+)\b/i,
  ]);

  const errors = [];

  if (!labeledItemMatch && !labeledItemIdMatch) {
    errors.push('Missing item name or inventory ID in email body');
  }

  if (!labeledQuantityMatch) {
    errors.push('Missing or invalid quantity in email body');
  } else {
    const qty = Number(labeledQuantityMatch[1]);
    if (qty <= 0) {
      errors.push(`Invalid quantity: ${qty} (must be > 0)`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, parsed: null };
  }

  // All required fields present, construct parsed object
  const requestedItem = labeledItemMatch?.[1]?.trim() || labeledItemIdMatch?.[1]?.trim() || '';
  const parsed = {
    itemName: requestedItem,
    quantity: Number(labeledQuantityMatch[1]),
    unit: normalizeUnit(labeledUnitMatch?.[1]),
  };

  return { valid: true, errors: [], parsed };
};

const loadAllowedSupplierEmails = async () => {
  const fallback = getEnvFallbackSupplierEmails();

  try {
    const databaseEmails = await listActiveSupplierEmails();
    if (databaseEmails.length > 0) {
      return databaseEmails;
    }
  } catch (error) {
    console.warn('Supplier contacts lookup failed, using env fallback:', error);
  }

  return fallback;
};

const extractPlainText = (source) => {
  if (!source) {
    return '';
  }

  if (typeof source === 'string') {
    return source;
  }

  return Buffer.from(source).toString('utf8');
};

const parseRequestFromBody = (body) => {
  const rawBody = String(body || '');
  const plainBody = stripHtml(rawBody);
  const bodyCandidates = [rawBody, plainBody].filter((candidate) => String(candidate || '').trim().length > 0);

  const findMatch = (patterns) => {
    for (const candidate of bodyCandidates) {
      for (const pattern of patterns) {
        const match = candidate.match(pattern);
        if (match) return match;
      }
    }
    return null;
  };

  const labeledItemMatch = findMatch([
    /^\s*item\s*[:=-]\s*(.+)$/im,
    /\bitem\b\s*[:=-]\s*([^\r\n<]+)/i,
    /\bitem\s+name\b\s*[:=-]\s*([^\r\n<]+)/i,
  ]);
  const labeledItemIdMatch = findMatch([
    /^\s*(?:inventory[_\s-]*id|item[_\s-]*id|id)\s*[:=-]\s*([a-zA-Z0-9._-]+)\s*$/im,
    /\b(?:inventory[_\s-]*id|item[_\s-]*id|id)\b\s*[:=-]\s*([a-zA-Z0-9._-]+)/i,
  ]);
  const labeledQuantityMatch = findMatch([
    /^\s*quantity\s*[:=-]\s*(\d+(?:\.\d+)?)\b/im,
    /\b(?:quantity|qty|amount)\b\s*[:=-]\s*(\d+(?:\.\d+)?)/i,
  ]);
  const labeledUnitMatch = findMatch([
    /^\s*unit\s*[:=-]\s*([a-zA-Z]+)\b/im,
    /\bunit\b\s*[:=-]\s*([a-zA-Z]+)\b/i,
  ]);

  if ((labeledItemMatch || labeledItemIdMatch) && labeledQuantityMatch) {
    const requestedItem = labeledItemMatch?.[1]?.trim() || labeledItemIdMatch?.[1]?.trim() || '';
    return {
      itemName: requestedItem,
      quantity: Number(labeledQuantityMatch[1]),
      unit: normalizeUnit(labeledUnitMatch?.[1]),
    };
  }

  const compactLineMatch = findMatch([
    /^\s*(.+?)\s*[-–—,]\s*(\d+(?:\.\d+)?)(?:\s*([a-zA-Z]+))?\s*$/im,
  ]);
  if (compactLineMatch) {
    return {
      itemName: compactLineMatch[1].trim(),
      quantity: Number(compactLineMatch[2]),
      unit: normalizeUnit(compactLineMatch[3]),
    };
  }

  return null;
};

const RECOVERY_THROTTLE_MS = 1000 * 60 * 5; // 5 minutes
const recentReprocessMap = new Map();
const EMAIL_POLL_DEBUG = String(process.env.EMAIL_POLL_DEBUG || 'false') === 'true';

const pollLog = (...args) => {
  if (EMAIL_POLL_DEBUG) console.log(...args);
};

const pollWarn = (...args) => {
  if (EMAIL_POLL_DEBUG) console.warn(...args);
};

const processMessage = async (client, message, supplierEmails) => {
  const sourceUid = Number(message.uid);
  const sender = message.envelope?.from?.[0]?.address?.toLowerCase();
  const subject = normalizeText(message.envelope?.subject);
  const body = extractPlainText(message.source);
  const isRestockApprovalSubject = subject.includes(RESTOCK_APPROVAL_SUBJECT);
  const requestedAt = message.envelope?.date ? new Date(message.envelope.date).toISOString() : undefined;

  // Validate email sender
  const senderValidation = validateSupplierEmail(sender, supplierEmails);
  const isAllowedSender = senderValidation[0]?.valid ?? false;

  // Parse and validate request body
  const { valid: isValidRequest, errors: parseErrors, parsed } = parseAndValidateRequest(body);

  console.log(
    `[INGEST] UID ${sourceUid} sender=${sender ?? 'unknown'} subject="${subject}" allowed=${isAllowedSender} restock=${isRestockApprovalSubject} parsed=${isValidRequest} quantity=${parsed?.quantity ?? 'n/a'}`
  );

  // Only mark as seen if sender or subject is invalid (they won't fix on retry)
  // Keep parsing failures unseen so they retry on next poll when parsing improves
  if (!isAllowedSender || !isRestockApprovalSubject) {
    await client.messageFlagsAdd(sourceUid, ['\\Seen'], { uid: true });
    
    if (!isRestockApprovalSubject) {
      console.log(`[INGEST] UID ${sourceUid} skipped: subject did not match "${RESTOCK_APPROVAL_SUBJECT}".`);
    } else if (!isAllowedSender) {
      console.log(`[INGEST] UID ${sourceUid} skipped: ${senderValidation[0]?.reason || 'sender validation failed'}`);
    }
    return;
  }

  if (!isValidRequest) {
    // Don't mark as seen - allow retry on next poll
    console.log(`[INGEST] UID ${sourceUid} skipped (will retry): validation failed - ${parseErrors.join('; ')}`);
    
    // Log validation failure to system events for audit trail
    await logSystemEvent({
      domain: 'supplier_requests',
      kind: 'email_validation_failed',
      title: 'Email Validation Failed',
      detail: `Email from ${sender} failed validation: ${parseErrors.join('; ')}`,
      entityId: null,
      metadata: {
        supplier: sender,
        sourceUid: String(sourceUid),
        errors: parseErrors,
      },
    });
    return;
  }

  // Do not permanently blacklist by UID; rely on `source_uid` upsert to avoid duplicates.
  // This ensures that recreated or re-indexed messages with different UIDs are processed.

  const createdResult = await createSupplierRequest({
    itemName: parsed.itemName,
    quantity: parsed.quantity,
    unit: parsed.unit,
    supplierEmail: sender,
    sourceUid: String(sourceUid),
    requestedAt,
  });
  const created = createdResult.request;

  console.log(
    `[INGEST] UID ${sourceUid} stored request -> item=${created.itemName} inventory=${created.inventoryItemId ?? 'none'} qty=${created.quantity} ${created.unit ?? ''}`.trim()
  );

  if (createdResult.created) {
    // Log the event only for newly created rows so retries do not duplicate history.
    await logSystemEvent({
      domain: 'supplier_requests',
      kind: 'request_created_via_email',
      title: 'Supplier Request Created',
      detail: `Email received from ${sender} requesting ${created.quantity} ${created.unit || 'units'} of ${created.itemName}`,
      entityId: created.id,
      metadata: {
        supplier: sender,
        sourceUid: String(sourceUid),
        item: created.itemName,
        quantity: created.quantity,
        unit: created.unit,
      },
    });
  }

  // Only mark as seen after successful processing
  await client.messageFlagsAdd(sourceUid, ['\\Seen'], { uid: true });
};

const fetchSingleMessage = async (client, uid, options) => {
  // Fetch by UID so we always read the intended message even when sequence numbers shift.
  try {
    return await client.fetchOne(uid, options, { uid: true });
  } catch {
    for await (const message of client.fetch(uid, options, { uid: true })) {
      return message;
    }
    return null;
  }
};

const clearExistingInboxBacklog = async (client) => {
  const processExisting = String(process.env.IMAP_PROCESS_EXISTING || 'false') === 'true';

  if (processExisting) {
    return;
  }

  const unseenUids = await client.search({ seen: false }, { uid: true });
  if (unseenUids.length === 0) {
    return;
  }

  pollLog(`Startup found ${unseenUids.length} unread message(s); leaving them unread so the poller can process valid supplier mail.`);
};

const pollInbox = async (client) => {
  const supplierEmails = await loadAllowedSupplierEmails();
  const lock = await client.getMailboxLock('INBOX');

  try {
    // Search for current inbox mail only. Deleted mail is ignored so old Gmail
    // cleanup does not keep resurrecting stale supplier requests.
    pollLog('[POLL] Starting inbox check...');
      const restockUids = await client.search(
        { all: true, subject: RESTOCK_APPROVAL_SUBJECT, not: { deleted: true } },
        { uid: true }
      );
    const newestFirstUids = [...restockUids].reverse();
    pollLog(`[POLL] Checked inbox. Found ${restockUids.length} restock approval email(s). Active suppliers: ${supplierEmails.join(', ')}`);

    if (restockUids.length > 0) {
      pollLog(`[DEBUG] Fetching last 5 for inspection...`);
      const lastFive = newestFirstUids.slice(0, 5);
      for (const uid of lastFive) {
        const msg = await fetchSingleMessage(client, uid, { envelope: true, uid: true });
        const from = msg?.envelope?.from?.[0]?.address || 'unknown';
        const subj = normalizeText(msg?.envelope?.subject || 'no subject');
        pollLog(`  [DEBUG] UID ${uid}: From=${from}, Subject=${subj}`);
      }
    }

    // Process only restock emails; source_uid prevents duplicate supplier requests.
    for (const uid of newestFirstUids) {
      const envelopeMessage = await fetchSingleMessage(client, uid, {
        envelope: true,
        flags: true,
        uid: true,
      });

      if (!envelopeMessage) {
        continue;
      }

      const messageUid = Number(envelopeMessage.uid ?? uid);

      const sender = envelopeMessage?.envelope?.from?.[0]?.address?.toLowerCase();
      const subject = normalizeText(envelopeMessage?.envelope?.subject);
      const flags = new Set(Array.from(envelopeMessage?.flags ?? []));
      const isSeen = flags.has('\\Seen');
      const isAllowedSender = Boolean(sender && supplierEmails.includes(sender));
      const isRestockApprovalSubject = subject.includes(RESTOCK_APPROVAL_SUBJECT);

      pollLog(`[POLL] UID ${messageUid} sender=${sender ?? 'unknown'} subject="${subject}" allowed=${isAllowedSender} restock=${isRestockApprovalSubject} seen=${isSeen}`);

      if (!isAllowedSender || !isRestockApprovalSubject) {
        await client.messageFlagsAdd(messageUid, ['\\Seen'], { uid: true });
        continue;
      }

      if (isSeen) {
        // Throttle recovery attempts for the same UID to avoid noisy repeated logs.
        const lastAttempt = recentReprocessMap.get(String(messageUid)) || 0;
        if (Date.now() - lastAttempt < RECOVERY_THROTTLE_MS) {
          pollLog(`[POLL] Skipping seen-message recovery for UID ${messageUid}: recently attempted.`);
          continue;
        }

        // If the message is already \Seen we normally skip it. However,
        // in past runs some messages were marked Seen (by the client or a
        // previous run) but the corresponding supplier_requests row was
        // never created (race or earlier deletion). To recover, check if
        // a supplier request exists for this UID and attempt to reprocess
        // the message if it doesn't exist yet. This is idempotent because
        // createSupplierRequest upserts on source_uid.
        try {
          const allRequests = await listSupplierRequests();
          const exists = allRequests.some((r) => String(r.sourceUid) === String(messageUid));
          if (!exists) {
            pollLog(`[POLL] Message UID ${messageUid} is Seen but no DB row found — attempting reprocessing.`);
            // record attempt timestamp to throttle future retries
            recentReprocessMap.set(String(messageUid), Date.now());
            const fullMessage = await fetchSingleMessage(client, messageUid, {
              envelope: true,
              source: true,
              uid: true,
            });

            if (fullMessage) {
              await processMessage(client, fullMessage, supplierEmails);
            }
          } else {
            // existing DB row present — nothing to do
          }
        } catch (err) {
          pollWarn('[POLL] Error during seen-message recovery check:', err?.message ?? err);
        }

        continue;
      }

      const fullMessage = await fetchSingleMessage(client, messageUid, {
        envelope: true,
        source: true,
        uid: true,
      });

      if (fullMessage) {
        await processMessage(client, fullMessage, supplierEmails);
      }
    }

    const currentUidSet = new Set(newestFirstUids.map((uid) => String(uid)));
    const requests = await listSupplierRequests().catch((error) => {
      console.warn('Failed to fetch supplier requests for stale cleanup:', error?.message ?? error);
      return [];
    });
    // Default grace period before treating a missing email as stale: 24 hours.
    // Previously this was 60s which could race with ingestion and mailbox state
    // (messages moved/archived). Make deletions conservative by default.
    const GRACE_MS = Number(process.env.IMAP_STALE_GRACE_MS || 24 * 60 * 60 * 1000); // default 24h

    const stalePendingRequests = requests.filter((request) => {
      try {
        if (request.status !== 'pending') return false;
        if (!request.sourceUid) return false;
        // If request is still present in mailbox INBOX scan, keep it.
        // Note: Gmail may move/label messages so absence from INBOX does not
        // necessarily mean the message was deleted. We therefore only treat
        // a missing message as stale after a conservative grace period.
        if (currentUidSet.has(String(request.sourceUid))) return false;

        // Only consider it stale if it was created more than GRACE_MS ago to avoid race conditions
        const createdAt = request.createdAt ? new Date(request.createdAt).getTime() : null;
        if (!createdAt) return false;
        if (Date.now() - createdAt < GRACE_MS) {
          pollLog(`[POLL] Skipping deletion for request ${request.id}: source UID ${request.sourceUid} missing from INBOX but within grace window.`);
          return false;
        }

        // At this point the message has been missing from INBOX longer than GRACE_MS.
        // We will treat it as stale and allow deletion. This avoids accidental
        // removal of pending requests when messages are merely moved/archived.
        return true;
      } catch (err) {
        return false;
      }
    });

    if (stalePendingRequests.length > 0) {
      const enableAutoDelete = String(process.env.IMAP_ENABLE_AUTO_DELETE || 'false') === 'true';
      if (enableAutoDelete) {
        pollLog(`[POLL] Deleting ${stalePendingRequests.length} stale pending supplier request(s) removed from Gmail.`);
      } else {
        pollLog(`[POLL] Detected ${stalePendingRequests.length} stale pending supplier request(s) removed from INBOX (auto-delete disabled). Logging events only.`);
      }

      for (const request of stalePendingRequests) {
        try {
          // If auto-delete is enabled, remove the pending request; otherwise
          // only record an audit event marking it as stale so it does not
          // vanish mysteriously during debugging.
          let deleted = null;
          if (enableAutoDelete) {
            deleted = await deleteSupplierRequest(request.id).catch((err) => {
              console.warn(`Failed to delete stale supplier request ${request.id}:`, err?.message ?? err);
              return null;
            });
          }

          await logSystemEvent({
            domain: 'supplier_requests',
            kind: enableAutoDelete ? 'request_deleted_stale_email' : 'request_marked_stale_email',
            title: enableAutoDelete ? 'Supplier Request Deleted (Email Removed)' : 'Supplier Request Marked Stale (Email Removed)',
            detail: enableAutoDelete
              ? `Deleted pending request for ${request.itemName} because its source email is no longer in Gmail.`
              : `Marked pending request for ${request.itemName} as stale because its source email is not in INBOX. Auto-delete is disabled.`,
            entityId: request.id,
            metadata: {
              sourceUid: String(request.sourceUid),
              itemName: request.itemName,
              supplierEmail: request.supplierEmail,
              autoDelete: enableAutoDelete,
            },
          });
        } catch (error) {
          console.warn(`Failed to delete/log stale supplier request ${request.id}:`, error?.message ?? error);
        }
      }
    }
  } finally {
    lock.release();
  }
};

export const startEmailListener = async () => {
  const config = getImapConfig();
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
    socketTimeout: Number(process.env.IMAP_SOCKET_TIMEOUT || 120000),
    logger: false,
  });

  let stopped = false;
  let reconnecting = false;
  let pollTimer = null;
  let pollInFlight = false;
  let rerunRequested = false;

  const clearPollTimer = () => {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  };

  const ensureMailboxReady = async () => {
    if (client.usable) return;
    if (reconnecting) return;

    reconnecting = true;
    try {
      console.warn('[IMAP] Connection became unusable, reconnecting...');
      try {
        client.close();
      } catch {
        // ignore close errors while reconnecting
      }

      await client.connect();
      await client.mailboxOpen('INBOX');
      console.log('[IMAP] Reconnected and mailbox reopened.');
    } finally {
      reconnecting = false;
    }
  };

  const scheduleNextPoll = (delayMs = 10000) => {
    if (stopped) return;
    clearPollTimer();
    pollTimer = setTimeout(() => {
      void runPollCycle();
    }, delayMs);
  };

  const runPollCycle = async () => {
    if (stopped) return;

    if (pollInFlight) {
      rerunRequested = true;
      return;
    }

    pollInFlight = true;

    try {
      pollLog('[EMAIL] poll cycle');
      await ensureMailboxReady();
      await pollInbox(client);
      scheduleNextPoll(10000);
    } catch (error) {
      console.error('Supplier mailbox poll failed:', error);
      scheduleNextPoll(5000);
    } finally {
      pollInFlight = false;
      if (rerunRequested && !stopped) {
        rerunRequested = false;
        clearPollTimer();
        pollTimer = setTimeout(() => {
          void runPollCycle();
        }, 0);
      }
    }
  };

  client.on('error', (error) => {
    console.error('IMAP client error:', error);
  });

  client.on('close', () => {
    console.warn('[IMAP] Connection closed; poll loop will reconnect automatically.');
  });

  client.on('exists', () => {
    // New mail should be read immediately instead of waiting for the next interval.
    void runPollCycle();
  });

  await client.connect();
  await client.mailboxOpen('INBOX');

  await clearExistingInboxBacklog(client).catch((error) => {
    console.error('Failed to clear existing inbox backlog:', error);
  });

  await runPollCycle();

  const stop = async () => {
    stopped = true;
    clearPollTimer();
    try {
      await client.logout();
    } catch {
      try {
        client.close();
      } catch {
        // ignore shutdown errors
      }
    }
  };

  return { client, stop };
};
