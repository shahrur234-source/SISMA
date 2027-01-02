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
const DEFAULT_ADMIN_PASSCODE_SHA256 = '240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari
const MAX_CELL_JSON_LEN = 48000; // batas aman 50.000 karakter per sel Google Sheets
const FILE_CHUNK_LEN = 40000; // ukuran aman tiap potongan base64 di tab FileChunks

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
    'category',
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
  FileChunks: ['id', 'ownerId', 'chunkIndex', 'data', 'updatedAt'],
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
  OtpReset: [
    'id',
    'kind',
    'email',
    'memberId',
    'memberName',
    'phone',
    'otpSalt',
    'otpHash',
    'attempts',
    'used',
    'cooldownUntil',
    'expiresAt',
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

function verifyAdminPasscode_(password, foundAccount) {
  const raw = String(password || '');
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const configuredPasscode = String(getProps_().getProperty('ADMIN_PASSCODE') || '').trim();
  if (configuredPasscode) {
    if (
      constantTimeEquals_(raw, configuredPasscode) ||
      (trimmed !== raw && constantTimeEquals_(trimmed, configuredPasscode))
    ) {
      return true;
    }
  } else if (
    constantTimeEquals_(sha256Hex_(raw), DEFAULT_ADMIN_PASSCODE_SHA256) ||
    (trimmed !== raw && constantTimeEquals_(sha256Hex_(trimmed), DEFAULT_ADMIN_PASSCODE_SHA256))
  ) {
    return true;
  }
  if (foundAccount && foundAccount.passwordHash && foundAccount.passwordSalt) {
    const salt = String(foundAccount.passwordSalt);
    const hash = String(foundAccount.passwordHash);
    if (
      constantTimeEquals_(sha256Hex_(salt + ':' + raw), hash) ||
      (trimmed !== raw && constantTimeEquals_(sha256Hex_(salt + ':' + trimmed), hash))
    ) {
      return true;
    }
  }
  return false;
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

const PLAIN_TEXT_COLS_ = {
  periodLabel: true,
  period: true,
  date: true,
  joinedAt: true,
  visitDate: true,
  paidDate: true,
  checkInTime: true,
  phone: true,
  nia: true,
  lpjkNumber: true,
  skNumber: true,
};

const DATE_ONLY_COLS_ = {
  date: true,
  joinedAt: true,
  visitDate: true,
  paidDate: true,
};

function normalizeArisanPeriodLabel_(val) {
  const MONTHS = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  if (val instanceof Date && !isNaN(val.getTime())) {
    const shifted = new Date(val.getTime() + 12 * 60 * 60 * 1000);
    return MONTHS[shifted.getUTCMonth()] + ' ' + shifted.getUTCFullYear();
  }
  const str = String(val || '').trim();
  if (!str) return 'Putaran 1';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:/.test(str)) {
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      const shifted = new Date(parsed.getTime() + 12 * 60 * 60 * 1000);
      return MONTHS[shifted.getUTCMonth()] + ' ' + shifted.getUTCFullYear();
    }
  }
  return str;
}

function normalizeReadCell_(val, colName) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    if (colName === 'periodLabel') {
      return normalizeArisanPeriodLabel_(val);
    }
    if (colName && DATE_ONLY_COLS_[colName]) {
      const shifted = new Date(val.getTime() + 12 * 60 * 60 * 1000);
      return shifted.toISOString().slice(0, 10);
    }
    if (colName === 'checkInTime') {
      const hh = String(val.getHours()).padStart(2, '0');
      const mm = String(val.getMinutes()).padStart(2, '0');
      return hh + ':' + mm;
    }
    return val.toISOString();
  }
  if (val === null || val === undefined) return '';
  if (colName === 'periodLabel') {
    return normalizeArisanPeriodLabel_(val);
  }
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
      const v = normalizeReadCell_(rowArr[c], activeHeaders[c]);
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
  headers.forEach(function (h, idx) {
    if (PLAIN_TEXT_COLS_[h]) {
      sheet.getRange(2, idx + 1, rows.length, 1).setNumberFormat('@');
    }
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
      existing[h] = normalizeReadCell_(cur[idx], h);
    });
  }
  const merged = {};
  headers.forEach(function (h) {
    merged[h] = Object.prototype.hasOwnProperty.call(rowObj, h) ? rowObj[h] : existing[h];
  });
  const values = headers.map(function (h) {
    return sanitizeCellValue_(merged[h]);
  });
  const writeRow = targetRow !== -1 ? targetRow : Math.max(2, lastRow + 1);
  headers.forEach(function (h, idx) {
    if (PLAIN_TEXT_COLS_[h]) {
      sheet.getRange(writeRow, idx + 1).setNumberFormat('@');
    }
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

function saveFileChunks_(ss, ownerId, dataUrl) {
  const safeOwnerId = String(ownerId || '').trim();
  if (!safeOwnerId || !dataUrl) return 0;
  const raw = String(dataUrl);
  const rows = readTabObjects_(ss, 'FileChunks').filter(function (r) {
    return String(r.ownerId || '').trim() !== safeOwnerId;
  });
  const now = nowIso_();
  let chunkIndex = 0;
  for (let pos = 0; pos < raw.length; pos += FILE_CHUNK_LEN) {
    rows.push({
      id: safeOwnerId + '_' + chunkIndex,
      ownerId: safeOwnerId,
      chunkIndex: chunkIndex,
      data: 'C:' + raw.slice(pos, pos + FILE_CHUNK_LEN),
      updatedAt: now,
    });
    chunkIndex += 1;
  }
  writeTabObjects_(ss, 'FileChunks', rows);
  return chunkIndex;
}

function readFileChunks_(ss, ownerId) {
  const safeOwnerId = String(ownerId || '').trim();
  if (!safeOwnerId) return '';
  const chunks = readTabObjects_(ss, 'FileChunks')
    .filter(function (r) {
      return String(r.ownerId || '').trim() === safeOwnerId;
    })
    .sort(function (a, b) {
      return (Number(a.chunkIndex) || 0) - (Number(b.chunkIndex) || 0);
    });
  if (chunks.length === 0) return '';
  return chunks
    .map(function (c) {
      const part = String(c.data || '');
      return part.indexOf('C:') === 0 ? part.slice(2) : part;
    })
    .join('');
}

function deleteFileChunks_(ss, ownerId) {
  const safeOwnerId = String(ownerId || '').trim();
  if (!safeOwnerId) return false;
  const existing = readTabObjects_(ss, 'FileChunks');
  const kept = existing.filter(function (r) {
    return String(r.ownerId || '').trim() !== safeOwnerId;
  });
  if (kept.length === existing.length) return false;
  writeTabObjects_(ss, 'FileChunks', kept);
  return true;
}

function parseLpjkGoogleLink_(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url || url.indexOf('https://') !== 0) return null;
  let m = url.match(/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/);
  if (m && m[1]) {
    const gidMatch = url.match(/[?#&]gid=(\d+)/);
    const gidParam = gidMatch && gidMatch[1] ? '?gid=' + gidMatch[1] : '';
    const gidAmp = gidMatch && gidMatch[1] ? '&gid=' + gidMatch[1] : '';
    return {
      docKind: 'sheets',
      externalUrl: 'https://docs.google.com/spreadsheets/d/' + m[1] + '/edit' + gidParam,
      embedUrl: 'https://docs.google.com/spreadsheets/d/' + m[1] + '/preview' + gidParam,
      downloadUrl: 'https://docs.google.com/spreadsheets/d/' + m[1] + '/export?format=pdf' + gidAmp,
      driveFileId: m[1],
      defaultFileName: 'LPJK-Sheets-' + m[1].slice(0, 8) + '.pdf',
    };
  }
  m = url.match(/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/);
  if (m && m[1]) {
    return {
      docKind: 'docs',
      externalUrl: 'https://docs.google.com/document/d/' + m[1] + '/view',
      embedUrl: 'https://docs.google.com/document/d/' + m[1] + '/preview',
      downloadUrl: 'https://docs.google.com/document/d/' + m[1] + '/export?format=pdf',
      driveFileId: m[1],
      defaultFileName: 'LPJK-Docs-' + m[1].slice(0, 8) + '.pdf',
    };
  }
  m = url.match(/docs\.google\.com\/presentation\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/);
  if (m && m[1]) {
    return {
      docKind: 'slides',
      externalUrl: 'https://docs.google.com/presentation/d/' + m[1] + '/edit',
      embedUrl: 'https://docs.google.com/presentation/d/' + m[1] + '/preview',
      downloadUrl: 'https://docs.google.com/presentation/d/' + m[1] + '/export/pdf',
      driveFileId: m[1],
      defaultFileName: 'LPJK-Slides-' + m[1].slice(0, 8) + '.pdf',
    };
  }
  m = url.match(/drive\.google\.com\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/) || url.match(/drive\.google\.com\/open\?(?:.*&)?id=([A-Za-z0-9_-]{10,})/);
  if (m && m[1]) {
    return {
      docKind: 'drive',
      externalUrl: 'https://drive.google.com/file/d/' + m[1] + '/view',
      embedUrl: 'https://drive.google.com/file/d/' + m[1] + '/preview',
      downloadUrl: 'https://drive.google.com/uc?export=download&id=' + m[1],
      driveFileId: m[1],
      defaultFileName: 'LPJK-' + m[1].slice(0, 8) + '.pdf',
    };
  }
  return {
    docKind: 'link',
    externalUrl: url,
    embedUrl: '',
    downloadUrl: url,
    driveFileId: '',
    defaultFileName: 'LPJK-Dokumen.pdf',
  };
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
  const prevRaw = Number(getConfigValue_(ss, 'syncVersion') || '0');
  const nowMs = Date.now();
  const nextNum = Number.isFinite(prevRaw) && prevRaw >= nowMs ? prevRaw + 1 : nowMs;
  const next = String(nextNum);
  const ts = nowIso_();
  setConfigValue_(ss, 'syncVersion', next, updatedBy || 'system');
  setConfigValue_(ss, 'updatedAt', ts, updatedBy || 'system');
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

function unsealMobileGooglePacketDetailed_(token) {
  const clean = String(token || '').trim();
  const dot = clean.lastIndexOf('.');
  if (dot <= 0) return { data: null, reason: 'format' };
  const b64 = clean.slice(0, dot);
  const sig = clean.slice(dot + 1);
  const expected = hmacSha256Hex_(getMobileGoogleSecret_(), b64);
  if (!constantTimeEquals_(sig, expected)) return { data: null, reason: 'sig' };
  try {
    const stdB64 = b64.replace(/-/g, '+').replace(/_/g, '/');
    const pad = stdB64 + '='.repeat((4 - (stdB64.length % 4)) % 4);
    const raw = Utilities.newBlob(Utilities.base64Decode(pad)).getDataAsString('UTF-8');
    const parsed = JSON.parse(raw || '{}');
    if (!parsed || typeof parsed !== 'object') {
      return { data: null, reason: 'payload' };
    }
    if (parsed.v !== 1 && parsed.v !== 2) {
      return { data: null, reason: 'version' };
    }
    if (
      typeof parsed.sid !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number' ||
      (!parsed.googleIdToken && !parsed.googleAccessToken)
    ) {
      return { data: null, reason: 'fields' };
    }
    return { data: parsed, reason: 'ok' };
  } catch (err) {
    return { data: null, reason: 'decode' };
  }
}

function unsealMobileGooglePacket_(token) {
  return unsealMobileGooglePacketDetailed_(token).data;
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

// ---------------------------------------------------------------------------
// Utilitas Data Anggota, WhatsApp OTP & Token Reset Password
// ---------------------------------------------------------------------------

const WA_OTP_TTL_MS = 5 * 60 * 1000; // 5 menit
const WA_OTP_COOLDOWN_MS = 60 * 1000; // 60 detik
const WA_OTP_MAX_ATTEMPTS = 5;
const WA_RESET_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 menit

function normalizeNameKey_(value) {
  return String(value || '')
    .trim()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[.,\-_'`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function stripNameHonorifics_(value) {
  return normalizeNameKey_(value).replace(
    /^(?:(?:kh|ustadz|ustadzah|ust|habib|hb|kyai|h|hj|bpk|bapak|ibu|sdr|sdri)\s+)+/i,
    ''
  );
}

function matchesNameLoose_(a, b) {
  const ka = normalizeNameKey_(a);
  const kb = normalizeNameKey_(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const sa = stripNameHonorifics_(a);
  const sb = stripNameHonorifics_(b);
  return sa.length >= 3 && sb.length >= 3 && sa === sb;
}

function isPlaceholderMemberEmail_(email) {
  const norm = String(email || '').trim().toLowerCase();
  return !norm || norm === '-' || norm.indexOf('@') === -1 || norm.endsWith('@hijratulfata.org');
}

function normalizeIndonesianWhatsApp_(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  let normalized = digits;
  if (normalized.indexOf('620') === 0) {
    normalized = '62' + normalized.slice(3);
  } else if (normalized.indexOf('0') === 0) {
    normalized = '62' + normalized.slice(1);
  } else if (normalized.indexOf('8') === 0) {
    normalized = '62' + normalized;
  }
  if (!/^62\d{8,13}$/.test(normalized)) return '';
  return normalized;
}

function maskWhatsAppNumber_(normalizedPhone) {
  const clean = String(normalizedPhone || '').trim();
  if (clean.length < 7) return clean;
  const start = clean.slice(0, 5);
  const end = clean.slice(-3);
  const stars = '*'.repeat(Math.max(3, clean.length - 8));
  return start + stars + end;
}

function getOtpSigningSecret_() {
  const custom = String(getProps_().getProperty('OTP_SIGNING_SECRET') || '').trim();
  return custom || getMobileGoogleSecret_();
}

function signOtpPayload_(payloadObj) {
  const jsonStr = JSON.stringify(payloadObj);
  const b64 = Utilities.base64EncodeWebSafe(Utilities.newBlob(jsonStr).getBytes()).replace(/=+$/g, '');
  const sig = hmacSha256Hex_(getOtpSigningSecret_(), 'otp:' + b64);
  return b64 + '.' + sig;
}

function verifyOtpPayload_(token) {
  const clean = String(token || '').trim();
  const dot = clean.lastIndexOf('.');
  if (dot <= 0) return null;
  const b64 = clean.slice(0, dot);
  const sig = clean.slice(dot + 1);
  const expected = hmacSha256Hex_(getOtpSigningSecret_(), 'otp:' + b64);
  if (!constantTimeEquals_(sig, expected)) return null;
  try {
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = Utilities.newBlob(Utilities.base64Decode(pad)).getDataAsString('UTF-8');
    return JSON.parse(raw || '{}');
  } catch (err) {
    return null;
  }
}

function findMemberInDataAnggota_(ss, opts) {
  const members = readTabObjects_(ss, 'Anggota');
  if (!members || members.length === 0) return null;

  const targetId = String((opts && opts.memberId) || '').trim();
  const targetEmail = String((opts && opts.email) || '').trim().toLowerCase();
  const targetName = String((opts && opts.name) || '').trim();
  const targetNia = String((opts && opts.nia) || '').trim().toLowerCase();
  const targetPhone = normalizeIndonesianWhatsApp_(opts && opts.phone);

  if (targetId) {
    const byId = members.find(function (m) {
      return String(m.id || '').trim() === targetId;
    });
    if (byId) return byId;
  }
  if (targetEmail && targetEmail.indexOf('@') !== -1) {
    const byEmail = members.find(function (m) {
      return String(m.email || '').trim().toLowerCase() === targetEmail;
    });
    if (byEmail) return byEmail;
  }
  if (targetNia) {
    const byNia = members.find(function (m) {
      return String(m.nia || '').trim().toLowerCase() === targetNia;
    });
    if (byNia) return byNia;
  }
  if (targetPhone) {
    const byPhone = members.find(function (m) {
      return normalizeIndonesianWhatsApp_(m.phone) === targetPhone;
    });
    if (byPhone) return byPhone;
  }
  if (targetName) {
    const exactName = targetName.toLowerCase();
    const byExact = members.find(function (m) {
      return String(m.name || '').trim().toLowerCase() === exactName;
    });
    if (byExact) return byExact;

    const byLoose = members.find(function (m) {
      return matchesNameLoose_(m.name, targetName);
    });
    if (byLoose) return byLoose;
  }
  return null;
}

function findAccountForMember_(ss, memberRow, rawIdentifier, altEmail) {
  const accounts = readTabObjects_(ss, 'AkunTerdaftar');
  if (!accounts || accounts.length === 0) return null;

  const memberId = memberRow ? String(memberRow.id || '').trim() : '';
  const memberEmail = memberRow ? String(memberRow.email || '').trim().toLowerCase() : '';
  const memberName = memberRow ? String(memberRow.name || '').trim() : '';
  const cleanId = String(rawIdentifier || '').trim();
  const cleanIdLower = cleanId.toLowerCase();
  const cleanAltEmail = String(altEmail || '').trim().toLowerCase();

  // Prioritas 1: memberId cocok
  if (memberId) {
    const byMemberId = accounts.find(function (a) {
      return String(a.memberId || '').trim() === memberId;
    });
    if (byMemberId) return byMemberId;
  }
  // Prioritas 2: email Data Anggota cocok
  if (memberEmail && memberEmail.indexOf('@') !== -1) {
    const byMemberEmail = accounts.find(function (a) {
      return String(a.email || '').trim().toLowerCase() === memberEmail;
    });
    if (byMemberEmail) return byMemberEmail;
  }
  // Prioritas 3: email alternatif / input cocok
  if (cleanAltEmail && cleanAltEmail.indexOf('@') !== -1) {
    const byAltEmail = accounts.find(function (a) {
      return String(a.email || '').trim().toLowerCase() === cleanAltEmail;
    });
    if (byAltEmail) return byAltEmail;
  }
  if (cleanIdLower && cleanIdLower.indexOf('@') !== -1) {
    const byInputEmail = accounts.find(function (a) {
      return String(a.email || '').trim().toLowerCase() === cleanIdLower;
    });
    if (byInputEmail) return byInputEmail;
  }
  // Prioritas 4: nama Data Anggota atau nama input cocok (longgar)
  if (memberName) {
    const byMemberName = accounts.find(function (a) {
      return matchesNameLoose_(a.memberName, memberName);
    });
    if (byMemberName) return byMemberName;
  }
  if (cleanId) {
    const byInputName = accounts.find(function (a) {
      return matchesNameLoose_(a.memberName, cleanId);
    });
    if (byInputName) return byInputName;
  }
  return null;
}

function backfillMemberDataAnggota_(ss, memberRow, updates) {
  if (!memberRow || !memberRow.id) return memberRow;
  const patch = {};
  let changed = false;
  if (
    updates.email &&
    updates.email.indexOf('@') !== -1 &&
    !updates.email.endsWith('@hijratulfata.org') &&
    isPlaceholderMemberEmail_(memberRow.email)
  ) {
    patch.email = updates.email;
    changed = true;
  }
  if (updates.phone && (!memberRow.phone || String(memberRow.phone).trim() === '-' || String(memberRow.phone).trim() === '')) {
    patch.phone = updates.phone;
    changed = true;
  }
  if (!changed) return memberRow;
  patch.id = memberRow.id;
  patch.updatedAt = nowIso_();
  return upsertTabRow_(ss, 'Anggota', 'id', patch);
}

function syncAccountRowFromMember_(ss, accountRow, memberRow, fallbackEmail) {
  if (!accountRow && !memberRow) return accountRow;
  const desiredEmail =
    (memberRow && !isPlaceholderMemberEmail_(memberRow.email)
      ? String(memberRow.email).trim().toLowerCase()
      : '') ||
    (accountRow ? String(accountRow.email || '').trim().toLowerCase() : '') ||
    String(fallbackEmail || '').trim().toLowerCase();
  if (!desiredEmail || !accountRow) return accountRow;

  const currentEmail = String(accountRow.email || '').trim().toLowerCase();
  const desiredName = (memberRow && String(memberRow.name || '').trim()) || String(accountRow.memberName || '');
  const desiredMemberId = (memberRow && String(memberRow.id || '').trim()) || String(accountRow.memberId || '');
  const desiredPhone = (memberRow && String(memberRow.phone || '').trim() && String(memberRow.phone).trim() !== '-'
    ? String(memberRow.phone).trim()
    : '') || String(accountRow.phone || '');
  const desiredPosition = (memberRow && String(memberRow.position || '').trim()) || String(accountRow.position || '');
  const desiredDivision = (memberRow && String(memberRow.division || '').trim()) || String(accountRow.division || '');

  const needsUpdate =
    desiredEmail !== currentEmail ||
    desiredName !== String(accountRow.memberName || '') ||
    desiredMemberId !== String(accountRow.memberId || '') ||
    (desiredPhone && desiredPhone !== String(accountRow.phone || '')) ||
    (desiredPosition && desiredPosition !== String(accountRow.position || '')) ||
    (desiredDivision && desiredDivision !== String(accountRow.division || ''));

  if (!needsUpdate) return accountRow;

  const oldHash = String(accountRow.emailHash || '');
  const newHash = sha256Hex_(desiredEmail);
  if (desiredEmail !== currentEmail && oldHash && oldHash !== newHash) {
    deleteTabRow_(ss, 'AkunTerdaftar', 'emailHash', oldHash);
  }
  const updatedRow = Object.assign({}, accountRow, {
    emailHash: newHash,
    email: desiredEmail,
    memberName: desiredName,
    memberId: desiredMemberId,
    phone: desiredPhone,
    position: desiredPosition,
    division: desiredDivision,
    updatedAt: nowIso_(),
  });
  return upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', updatedRow);
}

function isWhatsAppGatewayConfiguredGas_() {
  const props = getProps_();
  const fonnte = String(props.getProperty('FONNTE_TOKEN') || '').trim();
  const customUrl = String(props.getProperty('WHATSAPP_API_URL') || '').trim();
  return Boolean(fonnte || customUrl);
}

function sendWhatsAppOtpGas_(normalizedPhone, otpCode, memberName) {
  const props = getProps_();
  const message =
    'Kode OTP reset kata sandi SISMA Anda adalah *' + otpCode + '*.\n\n' +
    'Atas nama: ' + memberName + '\n' +
    'Berlaku selama 5 menit. Jangan bagikan kode ini kepada siapa pun.';

  const fonnteToken = String(props.getProperty('FONNTE_TOKEN') || '').trim();
  if (fonnteToken) {
    try {
      const response = UrlFetchApp.fetch('https://api.fonnte.com/send', {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: fonnteToken },
        payload: JSON.stringify({
          target: normalizedPhone,
          message: message,
          countryCode: '62',
        }),
        muteHttpExceptions: true,
      });
      const code = response.getResponseCode();
      let json = {};
      try {
        json = JSON.parse(response.getContentText() || '{}');
      } catch (e) {
        json = {};
      }
      if (code < 200 || code >= 300 || json.status === false) {
        return {
          ok: false,
          error: json.reason || 'Gateway WhatsApp menolak pengiriman pesan OTP.',
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: 'Gagal terhubung ke layanan WhatsApp OTP. Coba lagi beberapa saat.',
      };
    }
  }

  const customUrl = String(props.getProperty('WHATSAPP_API_URL') || '').trim();
  if (customUrl) {
    if (!/^https?:\/\//i.test(customUrl)) {
      return {
        ok: false,
        error: 'Konfigurasi WHATSAPP_API_URL di Properti Skrip Apps Script tidak valid.',
      };
    }
    const customToken = String(props.getProperty('WHATSAPP_API_TOKEN') || '').trim();
    const headers = {};
    if (customToken) {
      headers.Authorization = 'Bearer ' + customToken;
    }
    try {
      const response = UrlFetchApp.fetch(customUrl, {
        method: 'post',
        contentType: 'application/json',
        headers: headers,
        payload: JSON.stringify({
          target: normalizedPhone,
          phone: normalizedPhone,
          message: message,
        }),
        muteHttpExceptions: true,
      });
      const code = response.getResponseCode();
      if (code < 200 || code >= 300) {
        return {
          ok: false,
          error: 'Gateway WhatsApp gagal mengirim pesan OTP (HTTP ' + code + ').',
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: 'Gagal terhubung ke layanan WhatsApp OTP. Coba lagi beberapa saat.',
      };
    }
  }

  return {
    ok: false,
    notConfigured: true,
    error:
      'Layanan pengiriman OTP WhatsApp belum dikonfigurasi di Google Apps Script. Tambahkan Properti Skrip FONNTE_TOKEN atau WHATSAPP_API_URL di Setelan Proyek Apps Script.',
  };
}

function resolveForgotMemberAccount_(ss, username, email) {
  const inputUsername = String(username || '').trim();
  const inputEmail = String(email || '').trim().toLowerCase();
  const adminEmail = getAdminEmail_();

  if (!inputUsername || inputUsername.length > 120) {
    return { ok: false, status: 400, error: 'Username wajib diisi.', registeredPhones: [] };
  }
  if (!inputEmail || inputEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inputEmail)) {
    return { ok: false, status: 400, error: 'Format email tidak valid.', registeredPhones: [] };
  }

  const inputUserLower = inputUsername.toLowerCase();
  if (
    inputEmail === adminEmail ||
    inputEmail === 'shahrur234@gmail.com' ||
    inputEmail === 'admin@gmail.com' ||
    inputEmail === 'admin@hijratulfata.org' ||
    inputUserLower === 'admin' ||
    inputUserLower === 'administrator'
  ) {
    return {
      ok: false,
      status: 403,
      isAdminBlocked: true,
      error: 'Password akun administrator utama hanya dapat diubah melalui pengaturan Apps Script.',
      registeredPhones: [],
    };
  }

  const members = readTabObjects_(ss, 'Anggota');
  const accounts = readTabObjects_(ss, 'AkunTerdaftar');
  const participants = readTabObjects_(ss, 'ArisanPeserta');

  const matchedMember =
    findMemberInDataAnggota_(ss, { email: inputEmail, name: inputUsername, nia: inputUsername }) || null;

  const regByEmail = accounts.find(function (a) {
    return String(a.email || '').trim().toLowerCase() === inputEmail;
  });
  const regByName = accounts.find(function (a) {
    return (
      (matchedMember && matchedMember.id && String(a.memberId || '').trim() === String(matchedMember.id).trim()) ||
      matchesNameLoose_(a.memberName, inputUsername)
    );
  });

  const resolvedRecordName =
    (matchedMember && String(matchedMember.name || '').trim()) ||
    (regByEmail && String(regByEmail.memberName || '').trim()) ||
    (regByName && String(regByName.memberName || '').trim()) ||
    '';

  const memberEmail = matchedMember ? String(matchedMember.email || '').trim().toLowerCase() : '';
  const knownEmails = [];
  const addKnownEmail = function (em) {
    const clean = String(em || '').trim().toLowerCase();
    if (clean && !isPlaceholderMemberEmail_(clean) && knownEmails.indexOf(clean) === -1) {
      knownEmails.push(clean);
    }
  };
  addKnownEmail(memberEmail);
  if (regByName) addKnownEmail(regByName.email);

  const hasAnyIdentityRecord = Boolean(matchedMember || regByEmail);
  const emailOwnedByOtherName = Boolean(
    regByEmail &&
      regByEmail.memberName &&
      !matchesNameLoose_(regByEmail.memberName, inputUsername) &&
      inputUserLower !== inputEmail
  );
  const usernameMatches = Boolean(
    inputUserLower === inputEmail ||
      (matchedMember &&
        (matchesNameLoose_(matchedMember.name, inputUsername) ||
          String(matchedMember.nia || '').trim().toLowerCase() === inputUserLower)) ||
      (regByEmail && matchesNameLoose_(regByEmail.memberName, inputUsername))
  );

  // Kumpulkan nomor WhatsApp dengan prioritas #1 Data Anggota
  const phones = [];
  let primaryPhone = '';
  let primaryPhoneSource = 'data_anggota';

  const addPhoneCandidate = function (rawVal, source) {
    if (rawVal === null || rawVal === undefined) return;
    const trimmed = String(rawVal).trim();
    if (!trimmed || trimmed === '-') return;
    const norm = normalizeIndonesianWhatsApp_(trimmed);
    if (!norm) return;
    if (!primaryPhone) {
      primaryPhone = norm;
      primaryPhoneSource = source;
    }
    if (phones.indexOf(norm) === -1) {
      phones.push(norm);
    }
  };

  // 1. Data Anggota (tab Anggota)
  if (matchedMember) {
    addPhoneCandidate(matchedMember.phone, 'data_anggota');
  }
  const resolvedMemberIds = [];
  if (matchedMember && matchedMember.id) resolvedMemberIds.push(String(matchedMember.id).trim().toLowerCase());
  if (regByEmail && regByEmail.memberId) resolvedMemberIds.push(String(regByEmail.memberId).trim().toLowerCase());
  if (regByName && regByName.memberId) resolvedMemberIds.push(String(regByName.memberId).trim().toLowerCase());

  for (let i = 0; i < members.length; i++) {
    const rec = members[i];
    const rId = String(rec.id || '').trim().toLowerCase();
    const rEmail = String(rec.email || '').trim().toLowerCase();
    const rName = String(rec.name || '').trim();
    if (
      (rId && resolvedMemberIds.indexOf(rId) !== -1) ||
      (rEmail && (rEmail === inputEmail || knownEmails.indexOf(rEmail) !== -1)) ||
      (rName && matchesNameLoose_(rName, inputUsername))
    ) {
      addPhoneCandidate(rec.phone, 'data_anggota');
    }
  }

  // 2. Fallback: ArisanPeserta (tersinkron dari Data Anggota)
  for (let j = 0; j < participants.length; j++) {
    const p = participants[j];
    const pId = String(p.id || '').trim().toLowerCase();
    const pMemberId = pId.indexOf('ars-') === 0 ? pId.slice(4) : pId;
    const pName = String(p.memberName || '').trim();
    if (
      (pMemberId && resolvedMemberIds.indexOf(pMemberId) !== -1) ||
      (pName && matchesNameLoose_(pName, inputUsername))
    ) {
      addPhoneCandidate(p.phone, 'data_anggota');
    }
  }

  // 3. Fallback: AkunTerdaftar
  if (regByEmail) addPhoneCandidate(regByEmail.phone, 'akun');
  if (regByName) addPhoneCandidate(regByName.phone, 'akun');

  if (
    !hasAnyIdentityRecord ||
    emailOwnedByOtherName ||
    !usernameMatches ||
    (knownEmails.length > 0 && knownEmails.indexOf(inputEmail) === -1)
  ) {
    return {
      ok: false,
      status: 404,
      error: 'Data akun tidak ditemukan atau tidak cocok dengan Data Anggota. Periksa kembali Username dan Email Anda.',
      registeredPhones: [],
    };
  }

  return {
    ok: true,
    matchedMemberId:
      (matchedMember && String(matchedMember.id || '')) ||
      (regByEmail && String(regByEmail.memberId || '')) ||
      (regByName && String(regByName.memberId || '')) ||
      '',
    resolvedEmail: knownEmails.indexOf(inputEmail) !== -1 ? inputEmail : memberEmail || inputEmail,
    resolvedName: resolvedRecordName || inputUsername.toUpperCase(),
    primaryPhone: primaryPhone,
    primaryPhoneSource: primaryPhoneSource,
    registeredPhones: phones,
  };
}

function cleanupOtpResetTab_(ss) {
  const rows = readTabObjects_(ss, 'OtpReset');
  if (!rows || rows.length === 0) return;
  const cutoff = Date.now() - 20 * 60 * 1000;
  const kept = rows.filter(function (r) {
    const exp = Number(r.expiresAt || 0);
    const cool = Number(r.cooldownUntil || 0);
    const latest = Math.max(isFinite(exp) ? exp : 0, isFinite(cool) ? cool : 0);
    return latest > cutoff;
  });
  if (kept.length !== rows.length) {
    writeTabObjects_(ss, 'OtpReset', kept);
  }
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

function verifyGoogleIdTokenDetailed_(idToken, firebaseApiKey, fallbackOAuthIdToken, fallbackAccessToken) {
  const clean = String(idToken || '').trim();
  const cleanOAuthId = String(fallbackOAuthIdToken || '').trim();
  const cleanAccess = String(fallbackAccessToken || '').trim();
  let lastReason = 'empty_token';

  const props = getProps_();
  const propProjectId = String(props.getProperty('FIREBASE_PROJECT_ID') || props.getProperty('FCM_PROJECT_ID') || '').trim();
  const allowedProjects = ['gen-lang-client-0718539324'];
  if (propProjectId && allowedProjects.indexOf(propProjectId) === -1) {
    allowedProjects.push(propProjectId);
  }
  const propApiKey = String(props.getProperty('FIREBASE_WEB_API_KEY') || '').trim();
  const clientApiKey = String(firebaseApiKey || '').trim();
  const apiKeysToTry = [];
  if (propApiKey) apiKeysToTry.push(propApiKey);
  if (clientApiKey && apiKeysToTry.indexOf(clientApiKey) === -1) apiKeysToTry.push(clientApiKey);

  // 1. Verifikasi Firebase ID Token melalui Identity Toolkit accounts:lookup
  if (clean) {
    const claims = decodeJwtPayloadUnsafe_(clean);
    if (!claims) {
      lastReason = 'bad_jwt';
    } else if (Number(claims.exp || 0) * 1000 <= Date.now()) {
      lastReason = 'expired';
    } else {
      const audStr = String(claims.aud || '').trim();
      const issStr = String(claims.iss || '').trim();
      const isFirebaseJwt =
        allowedProjects.indexOf(audStr) !== -1 &&
        issStr === 'https://securetoken.google.com/' + audStr;
      if (isFirebaseJwt) {
        if (apiKeysToTry.length === 0) {
          lastReason = 'missing_api_key';
        } else {
          for (let k = 0; k < apiKeysToTry.length; k++) {
            try {
              const fbRes = UrlFetchApp.fetch(
                'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' +
                  encodeURIComponent(apiKeysToTry[k]),
                {
                  method: 'post',
                  contentType: 'application/json',
                  payload: JSON.stringify({ idToken: clean }),
                  muteHttpExceptions: true,
                }
              );
              const statusCode = fbRes.getResponseCode();
              if (statusCode === 200) {
                const fbData = JSON.parse(fbRes.getContentText() || '{}');
                const user = fbData && Array.isArray(fbData.users) ? fbData.users[0] : null;
                if (user && user.email) {
                  if (user.emailVerified === false) {
                    lastReason = 'email_unverified';
                  } else {
                    return {
                      user: {
                        uid: String(user.localId || claims.user_id || claims.sub || ''),
                        email: String(user.email || '').trim().toLowerCase(),
                        name: String(user.displayName || user.email.split('@')[0]),
                        picture: String(user.photoUrl || ''),
                        emailVerified: true,
                      },
                      reason: 'ok',
                    };
                  }
                } else {
                  lastReason = 'fb_no_user';
                }
              } else {
                var fbErrMsg = '';
                try {
                  var fbErrData = JSON.parse(fbRes.getContentText() || '{}');
                  if (fbErrData && fbErrData.error && fbErrData.error.message) {
                    fbErrMsg = String(fbErrData.error.message).replace(/[^A-Za-z0-9_:-]/g, '').slice(0, 48);
                  }
                } catch (parseErr) {}
                lastReason = 'fb_http_' + statusCode + (fbErrMsg ? '_' + fbErrMsg : '');
              }
            } catch (err) {
              lastReason = 'fb_fetch_err';
            }
          }
        }
      } else {
        // Coba verifikasi sebagai Google OAuth ID Token standar
        try {
          const res = UrlFetchApp.fetch(
            'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(clean),
            { method: 'get', muteHttpExceptions: true }
          );
          if (res.getResponseCode() === 200) {
            const data = JSON.parse(res.getContentText() || '{}');
            if (data.email && String(data.email_verified) === 'true') {
              return {
                user: {
                  uid: String(data.sub || ''),
                  email: String(data.email || '').trim().toLowerCase(),
                  name: String(data.name || data.email.split('@')[0]),
                  picture: String(data.picture || ''),
                  emailVerified: true,
                },
                reason: 'ok',
              };
            }
            lastReason = 'tokeninfo_unverified';
          } else {
            var safeAud = audStr.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 36);
            lastReason = 'aud_' + safeAud + '_ti_' + res.getResponseCode();
          }
        } catch (err) {
          lastReason = 'tokeninfo_err';
        }
      }
    }
  }

  // 2. Fallback: Google OAuth ID Token dari GoogleAuthProvider.credentialFromResult
  if (cleanOAuthId) {
    try {
      const oauthRes = UrlFetchApp.fetch(
        'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cleanOAuthId),
        { method: 'get', muteHttpExceptions: true }
      );
      if (oauthRes.getResponseCode() === 200) {
        const data = JSON.parse(oauthRes.getContentText() || '{}');
        if (data.email && String(data.email_verified) === 'true') {
          return {
            user: {
              uid: String(data.sub || ''),
              email: String(data.email || '').trim().toLowerCase(),
              name: String(data.name || data.email.split('@')[0]),
              picture: String(data.picture || ''),
              emailVerified: true,
            },
            reason: 'ok',
          };
        }
      } else {
        lastReason = lastReason + '_oauth_' + oauthRes.getResponseCode();
      }
    } catch (err) {
      lastReason = lastReason + '_oauth_err';
    }
  }

  // 3. Fallback: Google OAuth Access Token melalui userinfo
  if (cleanAccess) {
    try {
      const uiRes = UrlFetchApp.fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        method: 'get',
        headers: { Authorization: 'Bearer ' + cleanAccess },
        muteHttpExceptions: true,
      });
      if (uiRes.getResponseCode() === 200) {
        const data = JSON.parse(uiRes.getContentText() || '{}');
        if (data.email && (data.email_verified === true || String(data.email_verified) === 'true')) {
          return {
            user: {
              uid: String(data.sub || ''),
              email: String(data.email || '').trim().toLowerCase(),
              name: String(data.name || data.email.split('@')[0]),
              picture: String(data.picture || ''),
              emailVerified: true,
            },
            reason: 'ok',
          };
        }
      } else {
        lastReason = lastReason + '_ui_' + uiRes.getResponseCode();
      }
    } catch (err) {
      lastReason = lastReason + '_ui_err';
    }
  }

  return { user: null, reason: lastReason };
}

function verifyGoogleIdToken_(idToken, firebaseApiKey) {
  return verifyGoogleIdTokenDetailed_(idToken, firebaseApiKey).user;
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
      periodLabel: normalizeArisanPeriodLabel_(am.periodLabel || 'Putaran 1'),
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
    const existingRows = readTabObjects_(ss, 'ProfilMajlis');
    const existing = existingRows[0] || {};
    const existingEmail = String(existing.email || '').trim().toLowerCase();
    const incomingEmail = String(state.profile.email || '').trim().toLowerCase();
    const isGenericIncoming =
      !incomingEmail ||
      incomingEmail === 'admin@gmail.com' ||
      incomingEmail === 'admin@hijratulfata.org';
    const isGenericExisting =
      !existingEmail ||
      existingEmail === 'admin@gmail.com' ||
      existingEmail === 'admin@hijratulfata.org';
    const sameAdminOwner =
      isGenericIncoming || isGenericExisting || incomingEmail === existingEmail;

    writeTabObjects_(ss, 'ProfilMajlis', [
      {
        id: 'main',
        organizationName: state.profile.organizationName || existing.organizationName || 'Majlis Hijratulfata',
        period: state.profile.period || existing.period || '2026 - 2027',
        adminName: sameAdminOwner
          ? state.profile.name || existing.adminName || 'Administrator'
          : existing.adminName || 'Administrator',
        adminRole: sameAdminOwner
          ? state.profile.role || existing.adminRole || 'Administrator'
          : existing.adminRole || 'Administrator',
        email: sameAdminOwner
          ? state.profile.email || existing.email || getAdminEmail_()
          : existing.email || getAdminEmail_(),
        avatarUrl: sameAdminOwner
          ? state.profile.avatarUrl !== undefined
            ? state.profile.avatarUrl
            : existing.avatarUrl || ''
          : existing.avatarUrl || '',
        letterLogoDataUrl:
          state.profile.letterLogoDataUrl !== undefined
            ? state.profile.letterLogoDataUrl
            : existing.letterLogoDataUrl || '',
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
      const parsedVer = Number(version);
      const versionNum = Number.isFinite(parsedVer) && parsedVer >= 0 ? parsedVer : 0;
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
      const validCats = {
        sk_kepala_majlis: 'SK_KEPALA_MAJLIS',
        sk_kepengurusan: 'SK_MAIN',
        legalitas_organisasi: 'SK_LEGALITAS',
        sk_kepanitiaan: 'SK_KEPANITIAAN',
      };
      const reqCat = String(params.category || '').trim();
      const reqId = String(params.id || '').trim();
      const rows = readTabObjects_(ss, 'SKPengurus');

      if (reqCat === 'berita_acara' && reqId) {
        const matchedBa = rows.find(function (rawSk) {
          return (
            rawSk &&
            String(rawSk.category || '').trim() === 'berita_acara' &&
            String(rawSk.id || '').trim() === reqId
          );
        });
        if (!matchedBa) {
          return jsonResponse_({ ok: false, notFound: true, error: 'Dokumen Berita Acara tidak ditemukan.' });
        }
        const rawBaData = String(matchedBa.dataUrl || '').trim();
        const fullBaData =
          rawBaData.indexOf('CHUNK:') === 0
            ? readFileChunks_(ss, rawBaData.slice(6) || 'BA_' + reqId)
            : rawBaData;
        return jsonResponse_({
          ok: true,
          sk: Object.assign({}, matchedBa, {
            category: 'berita_acara',
            fileSize: Number(matchedBa.fileSize) || 0,
            dataUrl: fullBaData,
            uploadedAt: String(matchedBa.uploadedAt || matchedBa.updatedAt || ''),
          }),
        });
      }

      const items = {
        sk_kepala_majlis: null,
        sk_kepengurusan: null,
        legalitas_organisasi: null,
        sk_kepanitiaan: null,
      };
      const beritaAcaraItems = [];
      rows.forEach(function (rawSk) {
        if (!rawSk || (!rawSk.id && !rawSk.dataUrl && !rawSk.title)) return;
        const rawCat = String(rawSk.category || '').trim();
        if (rawCat === 'berita_acara') {
          const rawBaData = String(rawSk.dataUrl || '').trim();
          const isChunked = rawBaData.indexOf('CHUNK:') === 0;
          beritaAcaraItems.push(
            Object.assign({}, rawSk, {
              category: 'berita_acara',
              fileSize: Number(rawSk.fileSize) || 0,
              dataUrl: isChunked ? '' : rawBaData,
              hasFile: Boolean(rawBaData),
              uploadedAt: String(rawSk.uploadedAt || rawSk.updatedAt || ''),
            })
          );
          return;
        }
        const catKey = validCats[rawCat] ? rawCat : 'sk_kepengurusan';
        const rawData = String(rawSk.dataUrl || '').trim();
        const fullDataUrl =
          rawData.indexOf('CHUNK:') === 0
            ? readFileChunks_(ss, rawData.slice(6) || validCats[catKey])
            : rawData;
        items[catKey] = Object.assign({}, rawSk, {
          category: catKey,
          fileSize: Number(rawSk.fileSize) || 0,
          dataUrl: fullDataUrl,
          uploadedAt: String(rawSk.uploadedAt || rawSk.updatedAt || ''),
        });
      });
      beritaAcaraItems.sort(function (a, b) {
        return (Date.parse(b.uploadedAt) || 0) - (Date.parse(a.uploadedAt) || 0);
      });
      const selectedSk = reqCat && validCats[reqCat] ? items[reqCat] : items.sk_kepengurusan;
      return jsonResponse_({
        ok: true,
        sk: selectedSk || null,
        items: items,
        beritaAcaraItems: beritaAcaraItems,
      });
    }

    if (action === 'lpjk') {
      const items = readTabObjects_(ss, 'DokumenLPJK').map(function (r) {
        const copy = Object.assign({}, r, {
          fileSize: Number(r.fileSize) || 0,
          hasFile: Boolean(r.dataUrl && String(r.dataUrl).trim()),
        });
        delete copy.dataUrl;
        return copy;
      });
      items.sort(function (a, b) {
        return (Date.parse(b.uploadedAt) || 0) - (Date.parse(a.uploadedAt) || 0);
      });
      return jsonResponse_({ ok: true, items: items });
    }

    if (action === 'lpjk_file') {
      const id = String(params.id || '').trim();
      if (!id) {
        return jsonResponse_({ ok: false, notFound: true, error: 'ID dokumen LPJK tidak valid.' });
      }
      const rows = readTabObjects_(ss, 'DokumenLPJK');
      let target = null;
      for (let i = 0; i < rows.length; i++) {
        if (String(rows[i].id || '').trim() === id) {
          target = rows[i];
          break;
        }
      }
      if (!target) {
        return jsonResponse_({ ok: false, notFound: true, error: 'Dokumen LPJK tidak ditemukan.' });
      }
      const rawData = String(target.dataUrl || '').trim();
      const dataUrl = rawData.indexOf('CHUNK:') === 0
        ? readFileChunks_(ss, rawData.slice(6) || id)
        : rawData;
      if (!dataUrl) {
        return jsonResponse_({ ok: false, notFound: true, error: 'File PDF LPJK tidak ditemukan.' });
      }
      return jsonResponse_({
        ok: true,
        id: id,
        fileName: String(target.fileName || (target.title || 'LPJK-Dokumen') + '.pdf'),
        mimeType: String(target.mimeType || 'application/pdf'),
        dataUrl: dataUrl,
      });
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

    // --- 2. Registrasi & Autentikasi (Terhubung langsung dengan tab Anggota / Data Anggota) ---
    if (action === 'auth/register') {
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email || email.indexOf('@') === -1) {
        return jsonResponse_({ ok: false, error: 'Email aktif tidak valid.' });
      }
      const rawPassword = String(payload.password || '');
      if (rawPassword && rawPassword.trim().length < 4) {
        return jsonResponse_({ ok: false, error: 'Kata sandi minimal 4 karakter.' });
      }

      const rawName = String(payload.memberName || payload.name || '').trim();
      const rawMemberId = String(payload.memberId || payload.matchedMemberId || '').trim();
      const rawPhone = String(payload.phone || '').trim();

      // Cocokkan dulu ke Data Anggota (tab Anggota)
      const matchedMember = findMemberInDataAnggota_(ss, {
        memberId: rawMemberId,
        email: email,
        name: rawName,
      });

      const existing = readTabObjects_(ss, 'AkunTerdaftar');
      for (let i = 0; i < existing.length; i++) {
        if (String(existing[i].email || '').trim().toLowerCase() === email && existing[i].passwordHash) {
          return jsonResponse_({ ok: false, alreadyExists: true, error: 'Email sudah terdaftar.' });
        }
      }

      const syncedMember = matchedMember
        ? backfillMemberDataAnggota_(ss, matchedMember, {
            email: email,
            phone: rawPhone,
          })
        : null;

      const resolvedName =
        (syncedMember && String(syncedMember.name || '').trim()) || rawName || 'Anggota Majlis';
      const resolvedMemberId = (syncedMember && String(syncedMember.id || '').trim()) || rawMemberId;
      const resolvedPhone =
        rawPhone ||
        (syncedMember && String(syncedMember.phone || '').trim() !== '-' ? String(syncedMember.phone || '').trim() : '');
      const resolvedPosition =
        (syncedMember && String(syncedMember.position || '').trim()) ||
        String(payload.position || 'Anggota Majlis');
      const resolvedDivision =
        (syncedMember && String(syncedMember.division || '').trim()) ||
        String(payload.division || 'Umum');

      const emailHash = sha256Hex_(email);
      const salt = Utilities.getUuid();
      const cleanPass = rawPassword.trim();
      const passwordHash = cleanPass ? sha256Hex_(salt + ':' + cleanPass) : '';
      const row = {
        id: 'USR-' + Date.now(),
        emailHash: emailHash,
        email: email,
        memberName: resolvedName.slice(0, 120),
        memberId: resolvedMemberId.slice(0, 120),
        phone: resolvedPhone.slice(0, 40),
        position: resolvedPosition.slice(0, 120),
        division: resolvedDivision.slice(0, 120),
        registeredBy: payload.registeredBy === 'admin' ? 'admin' : 'self_register',
        passwordSalt: cleanPass ? salt : '',
        passwordHash: passwordHash,
        googleUid: String(payload.googleUid || '').slice(0, 128),
        avatarUrl: String(payload.avatarUrl || '').slice(0, 500),
        updatedAt: nowIso_(),
      };
      upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', row);
      bumpSyncVersion_(ss, email);

      const perms = isAdminOrManagerEmail_(ss, email);
      const sess = createSession_(ss, {
        email: email,
        uid: row.googleUid || row.id,
        name: row.memberName,
        role: perms.role || row.position,
        isManager: perms.isManager,
      });

      return jsonResponse_({
        ok: true,
        account: publicAccountRow_(row),
        email: email,
        memberName: row.memberName,
        position: row.position,
        division: row.division,
        token: sess.token,
        member: syncedMember || undefined,
      });
    }

    if (action === 'auth/login') {
      const primaryInput = String(payload.email || payload.username || '').trim();
      const altInput = String(payload.rawIdentifier || '').trim();
      const rawIdentifier = primaryInput.toLowerCase();
      const password = String(payload.password || '');
      if (!rawIdentifier || !password) {
        return jsonResponse_({ ok: false, error: 'Username/email dan kata sandi wajib diisi.' });
      }

      const adminEmail = getAdminEmail_();
      const isAdminAlias =
        rawIdentifier === 'admin' ||
        rawIdentifier === 'administrator' ||
        rawIdentifier === 'admin@gmail.com' ||
        rawIdentifier === 'admin@hijratulfata.org' ||
        rawIdentifier === adminEmail ||
        altInput.toLowerCase() === 'admin' ||
        altInput.toLowerCase() === 'administrator' ||
        altInput.toLowerCase() === 'admin@gmail.com';
      const identifier = isAdminAlias ? adminEmail : rawIdentifier;

      // 1. Prioritaskan pencarian di Menu Data Anggota (tab Anggota) berdasarkan email, NIA, nama, atau nomor WA
      let matchedMember = null;
      if (!isAdminAlias) {
        matchedMember =
          findMemberInDataAnggota_(ss, {
            email: primaryInput.indexOf('@') !== -1 ? primaryInput : altInput.indexOf('@') !== -1 ? altInput : '',
            nia: altInput || primaryInput,
            name: altInput || primaryInput,
            phone: altInput || primaryInput,
          }) ||
          (altInput && altInput !== primaryInput
            ? findMemberInDataAnggota_(ss, {
                email: primaryInput.indexOf('@') !== -1 ? primaryInput : '',
                nia: primaryInput,
                name: primaryInput,
                phone: primaryInput,
              })
            : null);
      }

      // 2. Cocokkan akun kredensial di AkunTerdaftar (via memberId, email Data Anggota, input, atau nama)
      let found = isAdminAlias
        ? readTabObjects_(ss, 'AkunTerdaftar').find(function (a) {
            return String(a.email || '').trim().toLowerCase() === adminEmail;
          }) || null
        : findAccountForMember_(ss, matchedMember, altInput || primaryInput, identifier);

      if (!matchedMember && found) {
        matchedMember = findMemberInDataAnggota_(ss, {
          memberId: found.memberId,
          email: found.email,
          name: found.memberName,
        });
      }

      if (isAdminAlias) {
        if (!verifyAdminPasscode_(password, found)) {
          return jsonResponse_({ ok: false, error: 'Username atau kata sandi administrator salah.' });
        }
        const sess = createSession_(ss, {
          email: adminEmail,
          uid: (found && found.googleUid) || 'admin',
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

      if ((!found || !found.passwordHash || !found.passwordSalt) && matchedMember) {
        const mEmail = !isPlaceholderMemberEmail_(matchedMember.email)
          ? String(matchedMember.email).trim().toLowerCase()
          : '';
        const mPhone =
          matchedMember.phone && String(matchedMember.phone).trim() !== '-'
            ? String(matchedMember.phone).trim()
            : '';
        return jsonResponse_({
          ok: false,
          code: 'REGISTRATION_REQUIRED',
          email: mEmail,
          memberName: String(matchedMember.name || ''),
          phone: mPhone,
          position: String(matchedMember.position || 'Anggota Majlis'),
          division: String(matchedMember.division || ''),
          matchedMemberId: String(matchedMember.id || ''),
          error:
            'Data anggota "' +
            String(matchedMember.name || '') +
            '" ditemukan di Data Anggota, namun belum memiliki kata sandi. Silakan Register / buat kata sandi lewat Lupa Password OTP atau Masuk dengan Google.',
        });
      }

      if (!found || !found.passwordHash || !found.passwordSalt) {
        return jsonResponse_({ ok: false, error: 'Username atau kata sandi salah.' });
      }
      const computed = sha256Hex_(String(found.passwordSalt) + ':' + password);
      if (!constantTimeEquals_(computed, String(found.passwordHash))) {
        return jsonResponse_({ ok: false, error: 'Username atau kata sandi salah.' });
      }

      // Sinkronkan identitas terbaru dari Data Anggota (email, nama, no WA, jabatan, divisi)
      const syncedAccount = syncAccountRowFromMember_(ss, found, matchedMember, found.email);
      const effectiveEmail = syncedAccount.email || found.email;
      const perms = isAdminOrManagerEmail_(ss, effectiveEmail);
      const resolvedName =
        (matchedMember && String(matchedMember.name || '').trim()) ||
        syncedAccount.memberName ||
        (perms.isAdmin ? 'Administrator' : effectiveEmail);
      const resolvedRole =
        perms.role && perms.role !== 'Anggota'
          ? perms.role
          : (matchedMember && String(matchedMember.position || '').trim()) ||
            syncedAccount.position ||
            'Anggota Majlis';

      const sess = createSession_(ss, {
        email: effectiveEmail,
        uid: syncedAccount.googleUid || syncedAccount.id,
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
        division: (matchedMember && String(matchedMember.division || '')) || syncedAccount.division || '',
        token: sess.token,
        user: {
          email: sess.email,
          name: sess.name,
          role: sess.role,
          isAdmin: perms.isAdmin,
          isManager: perms.isManager,
          memberId: String((matchedMember && matchedMember.id) || syncedAccount.memberId || ''),
        },
      });
    }

    if (action === 'auth/forgot-password/lookup-phone') {
      const resolution = resolveForgotMemberAccount_(ss, payload.username || payload.memberName, payload.email);
      if (!resolution.ok) {
        return jsonResponse_({
          ok: true,
          found: false,
          hasPhone: false,
          isAdminBlocked: Boolean(resolution.isAdminBlocked),
          message: resolution.isAdminBlocked ? resolution.error : undefined,
        });
      }
      if (!resolution.primaryPhone) {
        return jsonResponse_({
          ok: true,
          found: true,
          hasPhone: false,
          email: resolution.resolvedEmail,
          memberName: resolution.resolvedName,
        });
      }
      return jsonResponse_({
        ok: true,
        found: true,
        hasPhone: true,
        email: resolution.resolvedEmail,
        memberName: resolution.resolvedName,
        maskedPhone: maskWhatsAppNumber_(resolution.primaryPhone),
        source: resolution.primaryPhoneSource || 'data_anggota',
      });
    }

    if (action === 'auth/forgot-password/request-otp') {
      cleanupOtpResetTab_(ss);
      const resolution = resolveForgotMemberAccount_(ss, payload.username || payload.memberName, payload.email);
      if (!resolution.ok) {
        return jsonResponse_({
          ok: false,
          statusCode: resolution.status || 400,
          error: resolution.error || 'Data akun tidak valid.',
        });
      }
      if (!resolution.registeredPhones || resolution.registeredPhones.length === 0 || !resolution.primaryPhone) {
        return jsonResponse_({
          ok: false,
          statusCode: 400,
          error: 'Nomor WhatsApp belum terdaftar pada Data Anggota untuk akun ini. Hubungi Tim IT / Pengurus untuk melengkapi nomor WhatsApp.',
        });
      }

      let memberPhone = resolution.primaryPhone;
      const inputPhoneRaw = String(payload.phone || '').trim();
      if (inputPhoneRaw) {
        const normalizedPhone = normalizeIndonesianWhatsApp_(inputPhoneRaw);
        if (!normalizedPhone) {
          return jsonResponse_({
            ok: false,
            statusCode: 400,
            error: 'Nomor WhatsApp tidak valid. Gunakan format seperti 081234567890.',
          });
        }
        if (resolution.registeredPhones.indexOf(normalizedPhone) === -1) {
          return jsonResponse_({
            ok: false,
            statusCode: 400,
            error: 'Nomor WhatsApp tidak sesuai dengan nomor yang terdaftar pada Data Anggota SISMA.',
          });
        }
        memberPhone = normalizedPhone;
      }

      const now = Date.now();
      const resolvedEmail = resolution.resolvedEmail;
      const resolvedName = resolution.resolvedName;
      const resolvedMemberId = resolution.matchedMemberId || '';

      const otpRows = readTabObjects_(ss, 'OtpReset');
      const cooldownRowId = 'COOL-' + sha256Hex_(resolvedEmail + '|' + memberPhone).slice(0, 24);
      const cooldownRow = otpRows.find(function (r) {
        return String(r.id || '') === cooldownRowId;
      });
      const cooldownUntil = cooldownRow ? Number(cooldownRow.cooldownUntil || 0) : 0;
      if (cooldownUntil > now) {
        const waitSec = Math.ceil((cooldownUntil - now) / 1000);
        return jsonResponse_({
          ok: false,
          statusCode: 429,
          retryAfterSec: waitSec,
          error: 'Tunggu ' + waitSec + ' detik sebelum meminta kode OTP baru.',
        });
      }

      if (!isWhatsAppGatewayConfiguredGas_()) {
        return jsonResponse_({
          ok: false,
          statusCode: 503,
          gatewayNotConfigured: true,
          error:
            'Layanan OTP WhatsApp belum dikonfigurasi di Google Apps Script. Tambahkan FONNTE_TOKEN atau WHATSAPP_API_URL pada Setelan Proyek → Properti Skrip.',
        });
      }

      const otpNum = Math.floor(Math.random() * 1000000);
      const otpCode = ('000000' + otpNum).slice(-6);
      const otpSalt = Utilities.getUuid().replace(/-/g, '');
      const otpHash = sha256Hex_(otpSalt + ':' + otpCode);
      const jti = randomToken_('otp');
      const expiresAt = now + WA_OTP_TTL_MS;

      const sendResult = sendWhatsAppOtpGas_(memberPhone, otpCode, resolvedName);
      if (!sendResult.ok) {
        return jsonResponse_({
          ok: false,
          statusCode: sendResult.notConfigured ? 503 : 502,
          gatewayNotConfigured: Boolean(sendResult.notConfigured),
          gatewayError: !sendResult.notConfigured,
          error: sendResult.error || 'Gagal mengirim kode OTP ke WhatsApp.',
        });
      }

      const challengePayload = {
        purpose: 'wa_otp_challenge',
        jti: jti,
        email: resolvedEmail,
        memberId: resolvedMemberId,
        memberName: resolvedName,
        phone: memberPhone,
        otpSalt: otpSalt,
        otpHash: otpHash,
        exp: expiresAt,
      };
      const challengeId = signOtpPayload_(challengePayload);
      const ts = nowIso_();

      upsertTabRow_(ss, 'OtpReset', 'id', {
        id: jti,
        kind: 'challenge',
        email: resolvedEmail,
        memberId: resolvedMemberId,
        memberName: resolvedName,
        phone: memberPhone,
        otpSalt: otpSalt,
        otpHash: otpHash,
        attempts: 0,
        used: false,
        cooldownUntil: 0,
        expiresAt: expiresAt,
        createdAt: ts,
        updatedAt: ts,
      });

      upsertTabRow_(ss, 'OtpReset', 'id', {
        id: cooldownRowId,
        kind: 'cooldown',
        email: resolvedEmail,
        memberId: resolvedMemberId,
        memberName: resolvedName,
        phone: memberPhone,
        otpSalt: '',
        otpHash: '',
        attempts: 0,
        used: false,
        cooldownUntil: now + WA_OTP_COOLDOWN_MS,
        expiresAt: now + WA_OTP_COOLDOWN_MS,
        createdAt: ts,
        updatedAt: ts,
      });

      return jsonResponse_({
        ok: true,
        challengeId: challengeId,
        maskedPhone: maskWhatsAppNumber_(memberPhone),
        expiresInSec: Math.floor(WA_OTP_TTL_MS / 1000),
        cooldownSec: Math.floor(WA_OTP_COOLDOWN_MS / 1000),
      });
    }

    if (action === 'auth/forgot-password/verify-otp') {
      cleanupOtpResetTab_(ss);
      const challengeId = String(payload.challengeId || '').trim();
      const otp = String(payload.otp || '').replace(/\s+/g, '');
      if (!challengeId || !/^\d{6}$/.test(otp)) {
        return jsonResponse_({
          ok: false,
          statusCode: 400,
          error: 'Masukkan kode OTP 6 digit yang valid.',
        });
      }

      const signed = verifyOtpPayload_(challengeId);
      if (
        !signed ||
        signed.purpose !== 'wa_otp_challenge' ||
        !signed.jti ||
        !signed.email ||
        !signed.otpSalt ||
        !signed.otpHash
      ) {
        return jsonResponse_({
          ok: false,
          statusCode: 410,
          expired: true,
          error: 'Sesi kode OTP tidak ditemukan atau sudah kedaluwarsa. Silakan kirim ulang kode OTP.',
        });
      }

      const otpRows = readTabObjects_(ss, 'OtpReset');
      const challengeRow = otpRows.find(function (r) {
        return String(r.id || '') === String(signed.jti);
      });
      if (!challengeRow || challengeRow.used === true || String(challengeRow.used) === 'true') {
        return jsonResponse_({
          ok: false,
          statusCode: 410,
          expired: true,
          error: 'Sesi kode OTP sudah digunakan atau kedaluwarsa. Silakan kirim ulang kode OTP.',
        });
      }

      const expMs = Number(signed.exp || challengeRow.expiresAt || 0);
      if (!isFinite(expMs) || expMs <= Date.now()) {
        upsertTabRow_(ss, 'OtpReset', 'id', {
          id: challengeRow.id,
          used: true,
          updatedAt: nowIso_(),
        });
        return jsonResponse_({
          ok: false,
          statusCode: 410,
          expired: true,
          error: 'Kode OTP sudah kedaluwarsa. Silakan kirim ulang kode OTP baru.',
        });
      }

      const curAttempts = Number(challengeRow.attempts || 0);
      if (curAttempts >= WA_OTP_MAX_ATTEMPTS) {
        upsertTabRow_(ss, 'OtpReset', 'id', {
          id: challengeRow.id,
          used: true,
          updatedAt: nowIso_(),
        });
        return jsonResponse_({
          ok: false,
          statusCode: 429,
          tooManyAttempts: true,
          remainingAttempts: 0,
          error: 'Terlalu banyak percobaan OTP salah. Silakan minta kode OTP baru.',
        });
      }

      const nextAttempts = curAttempts + 1;
      const candidateHash = sha256Hex_(String(signed.otpSalt) + ':' + otp);
      if (!constantTimeEquals_(candidateHash, String(signed.otpHash))) {
        const remainingAttempts = Math.max(0, WA_OTP_MAX_ATTEMPTS - nextAttempts);
        upsertTabRow_(ss, 'OtpReset', 'id', {
          id: challengeRow.id,
          attempts: nextAttempts,
          used: remainingAttempts === 0,
          updatedAt: nowIso_(),
        });
        return jsonResponse_({
          ok: false,
          statusCode: 400,
          remainingAttempts: remainingAttempts,
          error:
            remainingAttempts > 0
              ? 'Kode OTP salah. Sisa percobaan: ' + remainingAttempts + ' kali.'
              : 'Kode OTP salah terlalu banyak. Silakan kirim ulang kode OTP baru.',
        });
      }

      const ts = nowIso_();
      upsertTabRow_(ss, 'OtpReset', 'id', {
        id: challengeRow.id,
        attempts: nextAttempts,
        used: true,
        updatedAt: ts,
      });

      const resetJti = randomToken_('rst');
      const resetExp = Date.now() + WA_RESET_TOKEN_TTL_MS;
      const resetPayload = {
        purpose: 'wa_password_reset',
        jti: resetJti,
        email: String(signed.email).trim().toLowerCase(),
        memberId: String(signed.memberId || ''),
        memberName: String(signed.memberName || ''),
        phone: String(signed.phone || ''),
        exp: resetExp,
      };
      const resetToken = signOtpPayload_(resetPayload);

      upsertTabRow_(ss, 'OtpReset', 'id', {
        id: resetJti,
        kind: 'reset_token',
        email: resetPayload.email,
        memberId: resetPayload.memberId,
        memberName: resetPayload.memberName,
        phone: resetPayload.phone,
        otpSalt: '',
        otpHash: '',
        attempts: 0,
        used: false,
        cooldownUntil: 0,
        expiresAt: resetExp,
        createdAt: ts,
        updatedAt: ts,
      });

      return jsonResponse_({
        ok: true,
        resetToken: resetToken,
        email: resetPayload.email,
        memberName: resetPayload.memberName,
      });
    }

    if (action === 'auth/forgot-password/reset-password') {
      cleanupOtpResetTab_(ss);
      const resetToken = String(payload.resetToken || '').trim();
      const newPassword = String(payload.newPassword || '');
      const confirmPassword = String(payload.confirmPassword || '');

      if (!resetToken) {
        return jsonResponse_({
          ok: false,
          statusCode: 401,
          unauthorized: true,
          error: 'Sesi reset password tidak valid. Ulangi verifikasi OTP WhatsApp.',
        });
      }

      const verified = verifyOtpPayload_(resetToken);
      if (
        !verified ||
        verified.purpose !== 'wa_password_reset' ||
        !verified.email ||
        !verified.jti ||
        Number(verified.exp || 0) <= Date.now()
      ) {
        return jsonResponse_({
          ok: false,
          statusCode: 401,
          unauthorized: true,
          error: 'Sesi verifikasi OTP sudah kedaluwarsa. Silakan kirim ulang kode OTP.',
        });
      }

      const otpRows = readTabObjects_(ss, 'OtpReset');
      const tokenRow = otpRows.find(function (r) {
        return String(r.id || '') === String(verified.jti);
      });
      if (!tokenRow || tokenRow.used === true || String(tokenRow.used) === 'true') {
        return jsonResponse_({
          ok: false,
          statusCode: 401,
          unauthorized: true,
          error: 'Tautan reset password ini sudah digunakan. Silakan minta OTP baru jika diperlukan.',
        });
      }

      const email = String(verified.email).trim().toLowerCase();
      const adminEmail = getAdminEmail_();
      if (
        email === adminEmail ||
        email === 'shahrur234@gmail.com' ||
        email === 'admin@gmail.com' ||
        email === 'admin@hijratulfata.org'
      ) {
        return jsonResponse_({
          ok: false,
          statusCode: 403,
          forbidden: true,
          error: 'Password akun administrator utama hanya dapat diubah melalui pengaturan Apps Script.',
        });
      }

      const cleanPassword = newPassword.trim();
      if (cleanPassword.length < 4 || cleanPassword.length > 128) {
        return jsonResponse_({ ok: false, statusCode: 400, error: 'Kata sandi baru minimal 4 karakter.' });
      }
      if (newPassword !== confirmPassword) {
        return jsonResponse_({ ok: false, statusCode: 400, error: 'Konfirmasi kata sandi tidak cocok.' });
      }

      const matchedMember = findMemberInDataAnggota_(ss, {
        memberId: verified.memberId,
        email: email,
        name: verified.memberName,
      });
      const existingAcc = findAccountForMember_(ss, matchedMember, verified.memberName, email);

      const resolvedName =
        (matchedMember && String(matchedMember.name || '').trim()) ||
        String(verified.memberName || '') ||
        (existingAcc && String(existingAcc.memberName || '')) ||
        email;
      const resolvedMemberId =
        (matchedMember && String(matchedMember.id || '').trim()) ||
        String(verified.memberId || '') ||
        (existingAcc && String(existingAcc.memberId || '')) ||
        '';
      const resolvedPhone =
        (matchedMember && String(matchedMember.phone || '').trim() !== '-'
          ? String(matchedMember.phone || '').trim()
          : '') ||
        String(verified.phone || '') ||
        (existingAcc && String(existingAcc.phone || '')) ||
        '';
      const resolvedPosition =
        (matchedMember && String(matchedMember.position || '').trim()) ||
        (existingAcc && String(existingAcc.position || '')) ||
        'Anggota Majlis';
      const resolvedDivision =
        (matchedMember && String(matchedMember.division || '').trim()) ||
        (existingAcc && String(existingAcc.division || '')) ||
        'Umum';

      const emailHash = sha256Hex_(email);
      const salt = Utilities.getUuid();
      const passwordHash = sha256Hex_(salt + ':' + cleanPassword);
      const ts = nowIso_();

      if (existingAcc && existingAcc.emailHash && String(existingAcc.emailHash) !== emailHash) {
        deleteTabRow_(ss, 'AkunTerdaftar', 'emailHash', String(existingAcc.emailHash));
      }

      upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', {
        id: (existingAcc && existingAcc.id) || 'USR-' + Date.now(),
        emailHash: emailHash,
        email: email,
        memberName: resolvedName.slice(0, 120),
        memberId: resolvedMemberId.slice(0, 120),
        phone: resolvedPhone.slice(0, 40),
        position: resolvedPosition.slice(0, 120),
        division: resolvedDivision.slice(0, 120),
        registeredBy: (existingAcc && existingAcc.registeredBy) || 'self_register',
        passwordSalt: salt,
        passwordHash: passwordHash,
        googleUid: (existingAcc && existingAcc.googleUid) || '',
        avatarUrl: (existingAcc && existingAcc.avatarUrl) || '',
        updatedAt: ts,
      });

      if (matchedMember) {
        backfillMemberDataAnggota_(ss, matchedMember, {
          email: email,
          phone: resolvedPhone,
        });
      }

      upsertTabRow_(ss, 'OtpReset', 'id', {
        id: tokenRow.id,
        used: true,
        updatedAt: ts,
      });

      // Tandai permohonan reset manual yang sedang menunggu sebagai Selesai
      const resetReqs = readTabObjects_(ss, 'ResetPassword');
      resetReqs.forEach(function (reqRow) {
        const st = String(reqRow.status || '');
        if (st !== 'Menunggu' && st !== 'Disetujui') return;
        const rEmail = String(reqRow.memberEmail || '').trim().toLowerCase();
        const rName = String(reqRow.memberName || '').trim();
        if (rEmail === email || (resolvedName && matchesNameLoose_(rName, resolvedName))) {
          upsertTabRow_(ss, 'ResetPassword', 'id', {
            id: reqRow.id,
            status: 'Selesai',
            completedAt: ts,
            updatedAt: ts,
          });
        }
      });

      bumpSyncVersion_(ss, email);

      return jsonResponse_({
        ok: true,
        email: email,
        memberName: resolvedName,
      });
    }

    if (action === 'auth/google') {
      const verifyResult = verifyGoogleIdTokenDetailed_(
        googleIdToken || payload.firebaseIdToken || payload.idToken,
        firebaseApiKey,
        payload.googleOAuthIdToken || payload.googleIdToken,
        payload.googleAccessToken
      );
      const gUser = verifyResult.user;
      if (!gUser) {
        return jsonResponse_({
          ok: false,
          error: 'Token Google tidak valid atau belum terverifikasi (' + verifyResult.reason + ').',
        });
      }
      const emailHash = sha256Hex_(gUser.email);
      const perms = isAdminOrManagerEmail_(ss, gUser.email);
      const matchedMember = findMemberInDataAnggota_(ss, { email: gUser.email, name: gUser.name });
      const existing = findAccountForMember_(ss, matchedMember, gUser.email, gUser.email);

      if (!existing && !matchedMember && !perms.isAdmin && !perms.isManager) {
        return jsonResponse_({
          ok: false,
          registered: false,
          error: 'Akun Google ini belum terdaftar di Data Anggota / akun SISMA.',
        });
      }
      const isPrimaryAdminEmail = gUser.email === getAdminEmail_();
      const resolvedName =
        (matchedMember && String(matchedMember.name || '').trim()) ||
        (existing && existing.memberName) ||
        (isPrimaryAdminEmail ? 'Administrator' : gUser.name || 'Administrator');
      const resolvedPosition =
        perms.role && perms.role !== 'Anggota'
          ? perms.role
          : (matchedMember && String(matchedMember.position || '').trim()) ||
            (existing && existing.position) ||
            'Anggota Majlis';
      const resolvedDivision =
        (matchedMember && String(matchedMember.division || '').trim()) ||
        (existing && existing.division) ||
        '';
      const resolvedPhone =
        (matchedMember && String(matchedMember.phone || '').trim() !== '-'
          ? String(matchedMember.phone || '').trim()
          : '') ||
        (existing && existing.phone) ||
        '';

      if (existing && existing.emailHash && String(existing.emailHash) !== emailHash) {
        deleteTabRow_(ss, 'AkunTerdaftar', 'emailHash', String(existing.emailHash));
      }

      upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', {
        id: (existing && existing.id) || 'USR-' + Date.now(),
        emailHash: emailHash,
        email: gUser.email,
        memberName: resolvedName,
        memberId: (matchedMember && matchedMember.id) || (existing && existing.memberId) || '',
        phone: resolvedPhone,
        position: resolvedPosition,
        division: resolvedDivision,
        passwordSalt: (existing && existing.passwordSalt) || '',
        passwordHash: (existing && existing.passwordHash) || '',
        googleUid: gUser.uid,
        avatarUrl: gUser.picture,
        registeredBy: (existing && existing.registeredBy) || 'admin',
        updatedAt: nowIso_(),
      });
      if (gUser.uid) {
        const adminRows = readTabObjects_(ss, 'AdminCloud');
        adminRows.forEach(function (adm) {
          if (
            String(adm.email || '').trim().toLowerCase() === gUser.email &&
            String(adm.uid || '').trim() !== gUser.uid
          ) {
            if (adm.uid) {
              deleteTabRow_(ss, 'AdminCloud', 'uid', String(adm.uid));
            }
            upsertTabRow_(ss, 'AdminCloud', 'uid', {
              uid: gUser.uid,
              email: gUser.email,
              role: adm.role === 'administrator' ? 'administrator' : 'pengurus',
              position: String(adm.position || resolvedPosition || 'Pengurus').slice(0, 120),
              displayName: String(adm.displayName || resolvedName || '').slice(0, 120),
              createdAt: String(adm.createdAt || nowIso_()),
              updatedAt: nowIso_(),
            });
          }
        });
      }
      bumpSyncVersion_(ss, gUser.email);
      const sess = createSession_(ss, {
        email: gUser.email,
        uid: gUser.uid,
        name: resolvedName,
        role: resolvedPosition,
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
        position: resolvedPosition,
        token: sess.token,
        user: {
          email: sess.email,
          uid: gUser.uid,
          name: sess.name,
          role: resolvedPosition,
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
      const matchedMember = findMemberInDataAnggota_(ss, { email: email });
      if (perms.isAdmin) {
        const isPrimaryAdmin = email === getAdminEmail_();
        const existingAcc = readTabObjects_(ss, 'AkunTerdaftar').find(function (a) {
          return String(a.email || '').trim().toLowerCase() === email;
        });
        const adminRow = readTabObjects_(ss, 'AdminCloud').find(function (a) {
          return String(a.email || '').trim().toLowerCase() === email;
        });
        const resolvedAdminName =
          (matchedMember && String(matchedMember.name || '').trim()) ||
          (existingAcc && String(existingAcc.memberName || '').trim()) ||
          (adminRow && String(adminRow.displayName || '').trim()) ||
          (isPrimaryAdmin ? 'Administrator' : '');
        return jsonResponse_({
          ok: true,
          eligible: true,
          isAdmin: true,
          memberName: resolvedAdminName || (isPrimaryAdmin ? 'Administrator' : undefined),
        });
      }
      if (matchedMember) {
        return jsonResponse_({
          ok: true,
          eligible: true,
          isAdmin: false,
          memberName: String(matchedMember.name || ''),
        });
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
      const verifyResult = verifyGoogleIdTokenDetailed_(
        fbToken,
        firebaseApiKey,
        gIdTok,
        gAccessTok
      );
      const gUser = verifyResult.user;
      if (!gUser) {
        return jsonResponse_({
          ok: false,
          unauthorized: true,
          error: 'Verifikasi akun Google Firebase gagal atau sudah kedaluwarsa (' + verifyResult.reason + ').',
        });
      }
      const perms = isAdminOrManagerEmail_(ss, gUser.email);
      const matchedMember = findMemberInDataAnggota_(ss, { email: gUser.email, name: gUser.name });
      const existingAcc = findAccountForMember_(ss, matchedMember, gUser.email, gUser.email);
      if (!existingAcc && !matchedMember && !perms.isAdmin && !perms.isManager) {
        return jsonResponse_({
          ok: false,
          forbidden: true,
          error: 'Akun Google (' + gUser.email + ') belum pernah terdaftar. Silakan Register terlebih dahulu dengan Email Aktif tersebut.',
        });
      }
      const isPrimaryAdminEmail = gUser.email === getAdminEmail_();
      const resolvedName =
        (matchedMember && String(matchedMember.name || '').trim()) ||
        (existingAcc && String(existingAcc.memberName || '').trim()) ||
        (isPrimaryAdminEmail ? 'Administrator' : gUser.name || 'Administrator');
      const resolvedPosition =
        perms.role && perms.role !== 'Anggota'
          ? perms.role
          : (matchedMember && String(matchedMember.position || '').trim()) ||
            (existingAcc && String(existingAcc.position || '').trim()) ||
            'Anggota Majlis';
      const resolvedDivision =
        (matchedMember && String(matchedMember.division || '').trim()) ||
        (existingAcc && String(existingAcc.division || '').trim()) ||
        '';
      const resolvedPhone =
        (matchedMember && String(matchedMember.phone || '').trim() !== '-'
          ? String(matchedMember.phone || '').trim()
          : '') ||
        (existingAcc && String(existingAcc.phone || '').trim()) ||
        '';
      const emailHash = sha256Hex_(gUser.email);
      if (existingAcc && existingAcc.emailHash && String(existingAcc.emailHash) !== emailHash) {
        deleteTabRow_(ss, 'AkunTerdaftar', 'emailHash', String(existingAcc.emailHash));
      }
      upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', {
        id: (existingAcc && existingAcc.id) || 'USR-' + Date.now(),
        emailHash: emailHash,
        email: gUser.email,
        memberName: resolvedName,
        memberId: (matchedMember && matchedMember.id) || (existingAcc && existingAcc.memberId) || '',
        phone: resolvedPhone,
        position: resolvedPosition,
        division: resolvedDivision,
        passwordSalt: (existingAcc && existingAcc.passwordSalt) || '',
        passwordHash: (existingAcc && existingAcc.passwordHash) || '',
        googleUid: gUser.uid,
        avatarUrl: gUser.picture,
        registeredBy: (existingAcc && existingAcc.registeredBy) || 'admin',
        updatedAt: nowIso_(),
      });
      if (gUser.uid) {
        const adminRows = readTabObjects_(ss, 'AdminCloud');
        adminRows.forEach(function (adm) {
          if (
            String(adm.email || '').trim().toLowerCase() === gUser.email &&
            String(adm.uid || '').trim() !== gUser.uid
          ) {
            if (adm.uid) {
              deleteTabRow_(ss, 'AdminCloud', 'uid', String(adm.uid));
            }
            upsertTabRow_(ss, 'AdminCloud', 'uid', {
              uid: gUser.uid,
              email: gUser.email,
              role: adm.role === 'administrator' ? 'administrator' : 'pengurus',
              position: String(adm.position || resolvedPosition || 'Pengurus').slice(0, 120),
              displayName: String(adm.displayName || resolvedName || '').slice(0, 120),
              createdAt: String(adm.createdAt || nowIso_()),
              updatedAt: nowIso_(),
            });
          }
        });
      }
      const sess = createSession_(ss, {
        email: gUser.email,
        uid: gUser.uid,
        name: resolvedName,
        role: resolvedPosition,
        isManager: perms.isManager,
      });
      const resolvedIsAdmin = Boolean(perms.isAdmin || perms.isManager);
      const expiresAt = Date.now() + 5 * 60 * 1000;
      const sealedPacket = sealMobileGooglePacket_({
        v: 2,
        sid: sid,
        uid: gUser.uid,
        email: gUser.email,
        displayName: resolvedName,
        memberName: resolvedName,
        position: resolvedPosition,
        division: resolvedDivision,
        isAdmin: resolvedIsAdmin,
        token: sess.token,
        verifiedByServer: true,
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
        displayName: resolvedName,
        memberName: resolvedName,
        position: resolvedPosition,
        division: resolvedDivision,
        isAdmin: resolvedIsAdmin,
        token: sess.token,
        verifiedByServer: true,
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
        memberName: unsealed.memberName || unsealed.displayName || '',
        position: unsealed.position || '',
        division: unsealed.division || '',
        isAdmin: typeof unsealed.isAdmin === 'boolean' ? unsealed.isAdmin : undefined,
        token: unsealed.token || '',
        verifiedByServer: Boolean(unsealed.verifiedByServer),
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
      const unsealResult = unsealMobileGooglePacketDetailed_(packet);
      const unsealed = unsealResult.data;
      if (!unsealed) {
        return jsonResponse_({
          ok: false,
          error: 'Kode/paket login Google tidak valid atau sudah kedaluwarsa (' + unsealResult.reason + ').',
        });
      }
      if (unsealed.sid !== sid) {
        return jsonResponse_({
          ok: false,
          error: 'Kode/paket login Google tidak valid atau sudah kedaluwarsa (sid).',
        });
      }
      if (unsealed.exp <= Date.now()) {
        return jsonResponse_({
          ok: false,
          error: 'Kode/paket login Google tidak valid atau sudah kedaluwarsa (expired).',
        });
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
        memberName: unsealed.memberName || unsealed.displayName || '',
        position: unsealed.position || '',
        division: unsealed.division || '',
        isAdmin: typeof unsealed.isAdmin === 'boolean' ? unsealed.isAdmin : undefined,
        token: unsealed.token || '',
        verifiedByServer: Boolean(unsealed.verifiedByServer),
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
        const isAdminEmailInput =
          email === adminEmail ||
          email === 'admin@gmail.com' ||
          email === 'admin@hijratulfata.org';
        if (isAdminEmailInput && verifyAdminPasscode_(password, null)) {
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
      const matchedMember = findMemberInDataAnggota_(ss, {
        email: email,
        name: String(match.displayName || ''),
      });
      const resolvedName =
        (matchedMember && String(matchedMember.name || '').trim()) || String(match.displayName || email);
      const perms = isAdminOrManagerEmail_(ss, email);
      const resolvedPosition =
        perms.role && perms.role !== 'Anggota'
          ? perms.role
          : (matchedMember && String(matchedMember.position || '').trim()) || 'Anggota Majlis';
      const sess = createSession_(ss, {
        email: email,
        uid: credId,
        name: resolvedName,
        role: resolvedPosition,
        isManager: perms.isManager,
      });
      return jsonResponse_({
        ok: true,
        credentialId: credId,
        email: email,
        displayName: sess.name,
        token: sess.token,
        isAdmin: perms.isAdmin || perms.isManager,
        position: resolvedPosition,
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
      return jsonResponse_({
        ok: true,
        syncVersion: version,
        updatedAt: getConfigValue_(ss, 'updatedAt') || nowIso_(),
      });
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
      return jsonResponse_({
        ok: true,
        deleted: deleted,
        syncVersion: version,
        updatedAt: getConfigValue_(ss, 'updatedAt') || nowIso_(),
      });
    }

    if (action === 'admins/upsert') {
      if (!caller.isAdmin) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Administrator utama yang boleh mengubah daftar Admin Cloud.' });
      }
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email || email.indexOf('@') === -1) {
        return jsonResponse_({ ok: false, error: 'Email pengurus tidak valid.' });
      }
      const nextUid = String(payload.uid || sha256Hex_(email).slice(0, 28));
      readTabObjects_(ss, 'AdminCloud').forEach(function (adm) {
        if (
          String(adm.email || '').trim().toLowerCase() === email &&
          String(adm.uid || '').trim() !== nextUid &&
          adm.uid
        ) {
          deleteTabRow_(ss, 'AdminCloud', 'uid', String(adm.uid));
        }
      });
      const saved = upsertTabRow_(ss, 'AdminCloud', 'uid', {
        uid: nextUid,
        email: email,
        role: payload.role === 'administrator' ? 'administrator' : 'pengurus',
        position: String(payload.position || 'Pengurus').slice(0, 120),
        displayName: String(payload.displayName || '').slice(0, 120),
        createdAt: String(payload.createdAt || nowIso_()),
        updatedAt: nowIso_(),
      });
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, admin: saved });
    }

    if (action === 'admins/delete') {
      if (!caller.isAdmin) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Administrator utama yang boleh menghapus Admin Cloud.' });
      }
      const deleted = deleteTabRow_(ss, 'AdminCloud', 'uid', String(payload.uid || ''));
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, deleted: deleted });
    }

    if (action === 'sk/save') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh mengunggah dokumen.' });
      }
      const skCatChunks = {
        sk_kepala_majlis: 'SK_KEPALA_MAJLIS',
        sk_kepengurusan: 'SK_MAIN',
        legalitas_organisasi: 'SK_LEGALITAS',
        sk_kepanitiaan: 'SK_KEPANITIAAN',
      };
      const skDefaultTitles = {
        sk_kepala_majlis: 'SK Kepala Majlis',
        sk_kepengurusan: 'SK Kepengurusan Majlis',
        legalitas_organisasi: 'Dokumen Legalitas Organisasi',
        sk_kepanitiaan: 'SK Kepanitiaan Kegiatan',
        berita_acara: 'Berita Acara',
      };
      const rawCat = String(payload.category || '').trim();
      const isBeritaAcara = rawCat === 'berita_acara';
      const category = isBeritaAcara
        ? 'berita_acara'
        : skCatChunks[rawCat]
          ? rawCat
          : 'sk_kepengurusan';
      const rawDataUrl = typeof payload.dataUrl === 'string' ? payload.dataUrl.trim() : '';
      if (!rawDataUrl || rawDataUrl.indexOf('data:') !== 0) {
        return jsonResponse_({ ok: false, error: 'File dokumen tidak valid. Silakan pilih file PDF atau gambar.' });
      }
      if (rawDataUrl.length > 5600000) {
        return jsonResponse_({ ok: false, error: 'Ukuran file dokumen terlalu besar (maksimal ~3,8 MB).' });
      }
      const now = nowIso_();
      const skId = isBeritaAcara
        ? String(payload.id || 'BA-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6))
        : String(payload.id || 'SKP-' + category.toUpperCase() + '-' + Date.now());
      const mimeMatch = rawDataUrl.match(/^data:([^;]+);base64,/i);
      const resolvedMime = String(payload.mimeType || (mimeMatch && mimeMatch[1]) || 'image/jpeg')
        .trim()
        .toLowerCase();
      const chunkKey = isBeritaAcara ? 'BA_' + skId : skCatChunks[category];
      let storedDataRef = rawDataUrl;
      if (rawDataUrl.length > 40000) {
        saveFileChunks_(ss, chunkKey, rawDataUrl);
        storedDataRef = 'CHUNK:' + chunkKey;
      } else {
        deleteFileChunks_(ss, chunkKey);
      }
      const uploadedAt = String(payload.uploadedAt || now);
      const row = {
        id: skId,
        title: String(payload.title || skDefaultTitles[category]).trim().slice(0, 160),
        skNumber: String(payload.skNumber || '').trim().slice(0, 80),
        period: String(payload.period || '').trim().slice(0, 60),
        notes: String(payload.notes || '').trim().slice(0, 500),
        fileName: String(payload.fileName || skDefaultTitles[category]).trim().slice(0, 140),
        mimeType: resolvedMime,
        fileSize: Number(payload.fileSize) || 0,
        dataUrl: storedDataRef,
        uploadedAt: uploadedAt,
        uploadedBy: String(payload.uploadedBy || caller.name || 'Administrator').slice(0, 120),
        updatedAt: now,
        category: category,
      };
      const existingRows = readTabObjects_(ss, 'SKPengurus').filter(function (r) {
        const rCatRaw = String(r.category || '').trim();
        if (isBeritaAcara) {
          return !(rCatRaw === 'berita_acara' && String(r.id || '').trim() === skId);
        }
        if (rCatRaw === 'berita_acara') return true;
        const rCat = skCatChunks[rCatRaw] ? rCatRaw : 'sk_kepengurusan';
        return rCat !== category;
      });
      existingRows.push(row);
      writeTabObjects_(ss, 'SKPengurus', existingRows);
      bumpSyncVersion_(ss, caller.email);
      const publicSk = Object.assign({}, row, { dataUrl: rawDataUrl });
      return jsonResponse_({ ok: true, sk: publicSk, category: category });
    }

    if (action === 'sk/delete') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh menghapus dokumen.' });
      }
      const skCatChunks = {
        sk_kepala_majlis: 'SK_KEPALA_MAJLIS',
        sk_kepengurusan: 'SK_MAIN',
        legalitas_organisasi: 'SK_LEGALITAS',
        sk_kepanitiaan: 'SK_KEPANITIAAN',
      };
      const rawCat = String(payload.category || '').trim();
      if (rawCat === 'berita_acara') {
        const targetId = String(payload.id || '').trim();
        if (!targetId) {
          return jsonResponse_({ ok: false, error: 'ID laporan Berita Acara tidak valid.' });
        }
        let chunkKeyToDelete = 'BA_' + targetId;
        const remainingRows = readTabObjects_(ss, 'SKPengurus').filter(function (r) {
          const rCatRaw = String(r.category || '').trim();
          const isMatch = rCatRaw === 'berita_acara' && String(r.id || '').trim() === targetId;
          if (isMatch) {
            const rawData = String(r.dataUrl || '').trim();
            if (rawData.indexOf('CHUNK:') === 0 && rawData.slice(6)) {
              chunkKeyToDelete = rawData.slice(6);
            }
          }
          return !isMatch;
        });
        writeTabObjects_(ss, 'SKPengurus', remainingRows);
        deleteFileChunks_(ss, chunkKeyToDelete);
        bumpSyncVersion_(ss, caller.email);
        return jsonResponse_({ ok: true, category: 'berita_acara', deletedId: targetId });
      }
      const category = skCatChunks[rawCat] ? rawCat : 'sk_kepengurusan';
      const remainingRows = readTabObjects_(ss, 'SKPengurus').filter(function (r) {
        const rCatRaw = String(r.category || '').trim();
        if (rCatRaw === 'berita_acara') return true;
        const rCat = skCatChunks[rCatRaw] ? rCatRaw : 'sk_kepengurusan';
        return rCat !== category;
      });
      writeTabObjects_(ss, 'SKPengurus', remainingRows);
      deleteFileChunks_(ss, skCatChunks[category]);
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, category: category });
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
      const title = String(payload.title || '').trim().slice(0, 160);
      const activityTitle = String(payload.activityTitle || '').trim().slice(0, 160);
      if (!title || !activityTitle) {
        return jsonResponse_({ ok: false, error: 'Judul dokumen LPJK dan nama kegiatan wajib diisi.' });
      }

      const id = String(payload.id || 'LPJK-' + Date.now());
      const now = nowIso_();
      const uploadedAt = String(payload.uploadedAt || now);
      const rawDataUrl = typeof payload.dataUrl === 'string' ? payload.dataUrl.trim() : '';
      const rawExternalUrl = typeof payload.externalUrl === 'string' ? payload.externalUrl.trim() : '';

      if (rawDataUrl) {
        if (rawDataUrl.indexOf('data:application/pdf') !== 0 && rawDataUrl.indexOf('data:application/octet-stream') !== 0) {
          return jsonResponse_({ ok: false, error: 'Hanya file berformat PDF yang diperbolehkan.' });
        }
        if (rawDataUrl.length > 4600000) {
          return jsonResponse_({ ok: false, error: 'Ukuran file PDF terlalu besar (maksimal 3 MB).' });
        }
        saveFileChunks_(ss, id, rawDataUrl);
        const safeFileName = String(payload.fileName || title + '.pdf').trim().slice(0, 140);
        const row = {
          id: id,
          title: title,
          activityTitle: activityTitle,
          lpjkNumber: String(payload.lpjkNumber || '').trim().slice(0, 80),
          date: String(payload.date || now.slice(0, 10)),
          notes: String(payload.notes || '').trim().slice(0, 500),
          sourceType: 'file',
          docKind: 'pdf',
          externalUrl: '',
          embedUrl: '',
          downloadUrl: '',
          driveFileId: '',
          fileName: safeFileName,
          mimeType: 'application/pdf',
          fileSize: Number(payload.fileSize) || 0,
          dataUrl: 'CHUNK:' + id,
          uploadedAt: uploadedAt,
          uploadedBy: String(payload.uploadedBy || caller.name || 'Bendahara Kegiatan').slice(0, 120),
          updatedAt: now,
        };
        upsertTabRow_(ss, 'DokumenLPJK', 'id', row);
        bumpSyncVersion_(ss, caller.email);
        const publicItem = Object.assign({}, row, { hasFile: true });
        delete publicItem.dataUrl;
        return jsonResponse_({ ok: true, item: publicItem });
      }

      const parsedLink = parseLpjkGoogleLink_(rawExternalUrl);
      if (!parsedLink) {
        return jsonResponse_({
          ok: false,
          error: 'Masukkan tautan HTTPS yang valid atau upload file PDF LPJK.',
        });
      }
      deleteFileChunks_(ss, id);
      const safeLinkFileName = String(payload.fileName || parsedLink.defaultFileName).trim().slice(0, 140);
      const linkRow = {
        id: id,
        title: title,
        activityTitle: activityTitle,
        lpjkNumber: String(payload.lpjkNumber || '').trim().slice(0, 80),
        date: String(payload.date || now.slice(0, 10)),
        notes: String(payload.notes || '').trim().slice(0, 500),
        sourceType: 'link',
        docKind: parsedLink.docKind,
        externalUrl: parsedLink.externalUrl,
        embedUrl: parsedLink.embedUrl || '',
        downloadUrl: parsedLink.downloadUrl || '',
        driveFileId: parsedLink.driveFileId || '',
        fileName: safeLinkFileName,
        mimeType: '',
        fileSize: 0,
        dataUrl: '',
        uploadedAt: uploadedAt,
        uploadedBy: String(payload.uploadedBy || caller.name || 'Bendahara Kegiatan').slice(0, 120),
        updatedAt: now,
      };
      upsertTabRow_(ss, 'DokumenLPJK', 'id', linkRow);
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, item: linkRow });
    }

    if (action === 'lpjk/delete') {
      if (!caller.isManager) {
        return jsonResponse_({ ok: false, forbidden: true, error: 'Hanya Admin/Pengurus yang boleh menghapus LPJK.' });
      }
      const targetId = String(payload.id || '').trim();
      deleteTabRow_(ss, 'DokumenLPJK', 'id', targetId);
      deleteFileChunks_(ss, targetId);
      bumpSyncVersion_(ss, caller.email);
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
      bumpSyncVersion_(ss, caller.email);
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
      bumpSyncVersion_(ss, caller.email);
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
      if (!email || newPassword.length < 4) {
        return jsonResponse_({ ok: false, error: 'Password minimal 4 karakter.' });
      }
      const matchedMember = findMemberInDataAnggota_(ss, { email: email });
      const emailHash = sha256Hex_(email);
      const salt = Utilities.getUuid();
      const existingAcc = findAccountForMember_(ss, matchedMember, email, email);
      upsertTabRow_(ss, 'AkunTerdaftar', 'emailHash', {
        id: (existingAcc && existingAcc.id) || 'USR-' + Date.now(),
        emailHash: emailHash,
        email: email,
        memberName:
          (matchedMember && String(matchedMember.name || '').trim()) ||
          (existingAcc && existingAcc.memberName) ||
          email,
        memberId: (matchedMember && matchedMember.id) || (existingAcc && existingAcc.memberId) || '',
        phone:
          (matchedMember && String(matchedMember.phone || '').trim() !== '-'
            ? String(matchedMember.phone || '').trim()
            : '') ||
          (existingAcc && existingAcc.phone) ||
          '',
        position:
          (matchedMember && String(matchedMember.position || '').trim()) ||
          (existingAcc && existingAcc.position) ||
          'Anggota Majlis',
        division:
          (matchedMember && String(matchedMember.division || '').trim()) ||
          (existingAcc && existingAcc.division) ||
          'Umum',
        passwordSalt: salt,
        passwordHash: sha256Hex_(salt + ':' + newPassword.trim()),
        updatedAt: nowIso_(),
      });
      bumpSyncVersion_(ss, caller.email);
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
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, email: newEmail });
    }

    if (action === 'registered-accounts/delete') {
      if (!caller.isAdmin) {
        return jsonResponse_({ ok: false, forbidden: true });
      }
      const email = String(payload.email || '').trim().toLowerCase();
      const deleted = deleteTabRow_(ss, 'AkunTerdaftar', 'emailHash', sha256Hex_(email));
      bumpSyncVersion_(ss, caller.email);
      return jsonResponse_({ ok: true, deleted: deleted });
    }

    return jsonResponse_({ ok: false, error: 'Action POST tidak dikenal: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}
