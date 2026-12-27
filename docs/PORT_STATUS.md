# HOLLI AWS migration status

**Date:** 2026-12-26 (America/Chicago). **Status:** code foundation on `migration/aws-foundation`; no AWS deployment or production cutover.

## Current inventory of work
| Area | Status |
|---|---|
| v1.6 long-barcode decoder | Ported as pure function |
| 16-box any-order scanning | Implemented in prototype frontend and API |
| Unknown long barcode requests short UPC | Implemented; UPC alone cannot assign box |
| Manual / empty / partial count | Implemented in first-pass API |
| Open / Close POS cent arithmetic | Implemented in first-pass API |
| Daily register closing report | Added separate fields, validation, printable summary, stored report and recent-history reprint; device/integration testing pending |
| Idempotency / conditional box update | Implemented as DynamoDB transaction scaffolding; needs integration tests |
| Verification workflow | Latest confirmed successful run: 20 tests passed on commit 6b77443724709eae878753409c763ab7f7d14d2d; further changes require CI readback |
| Deployment workflow | Added; manual only; requires AWS role and secret |
| Historical count timestamps | New Open/Close count type/time and aggregated discrepancies added; legacy timestamps and inferred missing shifts still incomplete |
| Receive Shipment, Activate Pack, Swap Tickets | First-pass pure validations, transactional Lambda endpoints and Inventory page added; backend integration and device tests pending |
| Device scanner tests | Not performed |
| Legacy data migration | Offline manifest preparation implemented; not run; not approved |
| Security / IAM / pilot setup | Shared store code is only provisional. Production auth pending |
| Financial cutover | Blocked |

## Source facts and ownership
- Source: Google Apps Script v1.6 ZIP, inspected locally in this ChatGPT conversation. No source code is being represented as deployed.
- Legacy record: [OLLI Lottery Database v0.2](https://docs.google.com/spreadsheets/d/122hA1IW7szD0OzWBKCZHxwG_qqrSUKutHkkLHU7NcyM/edit), 14 tabs; 16 active legacy-seeded boxes. Those values are **not** newly verified opening scans.
- Consolidated Drive record: [HOLLI AWS Migration and Project Records](https://drive.google.com/drive/folders/1gZnxGiboLJqcwY9SYqXHw6olmcSt4gXL).
- GitHub is code authority; Drive is evidence/decisions authority; legacy Sheets remains unchanged until an explicit cutover.

## Before deployment
1. Fix every GitHub Actions test; validate the SAM/CloudFormation template.
2. Replace temporary shared-key access with appropriate store authentication or controlled site access.
3. Create and scope a **HOLLI-specific** GitHub AWS OIDC deployment role, not an unrestricted reuse of SAIL.
4. Independently validate inventory operations, integrate with migrated records and preserve actual scan source timestamp provenance.
5. Export and hash the 14 legacy tabs; build migration manifest from verified snapshots and inspect before import.
6. Validate all recorded positions, pack identities and missing-shift calculations against known examples.
7. Perform physical USB scanner pilot and independent parallel reconciliation.
8. Explicitly approve cutover. No live import should be performed before these gates.

## Data safety
The repository is currently public. Never commit actual inventory CSVs, private barcodes, access codes, AWS secrets or snapshot JSON. Imported records explicitly carry `origin=GOOGLE_SHEETS_LEGACY_IMPORT` and `baselineVerified=false`. A verified AWS Open count is required before an AWS financial Close.

## Exception caveat
The v1.6 Apps Script has more detailed missing Open/Close recovery and inventory history semantics than this initial port. The first-pass inventory operations must not be treated as verified equivalent. It must remain operational until equivalence is demonstrated.

## Register close report, 2026-12-26
- The five existing lottery POS entries remain separate from the cash-register closing report.
- The register report records dated Close Cash (C), Cash, Card, Check, optional Pay Out, Total (T), register Over/Short (T - C), and No Tax.
- Example dated Dec 23, 2026 was transcribed and covered by regression tests: C = $4,968.67, Cash = $1,325.00, Card = $3,349.67, Check = $291.48, Pay Out not entered, T = $4,966.15, T-C = -$2.52, No Tax = $106.00.
- Blank Pay Out is preserved as absent. The calculation currently assumes zero if blank, with explicit warning. Confirm store POS deduction convention before deployment.
- On `migration/aws-foundation` there are first-pass report inputs, separation from lottery reconciliation, persisted record, printable view, and recent-history reprint. This is unit-tested code, NOT a live deployment.
- Google Drive consolidated record: https://docs.google.com/document/d/16kk8A2G2Q_vXNPng09xq7iDX7TrVn217DDxjZ-nznv4/edit

## Sync policy
- GitHub branch + commit SHA is authoritative for source code.
- Google Drive project record is the dated requirements, decision and verification summary, not a continuously synchronized code mirror.
- At a sync checkpoint, compare GitHub head SHA and verification conclusion and append/update an explicit Drive checkpoint. Automatic GitHub-to-Drive synchronization is not yet configured and requires authorized Google Drive credentials and a secure workflow.
