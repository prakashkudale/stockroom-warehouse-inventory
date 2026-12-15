# Independent project review — 15 December 2026

This review compares the four-page Praella practical test with the current code, tests, browser flow, README, and demo database. The PDF defines required features and deliverables. The PRD contains additional choices we made during implementation. A passing automated test does not prove every possible user action works.

## Checks completed

- `npm run build`: passed.
- Latest full check: `npm test` passed 29/29 test groups; build and browser flow also passed. The duplicate-signup fix passed its targeted test afterward.
- Chrome browser flow: passed sign-in, roles, team invite, masters, warehouse and stock actions, bulk count, purchase and sales orders, routes, mobile navigation, both themes, and tested viewport sizes.
- Fresh setup had already passed `npm ci`, build, seed, and start in an isolated copy. Its home page and built script returned HTTP 200.
- Current local `.env` has JWT and SMTP-related keys. Values were not printed or included in this report.
- The earlier one-business demo database was preserved in `data/demo-backup-20261215`. The current demo database was freshly seeded with two businesses. Both Admin accounts logged in and cross-business access returned 404.

## Findings to resolve

| Priority | Finding | Evidence and impact | PDF or extra? |
| --- | --- | --- | --- |
| Resolved | Password reset was missing despite the README claim. | The sign-in screen now requests a 30-minute single-use link, sets a new password, and revokes old sessions. API and browser tests cover the flow. | Extra common feature; documentation accuracy is required by the PDF. |
| High | Public GitHub repository link is still missing. | Local Git repository has no remote; [README.md](README.md) still lists the link as pending. This is an explicit submission deliverable. | PDF required. |
| Resolved | The running demo previously had one business. | The old demo was backed up, a fresh two-business database was seeded, and both Admin logins and warehouse isolation were verified on localhost:3001. | Sample data and isolated access demo: PDF deliverable plus our PRD. |
| Resolved | Bulk count previously could leave a partly updated batch. | [bulk-counts.ts](src/server/bulk-counts.ts) now commits all rows in one transaction or rolls all back. A forced failure on the second row verifies that both stock counts and history stay unchanged. The UI and README state this rule. | PDF asks for background jobs; all-or-nothing is our added rule. |
| Resolved | Warehouse Stock history previously had no page limit. | [stock.ts](src/server/stock.ts) now counts and returns only the requested history page. The stock screen has separate page controls for stock items and movement history. An integration test checks the page boundary and total. | PDF scalability requirement. |
| Resolved | Purchase and sales order lists previously returned all orders. | Both list endpoints now apply search and status in SQL, count matching orders, and return only the selected page. Stock In fetches confirmed orders for the chosen product and warehouse across pages. | PDF scalability requirement. |
| Resolved | Dropdown design was inconsistent after the Sales Order updates. | Purchase Order, Stock opening, Transfer, Product, and business-switch selections now use the shared dropdown. The browser flow check covers these forms. | Extra UI consistency requirement from our project direction. |
| Medium | Live SMTP delivery has not been verified in this review. | The local environment has SMTP settings, but the automated tests capture email and the browser check does not send through Gmail. This is a verification gap, not evidence that delivery is broken. | Email delivery is an added account flow; submission setup should describe its status accurately. |
| Low | API integration instructions are thin. | [README.md](README.md) documents JWT login and the session route, but not the request/response fields and errors for products, stock, orders, and jobs. The REST endpoints exist and are tested; another developer would still need to read source code to integrate. | API-first design is PDF required; endpoint documentation is a quality improvement. |
| Low | “Below minimum” excludes products whose physical count is zero. | [stock.ts](src/server/stock.ts) requires `quantity_milli>0` for `LOW`; zero appears under “Out of stock.” This distinction may be intentional, but zero is mathematically below a positive minimum. Clarify labels or include zero in both filters. | PDF replenishment rule; status wording is our choice. |
| Low | README time estimate is now stale. | It says approximately 24 elapsed hours as of an earlier documentation pass. Work continued afterward. Update the honest estimate before submission. | PDF README deliverable. |

## Deliberate limits, not confirmed defects

- Purchase orders receive complete deliveries only. Partial receipts are common in real warehouses, but the PDF does not explicitly require them.
- Sales Orders manage stock and customer allocation without commercial totals, tax, addresses, or carrier tracking. The PDF asks for outbound orders and stock adjustment, which are present.
- The local background worker uses SQLite and the Node process; it is not an external queue or separately deployed worker. This works for the current demo but is not proof of high-volume throughput.
- The PDF suggests a design framework or component library as a tip, not a hard requirement. This project uses custom React components and CSS.
- Global deletion of a shared product is not exposed. A product can be removed from a warehouse when its stock and order state permit, preserving history. This matches the warehouse-scoped interpretation of deletion but should be explained to a reviewer.

## Verified PDF coverage

| PDF area | Current status |
| --- | --- |
| Signup/login; Admin, Manager, Staff; business and warehouse access | Implemented and tested. |
| Warehouse create, update, archive; multiple users and warehouses; transfers | Implemented and tested. Archive preserves records and history. |
| Products with code, category, quantity, unit price, supplier; stock levels and history | Implemented and tested. Warehouse-scoped removal is guarded. |
| Minimum levels and stock status | Implemented; zero-versus-low wording noted above. |
| Purchase and sales orders with automatic stock changes | Implemented for complete receipts and shipments; tested. |
| REST API with JWT | Implemented and tested; documentation can improve. |
| Background jobs, cache, inventory search/filter/page | Implemented; stock history and order lists now use server pagination. |
| Automated tests | Major flows have API tests and a Chrome flow check; both passed in this review. |
| README, sample seed, public repository | README and source seed exist; README accuracy, current demo, and public repository remain to finish. |

## Recommended order

1. Recheck SMTP delivery, improve API instructions, update time estimate, then publish the repository.
