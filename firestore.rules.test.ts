/**
 * Payload-First Security Test Specification for SISMA Firestore Rules.
 * Verifies all "Dirty Dozen" attack payloads against the rules contract.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Self-Assigned Admin Privilege Escalation',
    path: '/admins/user-a',
    operation: 'create',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    payload: { uid: 'user-a', email: 'member@example.com', role: 'administrator', position: 'Admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on User Profile',
    path: '/users/user-a',
    operation: 'create',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    payload: { uid: 'user-a', displayName: 'Member', email: 'member@example.com', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Admin Spoofing',
    path: '/organization/main',
    operation: 'update',
    auth: { uid: 'spoof', email: 'shahrur234@gmail.com', email_verified: false },
    payload: { organizationName: 'Hijacked' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-User PII Read',
    path: '/users/user-b',
    operation: 'get',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Blanket Member List Scraping',
    path: '/members',
    operation: 'list',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'ID Poisoning',
    path: '/support_tickets/' + 'x'.repeat(160),
    operation: 'create',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    payload: { id: 'bad', title: 'Test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Denial-of-Wallet Oversized String',
    path: '/support_tickets/TKT-OVER',
    operation: 'create',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    payload: {
      id: 'TKT-OVER',
      reporterEmail: 'member@example.com',
      reporterName: 'Member',
      topic: 'Teknis',
      title: 'Overflow',
      description: 'a'.repeat(5000),
      createdDate: '2026-12-14',
      status: 'Menunggu Tanggapan',
      ownerUid: 'user-a',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Owner Spoofing & Pre-Approved Payment Submission',
    path: '/payment_submissions/PAY-SPOOF',
    operation: 'create',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    payload: {
      id: 'PAY-SPOOF',
      memberName: 'Victim',
      amount: 50000,
      status: 'Disetujui',
      submittedAt: '2026-12-14T00:00:00Z',
      ownerUid: 'user-b',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Terminal State Tampering on Approved Payment',
    path: '/payment_submissions/PAY-DONE',
    operation: 'update',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    payload: { amount: 9999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable Field Overwrite on User Profile',
    path: '/users/user-a',
    operation: 'update',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    payload: { uid: 'user-b' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unauthorized Treasury Write',
    path: '/bendahara_utama/BU-HACK',
    operation: 'create',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    payload: { id: 'BU-HACK', amount: 1000000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Client-Forged Timestamp',
    path: '/support_tickets/TKT-TIME',
    operation: 'create',
    auth: { uid: 'user-a', email: 'member@example.com', email_verified: true },
    payload: {
      id: 'TKT-TIME',
      createdAt: '2000-01-01T00:00:00Z',
      ownerUid: 'user-a',
    },
    expected: 'PERMISSION_DENIED',
  },
];
