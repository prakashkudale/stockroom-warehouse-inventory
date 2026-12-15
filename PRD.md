# Warehouse Inventory System

## 1. What we are building

A business can see what it has in each warehouse, move products between warehouses, receive supplier orders, and ship customer orders. Team members can work in the same warehouse while the system controls what each person can do. Every change to stock has a history entry so the team can explain how it reached the current count.

The Praella assignment sets the features and submission requirements. The detailed rules in this document are our choices for how those features should work. We will build and check one stage at a time. The first stage covers sign-up, team access, and warehouses.

## 2. Accounts, teams, and warehouses

- A person who signs up to start a new business account creates an organization and becomes its first Admin. An organization represents one business.
- An Admin can invite someone by email address and choose their role and warehouses. The invited person signs in or creates an account with that email address and accepts the invitation. The Admin can change or remove access later. Each organization must keep at least one Admin.
- An organization can have several warehouses. Several team members can work in the same warehouse. Admins can access all warehouses in their organization. Managers and Staff can access their assigned warehouses.
- The server checks access on every request, including searches, history, order details, and background job results. A person cannot see another organization's data even if they know a record's address or number.
- Users can sign in and sign out. Passwords are stored in a protected form. The app and other systems use a sign-in token to make requests. Expired tokens are rejected.

| Action | Admin | Manager | Staff |
| --- | --- | --- | --- |
| Invite teammates and set their access | Yes | No | No |
| Create, rename, or remove warehouses | Yes | No | No |
| View warehouse stock and movement history | Yes | Assigned warehouses | Assigned warehouses |
| Create a product | Yes | For an assigned warehouse | No |
| Edit a product's shared name, code, category, price, or supplier details | Yes | No | No |
| Add or remove a product in a warehouse and set its minimum stock level | Yes | Assigned warehouses | No |
| Record routine stock arriving or leaving | Yes | Assigned warehouses | Assigned warehouses |
| Correct a stock count after checking it in person | Yes | Assigned warehouses | No |
| Transfer stock between warehouses | Yes | Access to both warehouses | No |
| Create, confirm, receive, dispatch, or cancel orders as applicable | Yes | Assigned warehouses | No |
| Submit bulk stock corrections | Yes | Assigned warehouses | No |

**How we check it.** An Admin creates two warehouses and assigns a Manager and a Staff member to one of them. They can both see that warehouse. The Manager can edit its inventory. Staff can record a delivery but cannot correct the count or delete a warehouse. A user from a different organization cannot open either warehouse.

## 3. Products, stock, and movement history

- A product has a name, a unique product code within its organization, a category, a unit price, and supplier details. The product code is also known as a SKU. Each warehouse that stocks a product uses the same product details.
- Categories come from an Admin-managed list for the business. Product forms use a required dropdown. Admins can add, rename, deactivate, and reactivate categories. Duplicate names are rejected regardless of letter case or extra spaces. Renaming updates linked products. Inactive categories stay on existing products but cannot be newly assigned. Existing free-text categories are moved into this list without losing product records.
- Review each new form for shared values that need a managed dropdown. Add each master with its permissions, duplicate checks, inactive choices, empty state, and effects on existing records.
- Suppliers and product units are Admin-managed lists under Master data. Product forms require selections from both lists. Suppliers have a name and optional contact details. Units have a clear name such as Piece, Box, or kg. A product price is for one selected unit. This step provides no unit conversion.
- Suppliers and units follow the category rules for duplicate names, renaming, inactive choices, and separate businesses. Existing supplier text becomes supplier records. Existing products with no recorded unit show Unit not set until an Admin chooses one during editing. Do not guess a unit or change an existing quantity to infer one.
- Before adding stock, define restrictions for changing a product's unit after quantities or order history exist. A change must never silently reinterpret an existing stock count.
- Each warehouse has its own quantity and minimum stock level for the product. The inventory page shows the units physically in the warehouse, the units reserved for confirmed sales orders, and the units still available. Available units equal physical units minus reserved units.
- Opening stock can be entered once per product and warehouse by an Admin or assigned Manager. Staff can view quantities and history. A product must have a stock unit. Quantities and minimum levels allow zero and up to three decimal places, with a maximum of 999,999,999.999. Store them as whole thousandths to preserve decimal amounts. Review opening quantities before confirming. Save the quantity, product assignment, and history together. Retrying a save must not add stock again.
- Opening history preserves the product name, code, unit, count, person, and time at entry. Missing opening stock is different from a recorded zero balance. Minimum levels can be changed with protection against conflicting edits. A product's stock unit cannot change after opening stock, including a zero opening. Opening entries cannot be overwritten. Later count corrections will provide a separate flow with a reason.
- Opening quantities, deliveries, shipments, count corrections, and transfers all create history entries. A history entry records what changed, by how much, in which warehouse, when, and who made the change. Include the order or transfer reference when there is one. Count corrections require a reason.
- Routine stock receive and stock out are available to Admins and to Managers and Staff assigned to the warehouse. Opening stock must already be recorded, even if it is zero. Require a positive quantity, a reason, and an optional reference of up to 100 characters. Support up to three decimal places. Show the resulting physical count before confirmation.
- Save each movement and its history together. Preserve the before and after counts and snapshots of product name, code, unit, and actor name. Retrying the same save returns the original result without moving stock again. Reject conflicting reuse of a save reference, stale stock revisions, and stock out above physical quantity minus reservations. Receipts cannot exceed the supported quantity limit. Routine movements do not replace the later count-correction flow.
- A transfer subtracts stock from the source and adds it to the destination in the same operation. Both changes and the history are saved together. The source and destination must be different, and the source must have enough available units. If the transfer fails, both counts stay as they were.
- Transfers are completed immediately by an Admin or a Manager with current access to both active warehouses. Staff cannot transfer. Require opening stock for the product in both warehouses so an unknown destination count is never treated as zero. The dialog links to destination stock setup when needed. Both locations use the same product unit and keep their own minimum levels.
- Transfers are completed immediately by an Admin or a Manager with current access to both active warehouses. Staff cannot transfer. The source must have opening stock. When the destination has no opening count, the same transfer form must ask the user to explicitly confirm zero or enter the actual starting quantity and destination minimum. Never assume zero automatically. Save the destination opening entry and transfer together, or neither. Existing destination counts cannot be overwritten through this flow. Removed products must be restored first. Both locations use the same product unit and keep their own minimum levels.
- Show both before and after counts before confirming. Check both stock revisions, available source stock after reservations, and the destination quantity limit. Save both changes and one shared transfer history record in one transaction. Show that record as Transfer out in the source history and Transfer in in the destination history, with the same reference, reason, person, and time. Repeated saves must not repeat the transfer.
- The system rejects invalid data, including duplicate product codes in the same organization, negative prices, negative minimum levels, and movement quantities of zero or less. A correction that would reduce physical stock below reserved stock is rejected. If two people try to use the last available units at the same time, only requests the stock can cover succeed.
- Low stock appears when physical stock is below the warehouse's minimum. With a minimum of five, five units is enough and four units shows a low-stock flag.
- Admins can remove a warehouse once its stock is zero and it has no open orders. Admins and Managers can remove a product from a warehouse under the same conditions for that product. Removal hides the record from active use and keeps its history readable.
- Warehouse product removal is available to Admins and assigned Managers when physical and reserved stock are zero. Pending assignments with no opening entry can also be removed. Require current assignment and stock revisions. Keep the assignment and stock records, hide the product from active stock and new opening choices, and reject all stock changes while it is removed.
- Removed products can be restored by an Admin or assigned Manager from the Removed Products section. Preserve quantities, minimum levels, units, and history. Do not repeat opening stock. Removal and restoration invalidate stock forms opened before the change. Preserve audit events for both actions.
- Admins can select archived warehouses in Warehouse Stock to read their history. Archived warehouse views cannot change stock or restore products. Open-order removal checks must be added and verified with the Orders stage.

**How we check it.** Start with 20 pairs of shoes in Main. Transfer eight to Dispatch. Main shows 12, Dispatch shows eight, and the movement history links both changes. Try to transfer 13 more from Main. Both counts stay the same and the app explains that there are too few units.

Count correction is available to Admins and assigned Managers for products with opening stock recorded. Enter the total physically counted, a required reason, and an optional reference. Zero and up to three decimal places are allowed within the quantity limit. Review the recorded count, actual count, difference, and reserved quantity before confirmation. Reject matching counts, counts below reserved stock, conflicting revisions, and unauthorized requests. Update the quantity and immutable correction history together. Retry the same save without changing stock again. Corrections preserve the minimum level, reserved quantity, product unit, and all previous entries.

## 4. Supplier and customer orders

Stock In starts by asking where the goods came from. Purchase Order Delivery lists only confirmed orders containing the selected product in the selected warehouse and uses the complete order-receipt flow. Customer Return and Other Arrival require a reason and an acknowledgement that the goods are not a purchase-order delivery. Save the arrival type in manual movement history. Only Admins and assigned Managers can receive purchase orders. Staff can record manual arrivals in assigned warehouses.

Manual stock-in requests must explicitly identify Customer Return or Other Arrival. The manual endpoint cannot accept Purchase Order as an arrival type. Existing manual history remains unchanged when upgrading. This choice-based flow reduces accidental double entry, but cannot infer whether an incorrectly described Other Arrival belongs to a purchase-order delivery.

The first purchase-order step covers creating, editing, reviewing, and cancelling drafts. Admins can manage all business purchase orders. Managers can manage orders for assigned active warehouses. Staff cannot manage purchase orders.

Purchase confirmation locks the draft without changing stock. Before confirmation, recheck the active warehouse, supplier, products, and stock units. A confirmed order can be cancelled before receipt. It cannot be edited.

Receipt applies the complete confirmed order at once. Require opening stock for every product in the order warehouse, matching product units, active warehouse product assignments, and enough room under the stock limit. Show current and resulting counts for every line and require the user to acknowledge that all goods arrived. Check both the order revision and each stock revision again when saving.

Save all quantity changes, receipt records, order status, and audit events in one transaction. A failure on any line leaves all counts and the order unchanged. Repeated or competing receipt submissions receive the order only once. Receipt preserves existing reservations and minimum levels. Received orders cannot be edited or cancelled. History shows the purchase order reference, before and after counts, person, and time for each product. A previously confirmed commitment can be received if its supplier is later made inactive, provided the stock checks still pass.

Each draft uses one active supplier and one active warehouse, with one to fifty distinct product lines. Products must belong to that supplier, have an active stock unit, and not be removed from the selected warehouse. Each line has a positive quantity with up to three decimal places and a nonnegative unit price with up to two decimal places. Default the price from the catalog and allow editing it. Reject stale unit selections.

Calculate line totals on the server using exact amounts, rounding each line to the nearest cent with half cents rounded up. The order total is the sum of rounded lines. The maximum order total is 999,999,999.99. Currency, tax, and delivery charges are not configured in this step. Record product names, codes, and units on order lines so existing drafts can be reviewed later.

Drafts have a business-specific order number, optional supplier reference and notes, and protection against duplicate creates and conflicting edits. Saving, editing, and cancelling drafts do not change stock. Cancelled orders keep their lines and cannot be edited. Open drafts block removal of their warehouse and products and prevent changes to the product unit. Confirmation and stock receipt are separate later steps.

An order belongs to one warehouse and can contain several products. Each line has a product and a positive quantity. For this project, the whole order is received or shipped together.

| Order type | What the team does | What happens to stock |
| --- | --- | --- |
| Purchase order | Create the order and mark it received when the goods arrive | Each line adds stock and creates an inbound history entry on receipt |
| Sales or dispatch order | Create the order, confirm it, then mark it shipped | Confirmation reserves all the units. Shipping subtracts the physical stock, clears the reservation, and creates outbound history entries |
| Order cancelled before receipt or shipment | Cancel the open order | Any sales reservation is released. Physical stock stays the same |

- If any line cannot be reserved or completed, the order stays in its previous state and none of its lines changes stock. The app identifies the problem so the user can resolve it.
- Users can edit drafts. To change a confirmed sales order, cancel it and create a new one. Completed and cancelled orders remain visible in the order history.
- Receipt, shipment, and the corresponding history entries are saved together. Submitting the same receipt or shipment again leaves stock unchanged.

**How we check it.** Dispatch has eight pairs. Confirm a sales order for five. It now shows eight physical, five reserved, and three available. Ship the order and check that it shows three physical, zero reserved, and a low-stock flag if the minimum is five. Submit the shipment again and check that the count and history stay the same. Use a separate confirmed order to verify that cancelling releases its reservation.

## 5. Desktop screens and access for other systems

- Provide desktop pages for sign-up and sign-in, team access, warehouses, inventory, transfers and movement history, purchase and sales orders, and bulk stock updates. Show the next action available to the user's role, with clear messages for empty lists, loading, success, and errors.
- Build the server in Node.js with Express or NestJS, as required by the assignment. Provide a REST API, which is the set of web addresses the desktop app and other systems use to read and update data. Document how to sign in and show sample requests for the main tasks.
- Let users search inventory by product name or code, filter by warehouse, category or low-stock status, and view results page by page. Apply access checks before returning results and totals.
- Keep a short-lived copy of frequently read data to speed up repeated requests. Keep those copies separate where access differs and refresh affected results after stock, product, or access changes.
- Let an Admin or Manager submit a large batch of stock corrections and continue working while the server processes it. The app shows whether the batch is waiting, running, complete, or failed, with a reason if it fails. A batch saves all its changes together or saves none. Trying the same batch again after interruption must apply each change only once.

**How we check it.** Find the same product through search, filters, and page navigation. Submit a bulk update and see its status and final quantities. Submit a batch with one invalid row and check that no quantities changed. Check that updated quantities appear when reopening the list and that search never reveals an unassigned warehouse.

## 6. Look and feel

- Use wide order dialogs on desktop with a fixed header and action footer. Keep scrolling inside the form body. Product rows become labeled cards on phones and must not require sideways scrolling. Check fields, totals, and Save and Cancel actions with multiple rows at 320, 390, 768, 1024, 1440, and 1920 pixels in both themes.

Customers are an Admin-managed list with a required name and optional contact details. Prevent duplicate names regardless of letter case or extra spaces. Admins can rename, deactivate, and reactivate records with protection against conflicting edits. Managers may read the list for sales-order selection. Staff cannot access customer records.

- Use clean page URLs. Keep selected business and warehouse in user-specific tab session preferences and browser history, without adding their IDs to the address bar. Refresh and Back/Forward must restore the current selection. Validate any restored business against the signed-in user's memberships and enforce warehouse access on the server. Clean older links containing organization and warehouse query parameters after restoring permitted selections.

- Follow the Gemini Canvas reference for both Frosted Pearl and Obsidian Aurora. Use translucent panels, softly shaded backgrounds, Plus Jakarta Sans, and cyan-to-indigo actions. Start with the device theme and remember the user's choice.
- Compare visual changes with the live Canvas. The React ZIP provides reusable frontend examples, but some of its screens differ from the live preview. Preserve the full-width workspace and full-page account layout requested for this app. Use the Canvas styling for forms and dialogs. Keep real email verification and assigned roles when connecting the design to the server.
- Help people create passwords with a live character count, a show or hide control, and a matching confirmation field. Apply the same password rules to new Admins and invited teammates.
- Use the full browser width at every stage. Keep navigation and the current business on the left, search and account controls at the top, and page actions beside the title. Show warehouses as cards with their code, city and access details. Keep team members in a table with a detail panel. On phones, move navigation above the content. Check every new page in both themes.
- Give stock movements a visual pattern of their own. Show the source and destination side by side for transfers, with a preview of the resulting counts before the user confirms. In movement history, show where the product came from, where it went, and how many units moved.
- Use quick, subtle motion for opening a detail panel, moving between steps, or showing that an action completed. Honor the device setting for reduced motion and show the same status as text. [W3C guidance on motion](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html)
- Make forms and tables usable with a keyboard. Show which item has keyboard focus. Use clear labels, readable text, and enough contrast. Give every status a text label so people can understand it without relying on color.
- Design the screen for loading, no items yet, no search matches, missing access, and errors. Keep ordinary form entries when a save fails and show what the user can do next. Ask for confirmation when removing a warehouse or cancelling an order, and name the record and consequence in the message.

## 7. Security rules

- Protect passwords using a standard way to store them without keeping the original password. Limit repeated sign-in attempts. Use the same sign-in error for an unknown email address and a wrong password. [OWASP sign-in guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) and [password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- Protect sign-in tokens in the browser. Use encrypted connections when hosted. End the session on sign-out and reject expired sessions. Check that browser requests that change data came from the app. [OWASP browser session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [guidance on protecting browser requests](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- Check the person's current business, role, and warehouse access on the server for every action. For an action that involves several records, check each one. Once an Admin removes warehouse access, a tab already open or a link saved earlier can no longer use it. Check access again before a queued job changes stock. [OWASP permission guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
- Make invitations expire, usable once, and tied to the intended email address. Verify that the person controls the email address before granting access. Allow Admins to cancel or resend an invitation. Resending makes the old link unusable.
- Check submitted data on the server even when the form has already checked it. Set sensible limits on text, quantities, list size, and bulk updates. Treat user-entered text as text when displaying it or saving it. [OWASP guidance on checking input](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)
- Record important actions such as role changes, denied access, and stock corrections. Keep passwords, sign-in tokens, invitation links, and private settings out of logs and the public repository. Show users a clear error while keeping private system details in restricted logs. [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)

## 8. Situations we will check before calling a stage done

| Stage | Situation | Expected result |
| --- | --- | --- |
| **1. Accounts and warehouses** | Duplicate sign-up, wrong password, expired session, or an old invitation link | The app explains the next safe step. No duplicate account, business, or membership is created. An invitation cannot be accepted twice or by the wrong account. |
| **1. Accounts and warehouses** | A person starts with no warehouse access, loses access in an open tab, uses a link for another business, or tries to remove the last Admin | The app explains how to get access where appropriate. Private data stays hidden, writes are refused, and the organization keeps an Admin. |
| **1. Accounts and warehouses** | Two teammates edit the same warehouse or the connection drops during a save | An older form cannot silently overwrite a newer edit. After a lost connection, the app checks whether the save went through before offering to retry. |
| **2. Products and stock movements** | A product code differs only by letter case or outer spaces. A quantity is invalid, or two people try to take the last units | Matching codes are treated as duplicates in that business. Invalid amounts are refused and only requests the available stock can cover succeed. |
| **2. Products and stock movements** | Someone transfers to the same warehouse, corrects stock using an old count, or the transfer fails while saving | The app asks the user to correct or refresh the entry. A failed transfer leaves both counts and history as they were. |
| **2. Products and stock movements** | Stock reaches the exact minimum or someone tries to remove a warehouse that still holds stock | The low-stock flag appears only below the minimum. Removal is refused and the app explains what must be cleared first. |
| **3. Orders** | One line has too little stock, a product or warehouse becomes unavailable, or an order is shipped twice | The order cannot partly reserve or ship. The app identifies the problem. Repeating a completed action leaves quantities and history unchanged. |
| **3. Orders** | One person tries to cancel while another tries to ship. Someone tries to remove a warehouse with an open order | Only one order action succeeds. Stock and reservations match the outcome. The warehouse stays active while its orders are open. |
| **4. Larger inventories and submission** | Filters yield no matches, the user loses access while viewing a list, or stock changes in another session | The list offers a way to clear filters. The next request respects current access and returns quantities consistent with saved changes. |
| **4. Larger inventories and submission** | A batch has bad rows, a count changed after the batch was prepared, access was removed, or work stops before the result appears | Show a clear result on reopening the page. If the batch cannot safely apply, save none of it. Retrying a completed batch leaves stock unchanged. |

For each stage, check the ordinary flow and the likely failures through the desktop app. Add automated checks for access, stock counts, and actions that can be submitted twice or by two people at once. For each failed action, confirm that the user knows what happened and that the saved data matches what the app shows.

## 9. Build plan

### Stage 1 screen walkthrough

1. **New Admin.** Create a business account, land on the empty warehouse list, and add the first warehouse. The active business stays visible in the header. The new warehouse appears once after saving. If the save fails, the warehouse form keeps the entered details and explains how to recover.
2. **Invited teammate.** Open the invitation, sign in or create an account for the invited email address, then review the business, role, and warehouse before accepting. A Staff member lands on a list of their assigned warehouses. An expired link tells them to ask an Admin for a new one. A person signed in to a different account can switch to the invited account.
3. **Access removed.** If a teammate opens an old link after losing access, show a short explanation and a link back to their own warehouse list. If that list is empty, direct them to an Admin. A link to another business returns a generic unavailable message without naming the business or warehouse.

The Stage 1 preview uses example accounts to walk through these paths before we build them. Verify access changes, invitations, and warehouse edits against the checks above during implementation.

| Stage | Build | Finish when |
| --- | --- | --- |
| **1. Accounts and warehouses** | Set up the app and database. Build sign-up, sign-in, invitations, warehouse creation and editing, and the access rules. | Two users can work in one shared warehouse through the desktop app. The server denies actions outside each user's role or warehouse access. |
| **2. Products and stock movements** | Add inventory, opening stock, routine movements, count corrections, transfers, movement history, low-stock flags, and final removal rules. | The transfer and low-stock examples work. Tests cover access, invalid quantities, competing stock requests, transfer failure, and removal with stock or history. |
| **3. Orders** | Build purchase receipts, sales reservations, shipments, and cancellation. | A reviewer can complete both order types through the app. Tests cover insufficient stock, repeated completion, failed orders with several products, and releasing reservations. |
| **4. Larger inventories and submission** | Finish search, filters, pages, faster repeated reads, background jobs, sample data, and instructions. | Job failure and retry checks pass. A fresh setup using only the README can run the app, load sample data, and complete the demo. |

Each stage includes the server, database, desktop screens, and automated tests needed for its flows. We will move to the next stage after the current stage's checks pass. Any behavior that depends on a later stage, such as checking open orders before warehouse removal, must be verified when that dependency is built.

## 10. Submission checklist

- Public GitHub repository link.
- `README.md` with the project summary, tools and versions, major libraries, installation steps, settings, database setup and updates, commands to run the app and tests, and deployment instructions if hosted.
- A short README section describing our approach, what we liked and disliked, challenges, time spent, and any remaining work.
- Sample data for an independent demo, including two organizations to verify access, users with different roles, and warehouses with enough stock to try transfers and orders.
- Automated tests for the major flows, desktop screens a reviewer can use, and instructions for calling the API.
