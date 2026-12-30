/**
 * ============================================================================
 * SISMA — Google Apps Script Backend API (Google Sheets Database + FCM v1)
 * ============================================================================
 * Biaya nol jangka panjang:
 *   - Frontend  : Cloudflare Workers / Pages (https://sisma.shahrur234.workers.dev)
 *   - Database  : Google Sheets (file Spreadsheet tempat skrip ini dipasang)
 *   - Push Bg   : Firebase Cloud Messaging (FCM v1 HTTP API, data-only high priority
 *                 agar channel Android `sisma_channel` & suara kustom `sisma_notif`
 *                 selalu aktif di latar belakang)
 *
 * CARA PASANG:
 *   1. Buka Google Sheets baru → Ekstensi → Apps Script.
 *   2. Salin seluruh isi file ini ke Code.gs (ganti kode bawaan) dan simpan.
 *   3. Jalankan fungsi `setupSismaSheets` sekali → izinkan akses Spreadsheet & HTTP.
 *   4. Buka Setelan Proyek → Properti Skrip (Script Properties), tambahkan:
 *        - ADMIN_EMAIL      : shahrur234@gmail.com
 *        - FCM_PROJECT_ID   : gen-lang-client-0718539324
 *        - FCM_CLIENT_EMAIL : <client_email dari JSON Service Account Firebase>
 *        - FCM_PRIVATE_KEY  : <private_key dari JSON Service Account Firebase>
 *        - SPREADSHEET_ID   : (opsional jika skrip standalone, kosongkan jika terpasang di Sheet)
 *   5. Deploy → Deployment baru → Aplikasi web (Web app):
 *        - Jalankan sebagai : Saya (Me)
 *        - Yang memiliki akses : Siapa saja (Anyone)
 *   6. Salin URL `/exec` lalu pasang sebagai environment variable `GAS_WEBAPP_URL`
 *      di Cloudflare Workers (Settings → Variables and Secrets).
 * ============================================================================
 */

const BOOTSTRAPPED_ADMIN_EMAIL_DEFAULT = 'shahrur234@gmail.com';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari
const MAX_CELL_JSON_LEN = 48000; // batas aman 50.000 karakter per sel Google Sheets

/**
 * Skema tab Google Sheets SISMA.
 * Tab `Anggota` memuat kolom `fcm_token`, `fcm_platform`, `fcm_updated_at`
 * sesuai kebutuhan pengiriman FCM per anggota.
 */
const SHEET_SCHEMAS = {
  Config: ['key', 'value', 'updatedAt', 'updatedBy'],
  ProfilMajlis: [
    'id',
    'organizationName',
    'period',
    'adminName',
    'adminRole',
    'email',
    'avatarUrl',
    'letterLogoDataUrl',
    'updatedAt',
  ],
  Anggota: [
    'id',
    'nia',
    'name',
    'division',
    'position',
    'phone',
    'email',
    'joinedAt',
    'status',
    'arrearsAmount',
    'arrearsNote',
    'fcm_token',
    'fcm_platform',
    'fcm_updated_at',
    'updatedAt',
  ],
  Kegiatan: [
    'id',
    'memberName',
    'title',
    'division',
    'type',
    'date',
    'budget',
    'status',
    'notes',
    'updatedAt',
  ],
  Aset: [
    'id',
    'code',
    'name',
    'category',
    'division',
    'quantity',
    'condition',
    'picName',
    'updatedAt',
  ],
  TamuHadir: [
    'id',
    'visitorName',
    'origin',
    'purpose',
    'hostName',
    'visitDate',
    'checkInTime',
    'category',
    'updatedAt',
  ],
  ArisanMeta: ['id', 'currentRound', 'periodLabel', 'contributionAmount', 'updatedAt'],
  ArisanPeserta: [
    'id',
    'memberName',
    'division',
    'role',
    'memberNumber',
    'phone',
    'paid',
    'paymentMethod',
    'paidDate',
    'monthlyChecksJson',
    'updatedAt',
  ],
  ArisanKeuangan: [
    'id',
    'type',
    'title',
    'category',
    'amount',
    'date',
    'picName',
    'notes',
    'updatedAt',
  ],
  Sekretaris: [
    'id',
    'docNumber',
    'title',
    'category',
    'date',
    'senderOrRecipient',
    'picName',
    'status',
    'summary',
    'attachmentNote',
    'letterLogoDataUrl',
    'updatedAt',
  ],
  BendaharaUtama: [
    'id',
    'txNumber',
    'title',
    'type',
    'category',
    'amount',
    'date',
    'sourceOrRecipient',
    'paymentMethod',
    'picName',
    'notes',
    'updatedAt',
  ],
  BendaharaKegiatan: [
    'id',
    'txNumber',
    'activityTitle',
    'title',
    'type',
    'category',
    'amount',
    'date',
    'picName',
    'status',
    'notes',
    'updatedAt',
  ],
  PembayaranQRIS: [
    'id',
    'memberId',
    'memberName',
    'memberEmail',
    'amount',
    'note',
    'proofDataUrl',
    'status',
    'submittedAt',
    'reviewedAt',
    'reviewedBy',
    'previousArrears',
    'remainingArrears',
    'updatedAt',
  ],
  TiketBantuan: [
    'id',
    'reporterEmail',
    'reporterName',
    'topic',
    'title',
    'description',
    'createdAt',
    'status',
    'adminReply',
    'repliedBy',
    'repliedAt',
    'updatedAt',
  ],
  ResetPassword: [
    'id',
    'memberId',
    'memberName',
    'memberEmail',
    'division',
    'note',
    'status',
    'requestedAt',
    'reviewedAt',
    'reviewedBy',
    'completedAt',
    'updatedAt',
  ],
  Qosidah: [
    'id',
    'title',
    'category',
    'artist',
    'arabicLyrics',
    'latinLyrics',
    'translation',
    'notes',
    'fileName',
    'mimeType',
    'fileSize',
    'dataUrl',
    'published',
    'uploadedAt',
    'uploadedBy',
    'ownerUid',
    'updatedAt',
  ],
  SKPengurus: [
    'id',
    'title',
    'skNumber',
    'period',
    'notes',
    'fileName',
    'mimeType',
    'fileSize',
    'dataUrl',
    'uploadedAt',
    'uploadedBy',
    'updatedAt',
  ],
  DokumenLPJK: [
    'id',
    'title',
    'activityTitle',
    'lpjkNumber',
    'date',
    'notes',
    'sourceType',
    'docKind',
    'externalUrl',
    'embedUrl',
    'downloadUrl',
    'driveFileId',
    'fileName',
    'mimeType',
    'fileSize',
    'dataUrl',
    'uploadedAt',
    'uploadedBy',
    'updatedAt',
  ],
  AuditLog: [
    'id',
    'action',
    'module',
    'summary',
    'targetId',
    'targetName',
    'actorName',
    'actorRole',
    'actorEmail',
    'timestamp',
  ],
  AccessLog: [
    'id',
    'userName',
    'userEmail',
    'userRole',
    'accountType',
    'eventType',
    'method',
    'platform',
    'deviceLabel',
    'timestamp',
    'module',
    'summary',
    'targetName',
  ],
  Pengumuman: ['id', 'title', 'body', 'url', 'sender', 'createdAt', 'pushSent', 'published'],
  Pengingat: [
    'id',
    'targetMemberId',
    'targetName',
    'targetEmail',
    'title',
    'body',
    'url',
    'sender',
    'createdAt',
    'pushSent',
    'ackedAt',
  ],
  FcmPerangkat: [
    'fcm_token',
    'platform',
    'email',
    'name',
    'memberId',
    'label',
    'updatedAt',
    'lastAckAt',
  ],
  AdminCloud: ['uid', 'email', 'role', 'position', 'displayName', 'createdAt', 'updatedAt'],
  AkunTerdaftar: [
    'id',
    'emailHash',
    'email',
    'memberName',
    'memberId',
    'phone',
    'position',
    'division',
    'registeredBy',
    'passwordSalt',
    'passwordHash',
    'googleUid',
    'avatarUrl',
    'updatedAt',
  ],
  Sesi: ['token', 'email', 'uid', 'name', 'role', 'isManager', 'expiresAt', 'createdAt'],
  MobileGoogleSesi: [
    'sessionId',
    'readSecretHash',
    'sealedPacket',
    'consumed',
    'expiresAt',
    'updatedAt',
  ],
  Biometrik: [
    'credentialId',
    'email',
    'displayName',
    'secretHash',
    'secretSalt',
    'deviceLabel',
    'createdAt',
    'updatedAt',
  ],
};

const SECTION_TO_TAB = {
  activities: 'Kegiatan',
  members: 'Anggota',
  assets: 'Aset',
  visitors: 'TamuHadir',
  sekretarisDocs: 'Sekretaris',
  bendaharaUtamaRecords: 'BendaharaUtama',
  bendaharaKegiatanRecords: 'BendaharaKegiatan',
  paymentSubmissions: 'PembayaranQRIS',
  supportTickets: 'TiketBantuan',
  passwordResetRequests: 'ResetPassword',
  qosidahItems: 'Qosidah',
  auditLogs: 'AuditLog',
};

// ---------------------------------------------------------------------------
// Setup & Utilitas Dasar
// ---------------------------------------------------------------------------

function getProps_() {
  return PropertiesService.getScriptProperties();
}

function getAdminEmail_() {
  const raw = String(getProps_().getProperty('ADMIN_EMAIL') || BOOTSTRAPPED_ADMIN_EMAIL_DEFAULT);
  return raw.trim().toLowerCase() || BOOTSTRAPPED_ADMIN_EMAIL_DEFAULT;
}

function getSpreadsheet_() {
  const customId = String(getProps_().getProperty('SPREADSHEET_ID') || '').trim();
  if (customId) {
    return SpreadsheetApp.openById(customId);
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error(
      'Spreadsheet tidak ditemukan. Pasang skrip ini melalui Google Sheets (Ekstensi → Apps Script) atau isi SPREADSHEET_ID di Properti Skrip.'
    );
  }
  return active;
}

function ensureSheet_(ss, tabName) {
  const headers = SHEET_SCHEMAS[tabName];
  if (!headers) {
    throw new Error('Skema tab tidak dikenal: ' + tabName);
  }
  let sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet
      .getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#1277C9')
      .setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
    return sheet;
  }
  const lastCol = Math.max(sheet.getLastColumn(), headers.length);
  const existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  let changed = false;
  headers.forEach(function (colName, idx) {
    if (String(existing[idx] || '').trim() !== colName) {
      if (!existing[idx]) {
        sheet.getRange(1, idx + 1).setValue(colName);
        changed = true;
      }
    }
  });
  if (changed) {
    sheet
      .getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#1277C9')
      .setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Jalankan fungsi ini sekali dari editor Apps Script untuk membuat semua tab SISMA.
 */
function setupSismaSheets() {
  const ss = getSpreadsheet_();
  Object.keys(SHEET_SCHEMAS).forEach(function (tabName) {
    ensureSheet_(ss, tabName);
  });

  // Hapus sheet default kosong "Sheet1" bila masih ada & belum terpakai
  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }

  // Pastikan Config syncVersion awal tersedia
  setConfigValue_(ss, 'syncVersion', getConfigValue_(ss, 'syncVersion') || String(Date.now()), 'system');
  setConfigValue_(ss, 'schemaVersion', 'sisma-sheets-v1', 'system');

  // Pastikan ProfilMajlis awal tersedia jika kosong
  const profileRows = readTabObjects_(ss, 'ProfilMajlis');
  if (profileRows.length === 0) {
    writeTabObjects_(ss, 'ProfilMajlis', [
      {
        id: 'main',
        organizationName: 'Majlis Hijratulfata',
        period: '2026 - 2027',
        adminName: 'Administrator',
        adminRole: 'Administrator',
        email: getAdminEmail_(),
        avatarUrl: '',
        letterLogoDataUrl: '',
        updatedAt: nowIso_(),
      },
    ]);
  }

  // Pastikan ArisanMeta awal tersedia jika kosong
  const arisanMeta = readTabObjects_(ss, 'ArisanMeta');
  if (arisanMeta.length === 0) {
    writeTabObjects_(ss, 'ArisanMeta', [
      {
        id: 'main',
        currentRound: 1,
        periodLabel: 'Putaran 1',
        contributionAmount: 20000,
        updatedAt: nowIso_(),
      },
    ]);
  }

  return {
    ok: true,
    tabs: Object.keys(SHEET_SCHEMAS),
    fcmConfigured: isFcmConfigured_(),
    spreadsheetUrl: ss.getUrl(),
  };
}

function nowIso_() {
  return new Date().toISOString();
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function sanitizeCellValue_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  let str = String(val);
  if (str.length > MAX_CELL_JSON_LEN) {
    str = str.slice(0, MAX_CELL_JSON_LEN);
  }
  // Cegah formula injection pada Google Sheets untuk input diawali '=', '@', tab, CR
  if (/^[=@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function normalizeReadCell_(val) {
  if (val instanceof Date) return val.toISOString();
  if (val === null || val === undefined) return '';
  return val;
}

function readTabObjects_(ss, tabName) {
  const sheet = ensureSheet_(ss, tabName);
  const lastRow = sheet.getLastRow();
  const headers = SHEET_SCHEMAS[tabName];
  if (lastRow <= 1) return [];
  const rawHeaderRow = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), headers.length)).getValues()[0];
  const activeHeaders = [];
  for (let c = 0; c < rawHeaderRow.length; c++) {
    const h = String(rawHeaderRow[c] || '').trim();
    activeHeaders.push(h || headers[c] || 'col_' + c);
  }
  const values = sheet.getRange(2, 1, lastRow - 1, activeHeaders.length).getValues();
  const rows = [];
  for (let r = 0; r < values.length; r++) {
    const rowArr = values[r];
    let hasData = false;
    const obj = {};
    for (let c = 0; c < activeHeaders.length; c++) {
      const v = normalizeReadCell_(rowArr[c]);
      if (v !== '') hasData = true;
      obj[activeHeaders[c]] = v;
    }
    if (hasData) rows.push(obj);
  }
  return rows;
}

function writeTabObjects_(ss, tabName, objects) {
  const sheet = ensureSheet_(ss, tabName);
  const headers = SHEET_SCHEMAS[tabName];
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, Math.max(sheet.getLastColumn(), headers.length)).clearContent();
  }
  if (!objects || objects.length === 0) return;
  const rows = objects.map(function (obj) {
    return headers.map(function (h) {
      return sanitizeCellValue_(obj[h]);
    });
  });
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

function upsertTabRow_(ss, tabName, keyField, rowObj) {
  const sheet = ensureSheet_(ss, tabName);
  const headers = SHEET_SCHEMAS[tabName];
  const keyIdx = headers.indexOf(keyField);
  if (keyIdx === -1) throw new Error('Key field tidak ada: ' + keyField);
  const keyVal = String(rowObj[keyField] || '').trim();
  if (!keyVal) throw new Error('Nilai key kosong untuk tab ' + tabName);

  const lastRow = sheet.getLastRow();
  let targetRow = -1;
  if (lastRow > 1) {
    const keys = sheet.getRange(2, keyIdx + 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || '').trim() === keyVal) {
        targetRow = i + 2;
        break;
      }
    }
  }
  const existing = {};
  if (targetRow !== -1) {
    const cur = sheet.getRange(targetRow, 1, 1, headers.length).getValues()[0];
    headers.forEach(function (h, idx) {
      existing[h] = normalizeReadCell_(cur[idx]);
    });
  }
  const merged = {};
  headers.forEach(function (h) {
    merged[h] = Object.prototype.hasOwnProperty.call(rowObj, h) ? rowObj[h] : existing[h];
  });
  const values = headers.map(function (h) {
    return sanitizeCellValue_(merged[h]);
  });
  if (targetRow !== -1) {
    sheet.getRange(targetRow, 1, 1, headers.length).setValues([values]);
  } else {
    sheet.appendRow(values);
  }
  return merged;
}

function deleteTabRow_(ss, tabName, keyField, keyValue) {
  const sheet = ensureSheet_(ss, tabName);
  const headers = SHEET_SCHEMAS[tabName];
  const keyIdx = headers.indexOf(keyField);
  if (keyIdx === -1) return false;
  const targetKey = String(keyValue || '').trim();
  if (!targetKey) return false;
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return false;
  const keys = sheet.getRange(2, keyIdx + 1, lastRow - 1, 1).getValues();
  for (let i = keys.length - 1; i >= 0; i--) {
    if (String(keys[i][0] || '').trim() === targetKey) {
      sheet.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

function getConfigValue_(ss, key) {
  const rows = readTabObjects_(ss, 'Config');
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].key || '') === key) return String(rows[i].value || '');
  }
  return '';
}

function setConfigValue_(ss, key, value, updatedBy) {
  return upsertTabRow_(ss, 'Config', 'key', {
    key: key,
    value: String(value),
    updatedAt: nowIso_(),
    updatedBy: String(updatedBy || 'system'),
  });
}

function bumpSyncVersion_(ss, updatedBy) {
  const next = String(Date.now());
  setConfigValue_(ss, 'syncVersion', next, updatedBy || 'system');
  setConfigValue_(ss, 'updatedAt', nowIso_(), updatedBy || 'system');
  return next;
}

// ---------------------------------------------------------------------------
// Keamanan: Hashing, Token Sesi, Role Check & Verifikasi Google ID Token
// ---------------------------------------------------------------------------

function sha256Hex_(input) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(input || ''),
    Utilities.Charset.UTF_8
  );
  return bytes
    .map(function (b) {
      const v = (b < 0 ? b + 256 : b).toString(16);
      return v.length === 1 ? '0' + v : v;
    })
    .join('');
}

function randomToken_(prefix) {
  return (prefix || 'tok') + '_' + Utilities.getUuid().replace(/-/g, '') + sha256Hex_(Math.random() + ':' + Date.now()).slice(0, 16);
}

function constantTimeEquals_(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function hmacSha256Hex_(secret, message) {
  const bytes = Utilities.computeHmacSha256Signature(String(message || ''), String(secret || ''));
  return bytes
    .map(function (b) {
      const v = (b < 0 ? b + 256 : b).toString(16);
      return v.length === 1 ? '0' + v : v;
    })
    .join('');
}

function getMobileGoogleSecret_() {
  const props = getProps_();
  let secret = String(props.getProperty('MOBILE_GOOGLE_SECRET') || '').trim();
  if (!secret) {
    secret = randomToken_('mgk') + randomToken_('sec');
    props.setProperty('MOBILE_GOOGLE_SECRET', secret);
  }
  return secret;
}

function sealMobileGooglePacket_(payloadObj) {
  const jsonStr = JSON.stringify(payloadObj);
  const b64 = Utilities.base64EncodeWebSafe(Utilities.newBlob(jsonStr).getBytes()).replace(/=+$/g, '');
  const sig = hmacSha256Hex_(getMobileGoogleSecret_(), b64);
  return b64 + '.' + sig;
}

function unsealMobileGooglePacket_(token) {
  const clean = String(token || '').trim();
  const dot = clean.lastIndexOf('.');
  if (dot <= 0) return null;
  const b64 = clean.slice(0, dot);
  const sig = clean.slice(dot + 1);
  const expected = hmacSha256Hex_(getMobileGoogleSecret_(), b64);
  if (!constantTimeEquals_(sig, expected)) return null;
  try {
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = Utilities.newBlob(Utilities.base64Decode(pad)).getDataAsString('UTF-8');
    const parsed = JSON.parse(raw || '{}');
    if (
      parsed &&
      parsed.v === 1 &&
      typeof parsed.sid === 'string' &&
      typeof parsed.email === 'string' &&
      typeof parsed.exp === 'number' &&
      (parsed.googleIdToken || parsed.googleAccessToken)
    ) {
      return parsed;
    }
    return null;
  } catch (err) {
    return null;
  }
}

function verifyMobileGoogleStartToken_(sessionId, readSecret, startToken) {
  const sid = String(sessionId || '').trim();
  const secretStr = String(readSecret || '').trim();
  const tok = String(startToken || '').trim();
  if (!/^[a-zA-Z0-9_-]{12,120}$/.test(sid) || !secretStr || !tok) return false;
  const dot = tok.lastIndexOf('.');
  if (dot <= 0) return false;
  const sig = tok.slice(0, dot);
  const expStr = tok.slice(dot + 1);
  const expMs = Number(expStr);
  if (!isFinite(expMs) || expMs <= Date.now()) return false;
  const readSecretHash = sha256Hex_(secretStr);
  const expected = hmacSha256Hex_(getMobileGoogleSecret_(), sid + ':' + readSecretHash + ':' + expStr);
  return constantTimeEquals_(sig, expected);
}

function isManagerPosition_(text) {
  const t = String(text || '').toLowerCase();
  return /(admin|administrator|ketua|wakil|sekretaris|bendahara|pengurus|koordinator|pembina|ketua\s+divisi|penanggung\s+jawab)/.test(t);
}

function isAdminOrManagerEmail_(ss, email) {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm) return { isAdmin: false, isManager: false, role: 'Anggota' };
  if (norm === getAdminEmail_()) {
    return { isAdmin: true, isManager: true, role: 'Administrator' };
  }
  const admins = readTabObjects_(ss, 'AdminCloud');
  for (let i = 0; i < admins.length; i++) {
    if (String(admins[i].email || '').trim().toLowerCase() === norm) {
      const r = String(admins[i].role || '').toLowerCase() === 'administrator';
      return {
        isAdmin: r,
        isManager: true,
        role: String(admins[i].position || (r ? 'Administrator' : 'Pengurus')),
      };
    }
  }
  const members = readTabObjects_(ss, 'Anggota');
  for (let j = 0; j < members.length; j++) {
    const m = members[j];
    if (String(m.email || '').trim().toLowerCase() === norm && String(m.status || '') !== 'Alumni') {
      if (isManagerPosition_(m.position) || isManagerPosition_(m.division)) {
        return { isAdmin: false, isManager: true, role: String(m.position || 'Pengurus') };
      }
    }
  }
  return { isAdmin: false, isManager: false, role: 'Anggota' };
}

function createSession_(ss, info) {
  const token = randomToken_('sis');
  const now = Date.now();
  const row = {
    token: token,
    email: String(info.email || '').trim().toLowerCase(),
    uid: String(info.uid || ''),
    name: String(info.name || 'Anggota Majlis').slice(0, 120),
    role: String(info.role || 'Anggota').slice(0, 120),
    isManager: Boolean(info.isManager),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    createdAt: new Date(now).toISOString(),
  };
  upsertTabRow_(ss, 'Sesi', 'token', row);
  return row;
}

function resolveSession_(ss, token) {
  const clean = String(token || '').trim();
  if (!clean) return null;
  const rows = readTabObjects_(ss, 'Sesi');
  const nowMs = Date.now();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (constantTimeEquals_(String(r.token || ''), clean)) {
      const expMs = Date.parse(String(r.expiresAt || ''));
      if (!isNaN(expMs) && expMs < nowMs) {
        deleteTabRow_(ss, 'Sesi', 'token', clean);
        return null;
      }
      return {
        token: clean,
        email: String(r.email || '').trim().toLowerCase(),
        uid: String(r.uid || ''),
        name: String(r.name || ''),
        role: String(r.role || 'Anggota'),
        isManager: String(r.isManager) === 'true' || r.isManager === true,
      };
    }
  }
  return null;
}

function decodeJwtPayloadUnsafe_(jwt) {
  try {
    const parts = String(jwt || '').split('.');
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const json = Utilities.newBlob(Utilities.base64Decode(pad)).getDataAsString('UTF-8');
    return JSON.parse(json || '{}');
  } catch (err) {
    return null;
  }
}

function verifyGoogleIdToken_(idToken, firebaseApiKey) {
  const clean = String(idToken || '').trim();
  if (!clean) return null;

  // 1. Verifikasi Firebase ID Token melalui Identity Toolkit accounts:lookup
  const projectId = String(getProps_().getProperty('FCM_PROJECT_ID') || 'gen-lang-client-0718539324').trim();
  const apiKey = String(getProps_().getProperty('FIREBASE_WEB_API_KEY') || firebaseApiKey || '').trim();
  const claims = decodeJwtPayloadUnsafe_(clean);
  if (
    claims &&
    apiKey &&
    String(claims.aud || '') === projectId &&
    String(claims.iss || '') === 'https://securetoken.google.com/' + projectId &&
    Number(claims.exp || 0) * 1000 > Date.now()
  ) {
    try {
      const fbRes = UrlFetchApp.fetch(
        'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey),
        {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify({ idToken: clean }),
          muteHttpExceptions: true,
        }
      );
      if (fbRes.getResponseCode() === 200) {
        const fbData = JSON.parse(fbRes.getContentText() || '{}');
        const user = fbData && Array.isArray(fbData.users) ? fbData.users[0] : null;
        if (user && user.email && user.emailVerified !== false) {
          return {
            uid: String(user.localId || claims.user_id || claims.sub || ''),
            email: String(user.email || '').trim().toLowerCase(),
            name: String(user.displayName || user.email.split('@')[0]),
            picture: String(user.photoUrl || ''),
            emailVerified: true,
          };
        }
      }
    } catch (err) {
      // fallback ke Google OAuth tokeninfo di bawah
    }
  }

  // 2. Fallback untuk Google OAuth ID Token standar
  const res = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(clean),
    { method: 'get', muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) return null;
  const data = JSON.parse(res.getContentText() || '{}');
  if (!data.email || String(data.email_verified) !== 'true') return null;
  return {
    uid: String(data.sub || ''),
    email: String(data.email || '').trim().toLowerCase(),
    name: String(data.name || data.email.split('@')[0]),
    picture: String(data.picture || ''),
    emailVerified: true,
  };
}

function authenticateCaller_(ss, token, googleIdToken, firebaseApiKey) {
  if (token) {
    const sess = resolveSession_(ss, token);
    if (sess) {
      const perms = isAdminOrManagerEmail_(ss, sess.email);
      return {
        email: sess.email,
        uid: sess.uid,
        name: sess.name,
        role: perms.role || sess.role,
        isAdmin: perms.isAdmin,
        isManager: perms.isManager || sess.isManager,
      };
    }
  }
  if (googleIdToken) {
    const gUser = verifyGoogleIdToken_(googleIdToken, firebaseApiKey);
    if (gUser) {
      const perms = isAdminOrManagerEmail_(ss, gUser.email);
      return {
        email: gUser.email,
        uid: gUser.uid,
        name: gUser.name,
        role: perms.role,
        isAdmin: perms.isAdmin,
        isManager: perms.isManager,
      };
    }
  }
  return null;
}

function publicAccountRow_(row) {
  return {
    id: String(row.id || ''),
    emailHash: String(row.emailHash || ''),
    email: String(row.email || ''),
    memberName: String(row.memberName || ''),
    memberId: String(row.memberId || ''),
    phone: String(row.phone || ''),
    position: String(row.position || ''),
    division: String(row.division || ''),
    registeredBy: String(row.registeredBy || 'self_register') === 'admin' ? 'admin' : 'self_register',
    googleUid: String(row.googleUid || ''),
    avatarUrl: String(row.avatarUrl || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

// ---------------------------------------------------------------------------
// Firebase Cloud Messaging (FCM v1 HTTP API — Data-Only High Priority)
// ---------------------------------------------------------------------------

function isFcmConfigured_() {
  const props = getProps_();
  return Boolean(
    String(props.getProperty('FCM_PROJECT_ID') || '').trim() &&
      String(props.getProperty('FCM_CLIENT_EMAIL') || '').trim() &&
      String(props.getProperty('FCM_PRIVATE_KEY') || '').trim()
  );
}

function base64UrlEncodeBytes_(bytes) {
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/g, '');
}

function base64UrlEncodeString_(str) {
  return base64UrlEncodeBytes_(Utilities.newBlob(str).getBytes());
}

function getFcmAccessToken_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('sisma_fcm_access_token');
  if (cached) return cached;

  const props = getProps_();
  const clientEmail = String(props.getProperty('FCM_CLIENT_EMAIL') || '').trim();
  const rawKey = String(props.getProperty('FCM_PRIVATE_KEY') || '').trim();
  const privateKey = rawKey.replace(/\\n/g, '\n');
  if (!clientEmail || !privateKey) return '';

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncodeString_(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncodeString_(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = header + '.' + claim;
  const sigBytes = Utilities.computeRsaSha256Signature(unsigned, privateKey);
  const jwt = unsigned + '.' + base64UrlEncodeBytes_(sigBytes);

  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    contentType: 'application/x-www-form-urlencoded',
    payload: {
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    },
    muteHttpExceptions: true,
  });

  if (res.getResponseCode() !== 200) {
    Logger.log('FCM OAuth error: ' + res.getContentText());
    return '';
  }
  const body = JSON.parse(res.getContentText() || '{}');
  const token = String(body.access_token || '');
  if (token) {
    cache.put('sisma_fcm_access_token', token, 3000); // 50 menit
  }
  return token;
}

function collectFcmTargets_(ss, filterEmail, filterName, filterMemberId) {
  const tokenMap = {}; // token -> platform
  const fEmail = String(filterEmail || '').trim().toLowerCase();
  const fName = String(filterName || '').trim().toLowerCase();
  const fMemberId = String(filterMemberId || '').trim();
  const hasFilter = Boolean(fEmail || fName || fMemberId);

  // 1. Baca kolom fcm_token langsung dari tab Anggota
  const members = readTabObjects_(ss, 'Anggota');
  members.forEach(function (m) {
    const tok = String(m.fcm_token || '').trim();
    if (!tok) return;
    if (hasFilter) {
      const mEmail = String(m.email || '').trim().toLowerCase();
      const mName = String(m.name || '').trim().toLowerCase();
      const mId = String(m.id || '').trim();
      const match =
        (fMemberId && mId === fMemberId) ||
        (fEmail && mEmail === fEmail) ||
        (fName && mName === fName);
      if (!match) return;
    }
    tokenMap[tok] = String(m.fcm_platform || 'android').toLowerCase() || 'android';
  });

  // 2. Gabungkan dengan tab FcmPerangkat (perangkat multi-device / belum login)
  const devices = readTabObjects_(ss, 'FcmPerangkat');
  devices.forEach(function (d) {
    const tok = String(d.fcm_token || '').trim();
    if (!tok) return;
    if (hasFilter) {
      const dEmail = String(d.email || '').trim().toLowerCase();
      const dName = String(d.name || '').trim().toLowerCase();
      const dMemberId = String(d.memberId || '').trim();
      const match =
        (fMemberId && dMemberId === fMemberId) ||
        (fEmail && dEmail === fEmail) ||
        (fName && dName === fName);
      if (!match) return;
    }
    if (!tokenMap[tok]) {
      tokenMap[tok] = String(d.platform || 'android').toLowerCase() || 'android';
    }
  });

  return Object.keys(tokenMap).map(function (tok) {
    return { token: tok, platform: tokenMap[tok] };
  });
}

function clearDeadFcmToken_(ss, deadToken) {
  deleteTabRow_(ss, 'FcmPerangkat', 'fcm_token', deadToken);
  const sheet = ensureSheet_(ss, 'Anggota');
  const headers = SHEET_SCHEMAS.Anggota;
  const tokIdx = headers.indexOf('fcm_token');
  if (tokIdx === -1) return;
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return;
  const vals = sheet.getRange(2, tokIdx + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || '').trim() === deadToken) {
      sheet.getRange(i + 2, tokIdx + 1).setValue('');
    }
  }
}

/**
 * Mengirim FCM v1 data-only berprioritas tinggi agar SismaFirebaseMessagingService
 * selalu membangunkan aplikasi di latar belakang & memutar suara kustom `sisma_notif`.
 */
function sendFcmToTargets_(ss, targets, payload) {
  if (!isFcmConfigured_() || !targets || targets.length === 0) {
    return { sent: 0, failed: 0, removed: 0, configured: isFcmConfigured_() };
  }
  const accessToken = getFcmAccessToken_();
  if (!accessToken) {
    return { sent: 0, failed: targets.length, removed: 0, configured: true };
  }
  const projectId = String(getProps_().getProperty('FCM_PROJECT_ID') || '').trim();
  const endpoint =
    'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(projectId) + '/messages:send';
  const cleanUrl =
    payload.url && String(payload.url).startsWith('/') && !String(payload.url).startsWith('//')
      ? String(payload.url)
      : '/';

  const dataPayload = {
    title: String(payload.title || 'Pemberitahuan SISMA').slice(0, 120),
    body: String(payload.body || '').slice(0, 300),
    url: cleanUrl,
    channelId: 'sisma_channel',
    sound: 'sisma_notif',
  };
  if (payload.notificationId) {
    dataPayload.notificationId = String(payload.notificationId).slice(0, 120);
  }

  let sent = 0;
  let failed = 0;
  let removed = 0;

  targets.forEach(function (item) {
    const isIos = item.platform === 'ios';
    const message = isIos
      ? {
          token: item.token,
          notification: { title: dataPayload.title, body: dataPayload.body },
          data: dataPayload,
          apns: {
            headers: { 'apns-priority': '10' },
            payload: { aps: { sound: 'sisma_notif.wav' } },
          },
        }
      : {
          token: item.token,
          data: dataPayload,
          android: {
            priority: 'high',
            ttl: '86400s',
          },
        };

    try {
      const res = UrlFetchApp.fetch(endpoint, {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + accessToken },
        payload: JSON.stringify({ message: message }),
        muteHttpExceptions: true,
      });
      const code = res.getResponseCode();
      if (code >= 200 && code < 300) {
        sent += 1;
      } else {
        const text = res.getContentText() || '';
        if (
          code === 404 ||
          code === 410 ||
          (code === 400 && (text.indexOf('UNREGISTERED') !== -1 || text.indexOf('INVALID_ARGUMENT') !== -1))
        ) {
          clearDeadFcmToken_(ss, item.token);
          removed += 1;
        } else {
          failed += 1;
        }
      }
    } catch (err) {
      failed += 1;
    }
  });

  return { sent: sent, failed: failed, removed: removed, configured: true };
}

/**
 * Menyimpan FCM token di tab FcmPerangkat DAN langsung mengisi kolom `fcm_token`
 * pada baris yang cocok di tab `Anggota`.
 */
function saveFcmToken_(ss, input) {
  const token = String(input.token || '').trim();
  if (token.length < 10 || token.length > 512) {
    throw new Error('FCM token tidak valid.');
  }
  const platform = String(input.platform || 'android').trim().toLowerCase().slice(0, 32) || 'android';
  const email = String(input.email || '').trim().toLowerCase().slice(0, 160);
  const name = String(input.name || '').trim().slice(0, 120);
  const memberId = String(input.memberId || '').trim().slice(0, 120);
  const label = String(input.label || name || platform).trim().slice(0, 60);
  const ts = nowIso_();

  upsertTabRow_(ss, 'FcmPerangkat', 'fcm_token', {
    fcm_token: token,
    platform: platform,
    email: email,
    name: name,
    memberId: memberId,
    label: label,
    updatedAt: ts,
  });

  // Cocokkan ke tab Anggota agar kolom `fcm_token` selalu terisi
  let matchedMember = false;
  if (email || memberId || name) {
    const sheet = ensureSheet_(ss, 'Anggota');
    const headers = SHEET_SCHEMAS.Anggota;
    const idIdx = headers.indexOf('id');
    const emailIdx = headers.indexOf('email');
    const nameIdx = headers.indexOf('name');
    const tokIdx = headers.indexOf('fcm_token');
    const platIdx = headers.indexOf('fcm_platform');
    const updIdx = headers.indexOf('fcm_updated_at');
    const lastRow = sheet.getLastRow();
    if (lastRow > 1 && tokIdx !== -1) {
      const data = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
      const normName = name.toLowerCase();
      for (let i = 0; i < data.length; i++) {
        const rId = String(data[i][idIdx] || '').trim();
        const rEmail = String(data[i][emailIdx] || '').trim().toLowerCase();
        const rName = String(data[i][nameIdx] || '').trim().toLowerCase();
        const isMatch =
          (memberId && rId === memberId) ||
          (email && rEmail === email) ||
          (!email && !memberId && normName && rName === normName);
        if (isMatch) {
          sheet.getRange(i + 2, tokIdx + 1).setValue(token);
          if (platIdx !== -1) sheet.getRange(i + 2, platIdx + 1).setValue(platform);
          if (updIdx !== -1) sheet.getRange(i + 2, updIdx + 1).setValue(ts);
          matchedMember = true;
        }
      }
    }
  }
  return { ok: true, matchedMember: matchedMember, fcmConfigured: isFcmConfigured_() };
}

// ---------------------------------------------------------------------------
// Builder State SISMA dari Google Sheets
// ---------------------------------------------------------------------------

function buildStateFromSheets_(ss) {
  const profileRows = readTabObjects_(ss, 'ProfilMajlis');
  const p = profileRows[0] || {};
  const arisanMetaRows = readTabObjects_(ss, 'ArisanMeta');
  const am = arisanMetaRows[0] || {};

  const participants = readTabObjects_(ss, 'ArisanPeserta').map(function (r) {
    let monthlyChecks = {};
    if (r.monthlyChecksJson) {
      try {
        monthlyChecks = JSON.parse(String(r.monthlyChecksJson));
      } catch (e) {
        monthlyChecks = {};
      }
    }
    return {
      id: String(r.id || ''),
      memberName: String(r.memberName || ''),
      division: String(r.division || ''),
      role: r.role ? String(r.role) : undefined,
      memberNumber: r.memberNumber ? String(r.memberNumber) : undefined,
      phone: r.phone ? String(r.phone) : undefined,
      paid: r.paid === true || String(r.paid).toLowerCase() === 'true',
      paymentMethod: r.paymentMethod ? String(r.paymentMethod) : undefined,
      paidDate: r.paidDate ? String(r.paidDate) : undefined,
      monthlyChecks: monthlyChecks,
    };
  });

  const expenses = readTabObjects_(ss, 'ArisanKeuangan').map(function (r) {
    return {
      id: String(r.id || ''),
      type: String(r.type || 'expense') === 'income' ? 'income' : 'expense',
      title: String(r.title || ''),
      category: String(r.category || ''),
      amount: Number(r.amount) || 0,
      date: String(r.date || ''),
      picName: String(r.picName || ''),
      notes: r.notes ? String(r.notes) : undefined,
    };
  });

  const members = readTabObjects_(ss, 'Anggota').map(function (r) {
    return {
      id: String(r.id || ''),
      nia: String(r.nia || ''),
      name: String(r.name || ''),
      division: String(r.division || ''),
      position: String(r.position || ''),
      phone: String(r.phone || ''),
      email: String(r.email || ''),
      joinedAt: String(r.joinedAt || ''),
      status: String(r.status || 'Aktif'),
      arrearsAmount: r.arrearsAmount !== '' ? Number(r.arrearsAmount) || 0 : undefined,
      arrearsNote: r.arrearsNote ? String(r.arrearsNote) : undefined,
      fcm_token: r.fcm_token ? String(r.fcm_token) : undefined,
      fcm_platform: r.fcm_platform ? String(r.fcm_platform) : undefined,
      fcm_updated_at: r.fcm_updated_at ? String(r.fcm_updated_at) : undefined,
    };
  });

  const activities = readTabObjects_(ss, 'Kegiatan').map(function (r) {
    return {
      id: String(r.id || ''),
      memberName: String(r.memberName || ''),
      title: String(r.title || ''),
      division: String(r.division || ''),
      type: String(r.type || 'Program Kerja'),
      date: String(r.date || ''),
      budget: Number(r.budget) || 0,
      status: String(r.status || 'Terjadwal'),
      notes: String(r.notes || ''),
    };
  });

  const assets = readTabObjects_(ss, 'Aset').map(function (r) {
    return {
      id: String(r.id || ''),
      code: String(r.code || ''),
      name: String(r.name || ''),
      category: String(r.category || 'Inventaris'),
      division: String(r.division || ''),
      quantity: Number(r.quantity) || 0,
      condition: String(r.condition || 'Baik'),
      picName: String(r.picName || ''),
    };
  });

  const visitors = readTabObjects_(ss, 'TamuHadir').map(function (r) {
    return {
      id: String(r.id || ''),
      visitorName: String(r.visitorName || ''),
      origin: String(r.origin || ''),
      purpose: String(r.purpose || ''),
      hostName: String(r.hostName || ''),
      visitDate: String(r.visitDate || ''),
      checkInTime: String(r.checkInTime || ''),
      category: String(r.category || 'Tamu Eksternal'),
    };
  });

  const sekretarisDocs = readTabObjects_(ss, 'Sekretaris');
  const bendaharaUtamaRecords = readTabObjects_(ss, 'BendaharaUtama').map(function (r) {
    return Object.assign({}, r, { amount: Number(r.amount) || 0 });
  });
  const bendaharaKegiatanRecords = readTabObjects_(ss, 'BendaharaKegiatan').map(function (r) {
    return Object.assign({}, r, { amount: Number(r.amount) || 0 });
  });
  const paymentSubmissions = readTabObjects_(ss, 'PembayaranQRIS').map(function (r) {
    return Object.assign({}, r, {
      amount: Number(r.amount) || 0,
      previousArrears: r.previousArrears !== '' ? Number(r.previousArrears) || 0 : undefined,
      remainingArrears: r.remainingArrears !== '' ? Number(r.remainingArrears) || 0 : undefined,
    });
  });
  const supportTickets = readTabObjects_(ss, 'TiketBantuan');
  const passwordResetRequests = readTabObjects_(ss, 'ResetPassword');
  const qosidahItems = readTabObjects_(ss, 'Qosidah').map(function (r) {
    return Object.assign({}, r, {
      fileSize: r.fileSize !== '' ? Number(r.fileSize) || 0 : undefined,
      published: r.published === true || String(r.published).toLowerCase() === 'true',
    });
  });
  const auditLogs = readTabObjects_(ss, 'AuditLog');

  return {
    profile: {
      name: String(p.adminName || 'Administrator'),
      role: String(p.adminRole || 'Administrator'),
      organizationName: String(p.organizationName || 'Majlis Hijratulfata'),
      period: String(p.period || '2026 - 2027'),
      email: String(p.email || getAdminEmail_()),
      avatarUrl: String(p.avatarUrl || ''),
      letterLogoDataUrl: p.letterLogoDataUrl ? String(p.letterLogoDataUrl) : undefined,
    },
    activities: activities,
    members: members,
    assets: assets,
    visitors: visitors,
    arisan: {
      currentRound: Number(am.currentRound) || 1,
      periodLabel: String(am.periodLabel || 'Putaran 1'),
      contributionAmount: Number(am.contributionAmount) || 20000,
      participants: participants,
      expenses: expenses,
    },
    sekretarisDocs: sekretarisDocs,
    bendaharaUtamaRecords: bendaharaUtamaRecords,
    bendaharaKegiatanRecords: bendaharaKegiatanRecords,
    paymentSubmissions: paymentSubmissions,
    supportTickets: supportTickets,
    passwordResetRequests: passwordResetRequests,
    qosidahItems: qosidahItems,
    auditLogs: auditLogs,
  };
}

function saveSectionToSheets_(ss, section, state, updatedBy) {
  const ts = nowIso_();
  if (section === 'organization' && state.profile) {
    writeTabObjects_(ss, 'ProfilMajlis', [
      {
        id: 'main',
        organizationName: state.profile.organizationName || 'Majlis Hijratulfata',
        period: state.profile.period || '2026 - 2027',
        adminName: state.profile.name || 'Administrator',
        adminRole: state.profile.role || 'Administrator',
        email: state.profile.email || getAdminEmail_(),
        avatarUrl: state.profile.avatarUrl || '',
        letterLogoDataUrl: state.profile.letterLogoDataUrl || '',
        updatedAt: ts,
      },
    ]);
    return;
  }

  if (section === 'arisan' && state.arisan) {
    writeTabObjects_(ss, 'ArisanMeta', [
      {
        id: 'main',
        currentRound: Number(state.arisan.currentRound) || 1,
        periodLabel: state.arisan.periodLabel || 'Putaran 1',
        contributionAmount: Number(state.arisan.contributionAmount) || 20000,
        updatedAt: ts,
      },
    ]);
    const pRows = (state.arisan.participants || []).map(function (p) {
      return Object.assign({}, p, {
        monthlyChecksJson: JSON.stringify(p.monthlyChecks || {}),
        updatedAt: ts,
      });
    });
    writeTabObjects_(ss, 'ArisanPeserta', pRows);
    const eRows = (state.arisan.expenses || []).map(function (e) {
      return Object.assign({}, e, { updatedAt: ts });
    });
    writeTabObjects_(ss, 'ArisanKeuangan', eRows);
    return;
  }

  if (section === 'members' && Array.isArray(state.members)) {
    // Pertahankan fcm_token yang sudah tersimpan di tab Anggota bila state dari frontend tidak mengirimnya
    const existingTokens = {};
    readTabObjects_(ss, 'Anggota').forEach(function (r) {
      const id = String(r.id || '').trim();
      if (id && r.fcm_token) {
        existingTokens[id] = {
          fcm_token: String(r.fcm_token),
          fcm_platform: String(r.fcm_platform || ''),
          fcm_updated_at: String(r.fcm_updated_at || ''),
        };
      }
    });
    const rows = state.members.map(function (m) {
      const saved = existingTokens[String(m.id || '').trim()] || {};
      return Object.assign({}, m, {
        fcm_token: m.fcm_token || saved.fcm_token || '',
        fcm_platform: m.fcm_platform || saved.fcm_platform || '',
        fcm_updated_at: m.fcm_updated_at || saved.fcm_updated_at || '',
        updatedAt: ts,
      });
    });
    writeTabObjects_(ss, 'Anggota', rows);
    return;
  }

  const tabName = SECTION_TO_TAB[section];
  if (tabName && Array.isArray(state[section])) {
    const rows = state[section].map(function (item) {
      return Object.assign({}, item, { updatedAt: ts });
    });
    writeTabObjects_(ss, tabName, rows);
  }
}

// ---------------------------------------------------------------------------
// Router HTTP: doGet & doPost
// ---------------------------------------------------------------------------

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = String(params.action || 'health').trim().toLowerCase();
    const ss = getSpreadsheet_();

    if (action === 'health') {
      const version = getConfigValue_(ss, 'syncVersion') || '0';
      return jsonResponse_({
        ok: true,
        backend: 'google-sheets-gas',
        syncVersion: version,
        fcmConfigured: isFcmConfigured_(),
        adminEmail: getAdminEmail_(),
        timestamp: nowIso_(),
      });
    }

    if (action === 'state') {
      const since = String(params.since || '').trim();
      const version = getConfigValue_(ss, 'syncVersion') || '0';
      const versionNum = Number(version) || Date.now();
      if (since && since === version) {
        return jsonResponse_({
          ok: true,
          unchanged: true,
          version: versionNum,
          syncVersion: version,
        });
      }
      const builtState = buildStateFromSheets_(ss);
      return jsonResponse_({
        ok: true,
        unchanged: false,
        version: versionNum,
        syncVersion: version,
        updatedAt: getConfigValue_(ss, 'updatedAt') || nowIso_(),
        state: builtState,
        data: builtState,
      });
    }

    if (action === 'announcements') {
      const items = readTabObjects_(ss, 'Pengumuman')
        .map(function (r) {
          return {
            id: String(r.id || ''),
            title: String(r.title || 'Pengumuman Majlis'),
            body: String(r.body || ''),
            url: String(r.url || '/'),
            sender: String(r.sender || 'Administrator'),
            createdAt: String(r.createdAt || nowIso_()),
            pushSent: Number(r.pushSent) || 0,
          };
        })
        .sort(function (a, b) {
          return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
        });
      return jsonResponse_({ ok: true, announcements: items });
    }

    if (action === 'reminders') {
      const email = String(params.email || '').trim().toLowerCase();
      const name = String(params.name || '').trim().toLowerCase();
      const all = readTabObjects_(ss, 'Pengingat');
      const filtered = all
        .filter(function (r) {
          if (!email && !name) return true;
          const rEmail = String(r.targetEmail || '').trim().toLowerCase();
          const rName = String(r.targetName || '').trim().toLowerCase();
          return (email && rEmail === email) || (name && rName === name);
        })
        .sort(function (a, b) {
          return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
        });
      return jsonResponse_({ ok: true, reminders: filtered });
    }

    if (action === 'summary') {
      const anns = readTabObjects_(ss, 'Pengumuman').sort(function (a, b) {
        return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
      });
      const latestAnn = anns[0] || null;
      const pays = readTabObjects_(ss, 'PembayaranQRIS').filter(function (p) {
        return String(p.status || '') === 'Menunggu';
      }).length;
      const resets = readTabObjects_(ss, 'ResetPassword').filter(function (p) {
        return String(p.status || '') === 'Menunggu';
      }).length;
      const tickets = readTabObjects_(ss, 'TiketBantuan').filter(function (p) {
        return String(p.status || '') === 'Menunggu Tanggapan';
      }).length;
      return jsonResponse_({
        ok: true,
        latestAnnouncement: latestAnn,
        pendingPayments: pays,
        pendingResets: resets,
        pendingTickets: tickets,
        pendingTotal: pays + resets + tickets,
      });
    }

    if (action === 'qosidah') {
      const items = readTabObjects_(ss, 'Qosidah').map(function (r) {
        return Object.assign({}, r, {
          fileSize: Number(r.fileSize) || 0,
          published: r.published === true || String(r.published).toLowerCase() === 'true',
        });
      });
      return jsonResponse_({ ok: true, items: items });
    }

    if (action === 'sk') {
      const rows = readTabObjects_(ss, 'SKPengurus');
      return jsonResponse_({ ok: true, sk: rows[0] || null });
    }

    if (action === 'lpjk') {
      const items = readTabObjects_(ss, 'DokumenLPJK');
      return jsonResponse_({ ok: true, items: items });
    }

    if (action === 'access_logs') {
      const limitNum = Math.min(2000, Math.max(1, Number(params.limit) || 1000));
      const offset = Math.max(0, Number(params.offset) || 0);
      const logs = readTabObjects_(ss, 'AccessLog').sort(function (a, b) {
        return (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0);
      });
      const slice = logs.slice(offset, offset + limitNum);
      return jsonResponse_({
        ok: true,
        logs: slice,
        total: logs.length,
        hasMore: offset + slice.length < logs.length,
        nextOffset: offset + slice.length < logs.length ? String(offset + slice.length) : null,
      });
    }

    if (action === 'admins') {
      const rows = readTabObjects_(ss, 'AdminCloud');
      return jsonResponse_({ ok: true, admins: rows });
    }

    if (action === 'users_dir') {
      const rows = readTabObjects_(ss, 'AkunTerdaftar').map(function (r) {
        return {
          uid: String(r.googleUid || r.id || ''),
          displayName: String(r.memberName || ''),
          email: String(r.email || '').trim().toLowerCase(),
          phone: String(r.phone || ''),
          memberId: String(r.memberId || ''),
          avatarUrl: String(r.avatarUrl || ''),
        };
      });
      return jsonResponse_({ ok: true, users: rows });
    }

    if (action === 'registered_accounts') {
      const accounts = readTabObjects_(ss, 'AkunTerdaftar').map(publicAccountRow_);
      return jsonResponse_({ ok: true, accounts: accounts });
    }

    if (action === 'fcm_status') {
      const devices = readTabObjects_(ss, 'FcmPerangkat');
      const members = readTabObjects_(ss, 'Anggota').filter(function (m) {
        return Boolean(String(m.fcm_token || '').trim());
      });
      return jsonResponse_({
        ok: true,
        fcmConfigured: isFcmConfigured_(),
        deviceCount: devices.length,
        memberTokenCount: members.length,
        devices: devices.map(function (d) {
          return {
            platform: String(d.platform || 'android'),
            email: String(d.email || ''),
            name: String(d.name || ''),
            label: String(d.label || ''),
            updatedAt: String(d.updatedAt || ''),
            lastAckAt: String(d.lastAckAt || ''),
          };
        }),
      });
    }

    if (action === 'apk_link') {
      return jsonResponse_({
        ok: true,
        url: String(getProps_().getProperty('APK_DOWNLOAD_URL') || ''),
      });
    }

    return jsonResponse_({ ok: false, error: 'Action GET tidak dikenal: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(12000);
  try {
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(rawBody || '{}');
    const action = String(body.action || '').trim().toLowerCase();
    const token = String(body.token || '').trim();
    const googleIdToken = String(body.googleIdToken || '').trim();
    const firebaseApiKey = String(body.firebaseApiKey || '').trim();
    const payload = body.payload || {};
    const ss = getSpreadsheet_();

    // --- 1. Health & Public Setup Check ---
    if (action === 'health') {
      return jsonResponse_({
        ok: true,
        backend: 'google-sheets-gas',
        syncVersion: getConfigValue_(ss, 'syncVersion') || '0',
        fcmConfigured: isFcmConfigured_(),
      });
    }

    // --- 2. Registrasi & Autentikasi ---
    if (action === 'auth/register') {
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email || email.indexOf('@') === -1) {
        return jsonResponse_({ ok: false, error: 'Email aktif tidak valid.' });
      }
      const emailHash = sha256Hex_(email);
      const existing = readTabObjects_(ss, 'AkunTerdaftar');
      for (let i = 0; i < existing.length; i++) {
        if (String(existing[i].email || '').trim().toLowerCase() === email) {
          return jsonResponse_({ ok: false, alreadyExists: true, error: 'Email sudah terdaftar.' });
        }
      }
      const salt = Utilities.getUuid();
      const rawPassword = String(payload.password || '');
      const passwordHash = rawPassword ? sha256Hex_(salt + ':' + rawPassword) : '';
      const row = {
        id: 'USR-' + Date.now(),
        emailHash: emailHash,
        email: email,
        memberName: String(payload.memberName || 'Anggota Majlis').slice(0, 120),
        memberId: String(payload.memberId || '').slice(0, 120),
        phone: String(payload.phone || '').slice(0, 40),
        position: String(payload.position || 'Anggota').slice(0, 120),
        division: String(payload.division || 'Umum').slice(0, 120),
        registeredBy: payload.registeredBy === 'admin' ? 'admin' : 'self_register',
        passwordSalt: rawPassword ? salt : '',
        passwordHash: passwordHash,
        googleUid: String(payload.googleUid || '').slice(0, 128),
        avatarUrl: String(payload.avatarUrl || '').slice(0, 500),
        updatedAt: nowIso_(),
      };
      upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', row);
      return jsonResponse_({ ok: true, account: publicAccountRow_(row) });
    }

    if (action === 'auth/login') {
      const rawIdentifier = String(payload.email || payload.username || '').trim().toLowerCase();
      const password = String(payload.password || '');
      if (!rawIdentifier || !password) {
        return jsonResponse_({ ok: false, error: 'Username/email dan kata sandi wajib diisi.' });
      }
      const adminEmail = getAdminEmail_();
      const isAdminAlias =
        rawIdentifier === 'admin' ||
        rawIdentifier === 'administrator' ||
        rawIdentifier === 'admin@hijratulfata.org' ||
        rawIdentifier === adminEmail;
      const identifier = isAdminAlias ? adminEmail : rawIdentifier;

      const accounts = readTabObjects_(ss, 'AkunTerdaftar');
      let found = null;
      for (let i = 0; i < accounts.length; i++) {
        const a = accounts[i];
        if (
          String(a.email || '').trim().toLowerCase() === identifier ||
          String(a.memberName || '').trim().toLowerCase() === rawIdentifier
        ) {
          found = a;
          break;
        }
      }

      if (isAdminAlias && (!found || !found.passwordHash || !found.passwordSalt)) {
        const configuredPasscode = String(getProps_().getProperty('ADMIN_PASSCODE') || '').trim();
        if (!configuredPasscode) {
          return jsonResponse_({
            ok: false,
            error:
              'Login pertama kali Admin: masuk via tombol "Masuk dengan Google" (' +
              adminEmail +
              ') atau isi properti ADMIN_PASSCODE di Apps Script.',
          });
        }
        if (!constantTimeEquals_(password, configuredPasscode)) {
          return jsonResponse_({ ok: false, error: 'Username atau kata sandi administrator salah.' });
        }
        const sess = createSession_(ss, {
          email: adminEmail,
          uid: 'admin',
          name: 'Administrator',
          role: 'Administrator',
          isManager: true,
        });
        return jsonResponse_({
          ok: true,
          isAdmin: true,
          email: adminEmail,
          name: 'Administrator',
          memberName: 'Administrator',
          role: 'Administrator',
          position: 'Administrator',
          token: sess.token,
          user: {
            email: adminEmail,
            name: 'Administrator',
            role: 'Administrator',
            isAdmin: true,
            isManager: true,
          },
        });
      }

      if (!found || !found.passwordHash || !found.passwordSalt) {
        return jsonResponse_({ ok: false, error: 'Username atau kata sandi salah.' });
      }
      const computed = sha256Hex_(String(found.passwordSalt) + ':' + password);
      if (!constantTimeEquals_(computed, String(found.passwordHash))) {
        return jsonResponse_({ ok: false, error: 'Username atau kata sandi salah.' });
      }
      const perms = isAdminOrManagerEmail_(ss, found.email);
      const resolvedName = found.memberName || (perms.isAdmin ? 'Administrator' : found.email);
      const resolvedRole = perms.role || found.position || 'Anggota';
      const sess = createSession_(ss, {
        email: found.email,
        uid: found.googleUid || found.id,
        name: resolvedName,
        role: resolvedRole,
        isManager: perms.isManager,
      });
      return jsonResponse_({
        ok: true,
        isAdmin: perms.isAdmin || perms.isManager,
        email: sess.email,
        name: sess.name,
        memberName: sess.name,
        role: sess.role,
        position: sess.role,
        token: sess.token,
        user: {
          email: sess.email,
          name: sess.name,
          role: sess.role,
          isAdmin: perms.isAdmin,
          isManager: perms.isManager,
          memberId: String(found.memberId || ''),
        },
      });
    }

    if (action === 'auth/forgot-password/lookup-phone') {
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email) {
        return jsonResponse_({ ok: false, error: 'Email wajib diisi.' });
      }
      const members = readTabObjects_(ss, 'Anggota');
      const mMatch = members.find(function (m) {
        return String(m.email || '').trim().toLowerCase() === email;
      });
      const accounts = readTabObjects_(ss, 'AkunTerdaftar');
      const aMatch = accounts.find(function (a) {
        return String(a.email || '').trim().toLowerCase() === email;
      });
      const phone = String((mMatch && mMatch.phone) || (aMatch && aMatch.phone) || '').trim();
      const name = String((mMatch && mMatch.name) || (aMatch && aMatch.memberName) || '').trim();
      if (!mMatch && !aMatch) {
        return jsonResponse_({ ok: false, error: 'Email tidak ditemukan di data anggota/akun.' });
      }
      const maskedPhone = phone
        ? phone.slice(0, 4) + '****' + phone.slice(-3)
        : '';
      return jsonResponse_({
        ok: true,
        email: email,
        memberName: name,
        hasPhone: Boolean(phone),
        maskedPhone: maskedPhone,
      });
    }

    if (action === 'auth/google') {
      const gUser = verifyGoogleIdToken_(
        googleIdToken || payload.firebaseIdToken || payload.idToken,
        firebaseApiKey
      );
      if (!gUser) {
        return jsonResponse_({ ok: false, error: 'Token Google tidak valid atau belum terverifikasi.' });
      }
      const emailHash = sha256Hex_(gUser.email);
      const accounts = readTabObjects_(ss, 'AkunTerdaftar');
      let existing = null;
      for (let i = 0; i < accounts.length; i++) {
        if (String(accounts[i].email || '').trim().toLowerCase() === gUser.email) {
          existing = accounts[i];
          break;
        }
      }
      const perms = isAdminOrManagerEmail_(ss, gUser.email);
      const members = readTabObjects_(ss, 'Anggota');
      const matchedMember = members.find(function (m) {
        return String(m.email || '').trim().toLowerCase() === gUser.email;
      });
      if (!existing && !matchedMember && !perms.isAdmin && !perms.isManager) {
        return jsonResponse_({
          ok: false,
          registered: false,
          error: 'Akun Google ini belum terdaftar di data anggota/akun SISMA.',
        });
      }
      const resolvedName =
        (existing && existing.memberName) ||
        (matchedMember && matchedMember.name) ||
        (perms.isAdmin ? 'Administrator' : gUser.name);
      upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', {
        id: (existing && existing.id) || 'USR-' + Date.now(),
        emailHash: emailHash,
        email: gUser.email,
        memberName: resolvedName,
        memberId: (existing && existing.memberId) || (matchedMember && matchedMember.id) || '',
        position: (existing && existing.position) || (matchedMember && matchedMember.position) || perms.role,
        division: (existing && existing.division) || (matchedMember && matchedMember.division) || '',
        googleUid: gUser.uid,
        avatarUrl: gUser.picture,
        registeredBy: (existing && existing.registeredBy) || 'admin',
        updatedAt: nowIso_(),
      });
      const sess = createSession_(ss, {
        email: gUser.email,
        uid: gUser.uid,
        name: resolvedName,
        role: perms.role,
        isManager: perms.isManager,
      });
      return jsonResponse_({
        ok: true,
        registered: true,
        mustReregister: false,
        hasServerAuthority: true,
        isAdmin: perms.isAdmin || perms.isManager,
        email: sess.email,
        memberName: resolvedName,
        position: perms.role,
        token: sess.token,
        user: {
          email: sess.email,
          uid: gUser.uid,
          name: sess.name,
          role: perms.role,
          isAdmin: perms.isAdmin,
          isManager: perms.isManager,
          avatarUrl: gUser.picture,
        },
      });
    }

    if (action === 'auth/session') {
      const caller = authenticateCaller_(ss, token, googleIdToken, firebaseApiKey);
      if (!caller) return jsonResponse_({ ok: false, authenticated: false });
      return jsonResponse_({ ok: true, authenticated: true, user: caller });
    }

    if (action === 'auth/logout') {
      if (token) deleteTabRow_(ss, 'Sesi', 'token', token);
      return jsonResponse_({ ok: true });
    }

    if (action === 'auth/check-google-eligible') {
      const email = String(payload.email || '').trim().toLowerCase();
      const perms = isAdminOrManagerEmail_(ss, email);
      if (perms.isAdmin) {
        return jsonResponse_({ ok: true, eligible: true, isAdmin: true, memberName: 'Administrator' });
      }
      const accounts = readTabObjects_(ss, 'AkunTerdaftar');
      for (let i = 0; i < accounts.length; i++) {
        if (String(accounts[i].email || '').trim().toLowerCase() === email) {
          return jsonResponse_({
            ok: true,
            eligible: true,
            isAdmin: false,
            memberName: String(accounts[i].memberName || ''),
          });
        }
      }
      const members = readTabObjects_(ss, 'Anggota');
      for (let j = 0; j < members.length; j++) {
        if (String(members[j].email || '').trim().toLowerCase() === email) {
          return jsonResponse_({
            ok: true,
            eligible: true,
            isAdmin: false,
            memberName: String(members[j].name || ''),
          });
        }
      }
      return jsonResponse_({ ok: true, eligible: false, isAdmin: false });
    }

    if (action === 'auth/mobile-google/start') {
      const sid = String(payload.sessionId || '').trim();
      const readSecretHash = String(payload.readSecretHash || '').trim().toLowerCase();
      if (!/^[a-zA-Z0-9_-]{12,120}$/.test(sid) || !/^[0-9a-f]{64}$/.test(readSecretHash)) {
        return jsonResponse_({ ok: false, error: 'Parameter sesi login mobile tidak valid.' });
      }
      const expiresAt = Date.now() + 5 * 60 * 1000;
      const expStr = String(expiresAt);
      const startToken =
        hmacSha256Hex_(getMobileGoogleSecret_(), sid + ':' + readSecretHash + ':' + expStr) +
        '.' +
        expStr;
      const rows = readTabObjects_(ss, 'MobileGoogleSesi');
      const existing = rows.find(function (r) {
        return String(r.sessionId || '').trim() === sid;
      });
      upsertTabRow_(ss, 'MobileGoogleSesi', 'sessionId', {
        sessionId: sid,
        readSecretHash: readSecretHash,
        sealedPacket: existing && existing.sealedPacket ? String(existing.sealedPacket) : '',
        consumed: existing ? Boolean(existing.consumed === true || String(existing.consumed) === 'true') : false,
        expiresAt: expiresAt,
        updatedAt: nowIso_(),
      });
      return jsonResponse_({ ok: true, startToken: startToken, expiresAt: expiresAt });
    }

    if (action === 'auth/mobile-google/complete') {
      const sid = String(payload.sessionId || '').trim();
      const fbToken = String(payload.firebaseIdToken || googleIdToken || '').trim();
      const gIdTok = String(payload.googleIdToken || '').slice(0, 8192).trim();
      const gAccessTok = String(payload.googleAccessToken || '').slice(0, 4096).trim();
      if (!/^[a-zA-Z0-9_-]{12,120}$/.test(sid) || !fbToken) {
        return jsonResponse_({ ok: false, error: 'Sesi atau token Google tidak valid.' });
      }
      if (!gIdTok && !gAccessTok) {
        return jsonResponse_({ ok: false, error: 'Kredensial OAuth Google tidak tersedia dari browser.' });
      }
      const gUser = verifyGoogleIdToken_(fbToken, firebaseApiKey);
      if (!gUser) {
        return jsonResponse_({ ok: false, unauthorized: true, error: 'Verifikasi akun Google Firebase gagal atau sudah kedaluwarsa.' });
      }
      const perms = isAdminOrManagerEmail_(ss, gUser.email);
      const accounts = readTabObjects_(ss, 'AkunTerdaftar');
      const existingAcc = accounts.find(function (a) {
        return String(a.email || '').trim().toLowerCase() === gUser.email;
      });
      const members = readTabObjects_(ss, 'Anggota');
      const matchedMember = members.find(function (m) {
        return String(m.email || '').trim().toLowerCase() === gUser.email;
      });
      if (!existingAcc && !matchedMember && !perms.isAdmin && !perms.isManager) {
        return jsonResponse_({
          ok: false,
          forbidden: true,
          error: 'Akun Google (' + gUser.email + ') belum pernah terdaftar. Silakan Register terlebih dahulu dengan Email Aktif tersebut.',
        });
      }
      const expiresAt = Date.now() + 5 * 60 * 1000;
      const sealedPacket = sealMobileGooglePacket_({
        v: 1,
        sid: sid,
        uid: gUser.uid,
        email: gUser.email,
        displayName: gUser.name,
        googleIdToken: gIdTok,
        googleAccessToken: gAccessTok,
        exp: expiresAt,
      });
      const rows = readTabObjects_(ss, 'MobileGoogleSesi');
      const existingSess = rows.find(function (r) {
        return String(r.sessionId || '').trim() === sid;
      });
      upsertTabRow_(ss, 'MobileGoogleSesi', 'sessionId', {
        sessionId: sid,
        readSecretHash: existingSess ? String(existingSess.readSecretHash || '') : '',
        sealedPacket: sealedPacket,
        consumed: false,
        expiresAt: expiresAt,
        updatedAt: nowIso_(),
      });
      return jsonResponse_({
        ok: true,
        sealedPacket: sealedPacket,
        email: gUser.email,
        displayName: gUser.name,
        expiresAt: expiresAt,
      });
    }

    if (action === 'auth/mobile-google/status') {
      const sid = String(payload.sessionId || '').trim();
      const readSecret = String(payload.readSecret || '').trim();
      const startToken = String(payload.startToken || '').trim();
      if (!verifyMobileGoogleStartToken_(sid, readSecret, startToken)) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Token sesi login mobile tidak sah atau sudah kedaluwarsa.' });
      }
      const rows = readTabObjects_(ss, 'MobileGoogleSesi');
      const entry = rows.find(function (r) {
        return String(r.sessionId || '').trim() === sid;
      });
      if (!entry) {
        return jsonResponse_({ ok: true, status: 'pending' });
      }
      const expMs = Number(entry.expiresAt || 0);
      if (expMs > 0 && expMs <= Date.now()) {
        deleteTabRow_(ss, 'MobileGoogleSesi', 'sessionId', sid);
        return jsonResponse_({ ok: true, status: 'expired' });
      }
      if (entry.consumed === true || String(entry.consumed) === 'true') {
        return jsonResponse_({ ok: true, status: 'consumed' });
      }
      if (!entry.sealedPacket) {
        return jsonResponse_({ ok: true, status: 'pending' });
      }
      const unsealed = unsealMobileGooglePacket_(entry.sealedPacket);
      if (!unsealed || unsealed.sid !== sid || unsealed.exp <= Date.now()) {
        return jsonResponse_({ ok: true, status: 'expired' });
      }
      upsertTabRow_(ss, 'MobileGoogleSesi', 'sessionId', {
        sessionId: sid,
        consumed: true,
        updatedAt: nowIso_(),
      });
      return jsonResponse_({
        ok: true,
        status: 'completed',
        email: unsealed.email,
        displayName: unsealed.displayName || '',
        googleIdToken: unsealed.googleIdToken || '',
        googleAccessToken: unsealed.googleAccessToken || '',
      });
    }

    if (action === 'auth/mobile-google/exchange') {
      const sid = String(payload.sessionId || '').trim();
      const readSecret = String(payload.readSecret || '').trim();
      const startToken = String(payload.startToken || '').trim();
      const packet = String(payload.packet || '').trim();
      if (!verifyMobileGoogleStartToken_(sid, readSecret, startToken)) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Sesi login mobile tidak sah atau sudah kedaluwarsa.' });
      }
      const unsealed = unsealMobileGooglePacket_(packet);
      if (!unsealed || unsealed.sid !== sid || unsealed.exp <= Date.now()) {
        return jsonResponse_({ ok: false, error: 'Kode/paket login Google tidak valid atau sudah kedaluwarsa.' });
      }
      const rows = readTabObjects_(ss, 'MobileGoogleSesi');
      const existing = rows.find(function (r) {
        return String(r.sessionId || '').trim() === sid;
      });
      if (existing && (existing.consumed === true || String(existing.consumed) === 'true')) {
        return jsonResponse_({ ok: false, alreadyConsumed: true, error: 'Sesi login Google ini sudah digunakan.' });
      }
      upsertTabRow_(ss, 'MobileGoogleSesi', 'sessionId', {
        sessionId: sid,
        readSecretHash: existing ? String(existing.readSecretHash || '') : '',
        sealedPacket: packet,
        consumed: true,
        expiresAt: unsealed.exp,
        updatedAt: nowIso_(),
      });
      return jsonResponse_({
        ok: true,
        email: unsealed.email,
        displayName: unsealed.displayName || '',
        googleIdToken: unsealed.googleIdToken || '',
        googleAccessToken: unsealed.googleAccessToken || '',
      });
    }

    if (action === 'auth/native-biometric/status') {
      const credId = String(payload.credentialId || '').trim();
      const email = String(payload.email || '').trim().toLowerCase();
      if (!credId) return jsonResponse_({ ok: true, hasCredential: false });
      const rows = readTabObjects_(ss, 'Biometrik');
      const match = rows.find(function (r) {
        return (
          String(r.credentialId || '').trim() === credId &&
          (!email || String(r.email || '').trim().toLowerCase() === email)
        );
      });
      return jsonResponse_({ ok: true, hasCredential: Boolean(match) });
    }

    if (action === 'auth/native-biometric/register') {
      const email = String(payload.email || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const displayName = String(payload.displayName || email).trim().slice(0, 120);
      const deviceLabel = String(payload.deviceLabel || 'HP Android (APK)').trim().slice(0, 80);
      if (!email) {
        return jsonResponse_({ ok: false, error: 'Email wajib diisi.' });
      }
      let caller = authenticateCaller_(ss, token, googleIdToken, firebaseApiKey);
      if (!caller && password) {
        const adminEmail = getAdminEmail_();
        const adminPasscode = String(getProps_().getProperty('ADMIN_PASSCODE') || '').trim();
        if (email === adminEmail && adminPasscode && constantTimeEquals_(password, adminPasscode)) {
          caller = { email: adminEmail, uid: 'admin-main', name: 'Administrator', role: 'Administrator', isAdmin: true, isManager: true };
        } else {
          const accounts = readTabObjects_(ss, 'AkunTerdaftar');
          const acc = accounts.find(function (a) {
            return String(a.email || '').trim().toLowerCase() === email;
          });
          if (acc && acc.passwordSalt && acc.passwordHash) {
            const comp = sha256Hex_(String(acc.passwordSalt) + ':' + password);
            if (constantTimeEquals_(comp, String(acc.passwordHash))) {
              const perms = isAdminOrManagerEmail_(ss, email);
              caller = {
                email: email,
                uid: acc.googleUid || acc.id,
                name: acc.memberName || displayName,
                role: perms.role,
                isAdmin: perms.isAdmin,
                isManager: perms.isManager,
              };
            }
          }
        }
      }
      if (!caller || caller.email !== email) {
        return jsonResponse_({ ok: false, unauthorized: true, error: 'Sesi atau kata sandi tidak valid untuk mendaftarkan biometrik.' });
      }
      const credId = randomToken_('bio');
      const secret = randomToken_('bsec') + randomToken_('k');
      const salt = Utilities.getUuid();
      const ts = nowIso_();
      upsertTabRow_(ss, 'Biometrik', 'credentialId', {
        credentialId: credId,
        email: email,
        displayName: caller.name || displayName,
        secretSalt: salt,
        secretHash: sha256Hex_(salt + ':' + secret),
        deviceLabel: deviceLabel,
        createdAt: ts,
        updatedAt: ts,
      });
      const sess = createSession_(ss, caller);
      return jsonResponse_({
        ok: true,
        credentialId: credId,
        secret: secret,
        email: email,
        displayName: caller.name || displayName,
        createdAt: ts,
        token: sess.token,
        isAdmin: caller.isAdmin || caller.isManager,
        position: caller.role,
      });
    }

    if (action === 'auth/native-biometric/login') {
      const credId = String(payload.credentialId || '').trim();
      const secret = String(payload.secret || '').trim();
      if (!credId || !secret) {
        return jsonResponse_({ ok: false, code: 'NO_CREDENTIAL', error: 'Kredensial sidik jari tidak lengkap.' });
      }
      const rows = readTabObjects_(ss, 'Biometrik');
      const match = rows.find(function (r) {
        return String(r.credentialId || '').trim() === credId;
      });
      if (!match || !match.secretSalt || !match.secretHash) {
        return jsonResponse_({ ok: false, code: 'NO_CREDENTIAL', error: 'Data sidik jari tidak ditemukan di server.' });
      }
      const computed = sha256Hex_(String(match.secretSalt) + ':' + secret);
      if (!constantTimeEquals_(computed, String(match.secretHash))) {
        return jsonResponse_({ ok: false, unauthorized: true, error: 'Verifikasi sidik jari gagal.' });
      }
      const email = String(match.email || '').trim().toLowerCase();
      const perms = isAdminOrManagerEmail_(ss, email);
      const sess = createSession_(ss, {
        email: email,
        uid: credId,
        name: String(match.displayName || email),
        role: perms.role,
        isManager: perms.isManager,
      });
      return jsonResponse_({
        ok: true,
        credentialId: credId,
        email: email,
        displayName: sess.name,
        token: sess.token,
        isAdmin: perms.isAdmin || perms.isManager,
        position: perms.role,
      });
    }

    if (action === 'auth/native-biometric/remove') {
      const credId = String(payload.credentialId || '').trim();
      const email = String(payload.email || '').trim().toLowerCase();
      const caller = authenticateCaller_(ss, token, googleIdToken, firebaseApiKey);
      if (!caller && !credId) {
        return jsonResponse_({ ok: false, unauthorized: true });
      }
      if (credId) {
        const rows = readTabObjects_(ss, 'Biometrik');
        const match = rows.find(function (r) {
          return String(r.credentialId || '').trim() === credId;
        });
        if (match && (!email || String(match.email || '').trim().toLowerCase() === email)) {
          deleteTabRow_(ss, 'Biometrik', 'credentialId', credId);
        }
      }
      return jsonResponse_({ ok: true });
    }

    if (action === 'push/admin/login' || action === 'push/admin/claim') {
      const passcode = String(payload.passcode || '').trim();
      if (passcode.length < 4) {
        return jsonResponse_({ ok: false, error: 'Kode sandi minimal 4 karakter.' });
      }
      const props = getProps_();
      const existingPass = String(
        props.getProperty('PUSH_ADMIN_PASSCODE') || props.getProperty('ADMIN_PASSCODE') || ''
      ).trim();
      if (action === 'push/admin/claim') {
        if (existingPass && !constantTimeEquals_(passcode, existingPass)) {
          return jsonResponse_({ ok: false, forbidden: true, error: 'Kode sandi admin notifikasi sudah ditetapkan sebelumnya.' });
        }
        if (!existingPass) {
          props.setProperty('PUSH_ADMIN_PASSCODE', passcode);
        }
      } else {
        if (!existingPass || !constantTimeEquals_(passcode, existingPass)) {
          return jsonResponse_({ ok: false, unauthorized: true, error: 'Kode sandi admin notifikasi salah.' });
        }
      }
      const adminEmail = getAdminEmail_();
      const sess = createSession_(ss, {
        email: adminEmail,
        uid: 'push-admin',
        name: 'Administrator',
        role: 'Administrator',
        isManager: true,
      });
      return jsonResponse_({
        ok: true,
        token: sess.token,
        persistedToCloud: true,
      });
    }

    // --- 3. FCM Token & Ack (publik dari perangkat Android/Web agar selalu terupdate) ---
    if (action === 'push/subscribe-native' || action === 'push/subscribe-fcm') {
      const result = saveFcmToken_(ss, payload);
      return jsonResponse_(result);
    }

    if (action === 'push/ack') {
      const email = String(payload.email || '').trim().toLowerCase();
      const ts = nowIso_();
      if (email) {
        const devices = readTabObjects_(ss, 'FcmPerangkat');
        devices.forEach(function (d) {
          if (String(d.email || '').trim().toLowerCase() === email) {
            upsertTabRow_(ss, 'FcmPerangkat', 'fcm_token', {
              fcm_token: d.fcm_token,
              lastAckAt: ts,
            });
          }
        });
      }
      return jsonResponse_({ ok: true, ackedAt: ts });
    }

    // --- 4. Reset Password Publik ---
    if (action === 'password-reset/create') {
      const row = {
        id: String(payload.id || 'RST-' + Date.now()),
        memberId: String(payload.memberId || ''),
        memberName: String(payload.memberName || 'Anggota').slice(0, 120),
        memberEmail: String(payload.memberEmail || '').trim().toLowerCase().slice(0, 160),
        division: String(payload.division || ''),
        note: String(payload.note || '').slice(0, 400),
        status: 'Menunggu',
        requestedAt: String(payload.requestedAt || nowIso_()),
        reviewedAt: '',
        reviewedBy: '',
        completedAt: '',
        updatedAt: nowIso_(),
      };
      upsertTabRow_(ss, 'ResetPassword', 'id', row);
      bumpSyncVersion_(ss, row.memberEmail || 'public_reset');
      return jsonResponse_({ ok: true, item: row });
    }

    // --- 5. Access Log (append-only) ---
    if (action === 'access-logs/append') {
      const logs = Array.isArray(payload.logs) ? payload.logs : [payload];
      const sheet = ensureSheet_(ss, 'AccessLog');
      const headers = SHEET_SCHEMAS.AccessLog;
      const rows = logs
        .filter(function (l) {
          return l && l.id;
        })
        .slice(0, 200)
        .map(function (l) {
          return headers.map(function (h) {
            return sanitizeCellValue_(l[h] || (h === 'timestamp' ? nowIso_() : ''));
          });
        });
      if (rows.length > 0) {
        sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
      }
      return jsonResponse_({ ok: true, appended: rows.length });
    }

    // --- 6. Route Terproteksi (wajib sesi valid / Google ID token valid) ---
    const caller = authenticateCaller_(ss, token, googleIdToken, firebaseApiKey);
    if (!caller) {
      return jsonResponse_({ ok: false, unauthorized: true, error: 'Sesi tidak valid. Silakan login kembali.' });
    }

    if (action === 'sync/save') {
      const sections = Array.isArray(payload.changedSections) ? payload.changedSections : [];
      const state = payload.state || {};
      const memberAllowedSections = {
        paymentSubmissions: true,
        supportTickets: true,
        passwordResetRequests: true,
        auditLogs: true,
      };
      sections.forEach(function (sec) {
        if (!caller.isManager && !memberAllowedSections[sec]) {
          return; // Anggota biasa tidak boleh menimpa data inti organisasi
        }
        saveSectionToSheets_(ss, sec, state, caller.email);
      });
      const version = bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, syncVersion: version });
    }

    if (action === 'sync/delete') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh menghapus data.' });
      }
      const tabName = String(payload.tabName || '');
      const keyField = String(payload.keyField || 'id');
      const keyValue = String(payload.keyValue || '');
      const deleted = deleteTabRow_(ss, tabName, keyField, keyValue);
      const version = bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, deleted: deleted, syncVersion: version });
    }

    if (action === 'admins/upsert') {
      if (!caller.isAdmin) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Administrator utama yang boleh mengubah daftar Admin Cloud.' });
      }
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email || email.indexOf('@') === -1) {
        return jsonResponse_({ ok: false, error: 'Email pengurus tidak valid.' });
      }
      const saved = upsertTabRow_(ss, 'AdminCloud', 'uid', {
        uid: String(payload.uid || sha256Hex_(email).slice(0, 28)),
        email: email,
        role: payload.role === 'administrator' ? 'administrator' : 'pengurus',
        position: String(payload.position || 'Pengurus').slice(0, 120),
        displayName: String(payload.displayName || '').slice(0, 120),
        createdAt: String(payload.createdAt || nowIso_()),
        updatedAt: nowIso_(),
      });
      return jsonResponse_({ ok: true, admin: saved });
    }

    if (action === 'admins/delete') {
      if (!caller.isAdmin) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Administrator utama yang boleh menghapus Admin Cloud.' });
      }
      const deleted = deleteTabRow_(ss, 'AdminCloud', 'uid', String(payload.uid || ''));
      return jsonResponse_({ ok: true, deleted: deleted });
    }

    if (action === 'sk/save') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh mengunggah SK.' });
      }
      const item = Object.assign({}, payload, { id: String(payload.id || 'main'), updatedAt: nowIso_() });
      writeTabObjects_(ss, 'SKPengurus', [item]);
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, sk: item });
    }

    if (action === 'sk/delete') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh menghapus SK.' });
      }
      writeTabObjects_(ss, 'SKPengurus', []);
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true });
    }

    if (action === 'qosidah/save') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh menyimpan qosidah.' });
      }
      const item = Object.assign({}, payload, {
        id: String(payload.id || 'QSD-' + Date.now()),
        published: payload.published !== false,
        uploadedAt: String(payload.uploadedAt || nowIso_()),
        updatedAt: nowIso_(),
      });
      upsertTabRow_(ss, 'Qosidah', 'id', item);
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, item: item });
    }

    if (action === 'qosidah/delete') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh menghapus qosidah.' });
      }
      deleteTabRow_(ss, 'Qosidah', 'id', String(payload.id || ''));
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true });
    }

    if (action === 'lpjk/save') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh menyimpan LPJK.' });
      }
      const item = Object.assign({}, payload, {
        id: String(payload.id || 'LPJK-' + Date.now()),
        uploadedAt: String(payload.uploadedAt || nowIso_()),
        updatedAt: nowIso_(),
      });
      upsertTabRow_(ss, 'DokumenLPJK', 'id', item);
      return jsonResponse_({ ok: true, item: item });
    }

    if (action === 'lpjk/delete') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh menghapus LPJK.' });
      }
      deleteTabRow_(ss, 'DokumenLPJK', 'id', String(payload.id || ''));
      return jsonResponse_({ ok: true });
    }

    if (action === 'push/broadcast') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh mengirim pengumuman.' });
      }
      const id = String(payload.id || 'ann-' + Date.now());
      const title = String(payload.title || 'Pengumuman Majlis').slice(0, 120);
      const bodyText = String(payload.body || '').slice(0, 300);
      const url = String(payload.url || '/');
      const sender = String(payload.sender || caller.name || 'Administrator');
      const targets = collectFcmTargets_(ss, '', '', '');
      const fcmRes = sendFcmToTargets_(ss, targets, {
        title: title,
        body: bodyText,
        url: url,
        notificationId: id,
      });
      const rec = {
        id: id,
        title: title,
        body: bodyText,
        url: url,
        sender: sender,
        createdAt: nowIso_(),
        pushSent: fcmRes.sent,
        published: true,
      };
      upsertTabRow_(ss, 'Pengumuman', 'id', rec);
      return jsonResponse_({
        ok: true,
        announcement: rec,
        fcm: fcmRes,
        sent: fcmRes.sent,
      });
    }

    if (action === 'push/announcement-delete') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh menghapus pengumuman.' });
      }
      deleteTabRow_(ss, 'Pengumuman', 'id', String(payload.id || ''));
      return jsonResponse_({ ok: true });
    }

    if (action === 'push/remind-member') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh mengirim pengingat.' });
      }
      const id = String(payload.id || 'rem-' + Date.now());
      const targetEmail = String(payload.targetEmail || '').trim().toLowerCase();
      const targetName = String(payload.targetName || '').trim();
      const targetMemberId = String(payload.targetMemberId || '').trim();
      const title = String(payload.title || 'Pengingat SISMA').slice(0, 120);
      const bodyText = String(payload.body || '').slice(0, 300);
      const url = String(payload.url || '/');
      const targets = collectFcmTargets_(ss, targetEmail, targetName, targetMemberId);
      const fcmRes = sendFcmToTargets_(ss, targets, {
        title: title,
        body: bodyText,
        url: url,
        notificationId: id,
      });
      const rec = {
        id: id,
        targetMemberId: targetMemberId,
        targetName: targetName,
        targetEmail: targetEmail,
        title: title,
        body: bodyText,
        url: url,
        sender: String(payload.sender || caller.name || 'Pengurus'),
        createdAt: nowIso_(),
        pushSent: fcmRes.sent,
        ackedAt: '',
      };
      upsertTabRow_(ss, 'Pengingat', 'id', rec);
      return jsonResponse_({ ok: true, reminder: rec, fcm: fcmRes, sent: fcmRes.sent });
    }

    if (action === 'push/test') {
      const targets = collectFcmTargets_(ss, caller.email, '', '');
      const fcmRes = sendFcmToTargets_(ss, targets, {
        title: 'Tes Notifikasi SISMA',
        body: 'FCM v1 dari Google Apps Script berhasil terhubung dengan suara kustom.',
        url: '/',
        notificationId: 'test-' + Date.now(),
      });
      return jsonResponse_({ ok: true, fcm: fcmRes, sent: fcmRes.sent });
    }

    if (action === 'push/cancel-member') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true });
      }
      const deleted = deleteTabRow_(ss, 'Pengingat', 'id', String(payload.id || ''));
      return jsonResponse_({ ok: true, deleted: deleted });
    }

    if (action === 'auth/admin-reset-password') {
      if (!caller.isAdmin && !caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Tidak memiliki izin reset password.' });
      }
      const email = String(payload.email || '').trim().toLowerCase();
      const newPassword = String(payload.newPassword || '');
      if (!email || newPassword.length < 6) {
        return jsonResponse_({ ok: false, error: 'Password minimal 6 karakter.' });
      }
      const emailHash = sha256Hex_(email);
      const salt = Utilities.getUuid();
      upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', {
        emailHash: emailHash,
        email: email,
        passwordSalt: salt,
        passwordHash: sha256Hex_(salt + ':' + newPassword),
        updatedAt: nowIso_(),
      });
      return jsonResponse_({ ok: true });
    }

    if (action === 'auth/change-email') {
      const oldEmail = caller.email;
      const newEmail = String(payload.newEmail || '').trim().toLowerCase();
      if (!newEmail || newEmail.indexOf('@') === -1) {
        return jsonResponse_({ ok: false, error: 'Email baru tidak valid.' });
      }
      const accounts = readTabObjects_(ss, 'AkunTerdaftar');
      const match = accounts.find(function (a) {
        return String(a.email || '').trim().toLowerCase() === oldEmail;
      });
      if (!match) return jsonResponse_({ ok: false, error: 'Akun lama tidak ditemukan.' });
      deleteTabRow_(ss, 'AkunTerdaftar', 'emailHash', match.emailHash);
      const updated = Object.assign({}, match, {
        emailHash: sha256Hex_(newEmail),
        email: newEmail,
        updatedAt: nowIso_(),
      });
      upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', updated);
      return jsonResponse_({ ok: true, email: newEmail });
    }

    if (action === 'registered-accounts/delete') {
      if (!caller.isAdmin) {
        return jsonResponse_({ ok: false, forbidden: true });
      }
      const email = String(payload.email || '').trim().toLowerCase();
      const deleted = deleteTabRow_(ss, 'AkunTerdaftar', 'emailHash', sha256Hex_(email));
      return jsonResponse_({ ok: true, deleted: deleted });
    }

    return jsonResponse_({ ok: false, error: 'Action POST tidak dikenal: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}
