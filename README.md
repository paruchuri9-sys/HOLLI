# HOLLI | OLLI Lottery Manager

AWS migration workspace for the OLLI Liquor scratch-off inventory and cashier shift system.

## Status
**Migration planning and initial repository setup. Not deployed. Do not use for financial reconciliation yet.**

The existing application is a Google Apps Script prototype (v1.6). Migration requires porting and testing its business rules, not copying Google Apps Script calls into Lambda.

## Intended architecture
- Web frontend: S3/CloudFront or Amplify Hosting
- API: API Gateway + Lambda
- Transactional store: DynamoDB
- Exports/backups: S3
- Deployment: GitHub Actions with scoped AWS OIDC role
- Optional human-readable exports to Google Sheets

## Functional requirements
- Sixteen physical lottery boxes, scanned in any order.
- Long barcode scanned one at a time on Open/Close; short UPC requested when the pack cannot be uniquely identified.
- The grid distinguishes unscanned, validated, manual, empty, and error states.
- A scanned ticket 000 is **unsold**. Only a confirmed sold-out book accounts for ticket 000 as sold.
- Each book has a configured ticket quantity; assignments and swaps preserve history.
- Partial counts are preserved as non-final evidence, not posted as verified sales.
- Five separate POS fields, with blank distinguished from zero.
- Shift continuity and last actual Open/Close timestamps; inferred values are labeled.
- Clear cashier language, Notes, scan correction, and explicit exception handling.

## Migration gates
1. Preserve and inventory the v1.6 source privately; audit ambiguous barcode formats and accounting.
2. Implement pure, automated tests for identity matching, 000/empty, swaps, partials, reconciliation, and missed shifts.
3. Build backend with idempotency, conditional updates, transaction recovery, and audit provenance.
4. Build compact cashier interface and validate USB scanner behavior.
5. Import and reconcile Google Sheets snapshots without carrying over invented or incomplete records.
6. Configure least-privilege GitHub OIDC deployment and separate test/production environments.
7. Parallel-run against the current spreadsheet, then approve a production cutover.

## Security
This repository was public at setup time. No AWS credentials, real customer/store data, live spreadsheet identifiers, private barcodes, or proprietary production records should be committed. Use environment configuration and AWS Secrets Manager/SSM for runtime secrets. A cashier name is an audit label, **not** authentication.

## Scope
Keep the existing Apps Script service operational until AWS passes a controlled pilot.
