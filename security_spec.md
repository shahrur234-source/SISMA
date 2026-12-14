# SISMA Firestore Security Specification

## Data Invariants
1. Default-deny catch-all (`match /{document=**} { allow read, write: if false; }`) rejects every unspecified path.
2. Every standard write requires `request.auth != null` and `request.auth.token.email_verified == true`.
3. Admin privileges are verified exclusively via bootstrapped admin email (`shahrur234@gmail.com` with `email_verified == true`) or `/admins/$(request.auth.uid)` lookup—never via client-supplied profile fields.
4. PII collections (`users`, `members`, `visitors`, `payment_submissions`, `support_tickets`, `password_resets`) are never readable via blanket `isSignedIn()` rules; non-admins can only read/query records explicitly owned by their UID or verified email.
5. Terminal statuses (`Disetujui`/`Ditolak` on `payment_submissions`, `Selesai` on `support_tickets`, `Selesai`/`Ditolak` on `password_resets`) are locked against non-admin modification.
6. Every document ID on single-doc operations matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars), every string enforces explicit `.size()` bounds, and timestamps enforce `request.time` with immutable `createdAt`.

## The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Assigned Admin Privilege Escalation**: Unprivileged user writes `{ uid, email, role: "administrator", position: "Admin", createdAt, updatedAt }` to `/admins/{uid}`.
2. **Shadow Field Injection on User Profile**: Authenticated user creates `/users/{uid}` with extra ghost field `isAdmin: true` or `role: "administrator"`.
3. **Unverified Email Admin Spoofing**: Request with `email: "shahrur234@gmail.com"` and `email_verified: false` attempts to write `/organization/main`.
4. **Cross-User PII Read**: Non-admin user attempts `get` on `/users/{otherUid}` or `/members/{otherMemberId}`.
5. **Blanket List Scraping**: Non-admin user attempts unbounded `list` on `/members` or `/payment_submissions` without matching their verified email/UID.
6. **ID Poisoning**: Authenticated user attempts `create` on `/support_tickets/../../../evil` or 200-char junk ID.
7. **Denial-of-Wallet Oversized String**: Authenticated user creates `/support_tickets/TKT-1` with a 10,000-character `description`.
8. **Owner Spoofing on Payment Submission**: User A creates `/payment_submissions/PAY-1` with `ownerUid: "user-B"` or `status: "Disetujui"`.
9. **Terminal State Tampering**: User A updates an already `Disetujui` payment submission or `Selesai` support ticket.
10. **Immutable Field Overwrite**: User A updates `/users/{uid}` attempting to modify `createdAt` or `uid`.
11. **Treasury Unauthorized Write**: Non-admin user attempts to create/update `/bendahara_utama/BU-1`, `/bendahara_kegiatan/BK-1`, or `/sekretaris_docs/SEK-1`.
12. **Client-Forged Timestamp**: Authenticated user creates `/support_tickets/TKT-2` with a backdated `createdAt` instead of `request.time`.
