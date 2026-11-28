# Strata Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Strict Owner Isolation (PII & Financial Privacy)**: No user can read, list, create, update, or delete any document under `/users/{userId}` unless `request.auth != null`, `request.auth.uid == userId`, and `request.auth.token.email_verified == true`.
2. **Master Gate Parent Integrity**: Subcollection creates/updates (`accounts`, `transactions`, `budgets`, `chatMessages`, `alerts`) require the parent `/users/{userId}` document to exist. Transactions also verify that the referenced `accountId` belongs to the same user (`exists(/databases/$(database)/documents/users/$(userId)/accounts/$(incoming().accountId))`).
3. **Immutable Ownership & Timestamps**: `userId` and `createdAt` can never be modified after document creation. `createdAt == request.time` on create; `updatedAt == request.time` on create/update.
4. **Strict Key Allowlists & Volumetric Caps**: Every document checks `keys().hasAll(...) && keys().hasOnly(...)`, every string checks `.size()`, every document ID checks `isValidId()`, and `chartSpec.data` arrays are strictly bounded (`<= 24`).
5. **Secure List Enforcement**: All `allow list` rules explicitly enforce `isVerifiedOwner(userId) && resource.data.userId == request.auth.uid` with zero `get()`/`exists()` lookups inside `list` blocks.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Cross-User PII Read**: User B attempts `get` on `/users/userA`.
2. **Unverified Email Write**: User A with `email_verified: false` attempts `create` on `/users/userA`.
3. **Shadow Ghost Field Injection**: User A attempts to create a `Transaction` with extra field `isAdmin: true`.
4. **Identity Spoofing on Create**: User A creates `/users/userA/transactions/tx1` with `userId: "userB"`.
5. **Orphaned Transaction Account Reference**: User A creates a transaction pointing to a nonexistent `accountId: "fake_acc"`.
6. **ID Poisoning**: User A attempts `create` on `/users/userA/transactions/${"a".repeat(200)}`.
7. **Timestamp Forgery**: User A creates a transaction with a backdated client `createdAt` instead of `request.time`.
8. **Immutable Field Mutation**: User A updates a transaction attempting to change `createdAt` or `userId`.
9. **Value Poisoning on Update**: User A updates a transaction's `amount` to `-500` or string `"999"`.
10. **Category Enum Bypass**: User A updates a transaction's `category` to `"UnauthorizedCategory"`.
11. **Array Exhaustion Attack**: User A creates a `ChatMessage` with `chartSpec.data` containing 50 items (> 24 max).
12. **Unauthenticated Collection Scrape**: Anonymous client attempts `list` on `/users/userA/transactions`.
