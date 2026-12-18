# Plan: Leadrat-style lead management for the prototype

Status: **All five phases built** in the prototype (leads, rules, contact logging and scoring, site visits with location check-in and attendance, conversion to asset, reports and marketing spend). Everything stays dummy data and mock backend (no database, no real integrations).

## 1. How leads fit the current model

The prototype's core is **Asset → Zone → Employee**, with access following the current assignment, transactional changes and an audit log. Leadrat's core is **Lead → Salesperson → Site visit → Booking**.

**Recommended: a separate `Lead` module that feeds assets.**

```
Sources ──▶ Lead inbox ──▶ routing rules ──▶ Zone / employee ──▶ follow-ups, visits ──▶ Convert ──▶ Asset (existing flow)
 (portal, form,   dedupe +                                                            └──▶ Lost (with reason)
  ads, walk-in)   re-enquiry bucket
```

- A lead is an *enquiry*: cheap, many, often junk. An asset stays the managed case from spec D1.
- Converting a qualified lead creates an asset in the same zone and employee, reusing the existing transactional assign flow. The lead keeps a link to the asset.
- Leads get the **same access rules** as assets: Employee sees leads assigned to them, Zone Admin sees their zone, Super Admin sees all. Out of scope returns 404. Reassignment removes access at once.

*Alternative:* treat every asset as a lead (add source, score and pipeline fields to `Asset`). It's quicker, but it mixes junk enquiries with real cases and changes decision D1. Not recommended.

## 2. Phases

### Phase 1: Lead capture and inbox (~3 days)
- `Lead` entity: name, phone, email, source, campaign, requirement (type, budget, location), project of interest, status, score, zone, assignee, `reEnquiryCount`, `convertedAssetId`, `lostReason`.
- Sources (dummy): 99acres, MagicBricks, Housing.com, website form, Facebook/Google ads, walk-in, referral, channel partner.
- **Simulate incoming leads** button (Super Admin): generates a realistic batch from mixed sources, like a portal webhook.
- **Duplicate detection** on normalised phone/email. A repeat enquiry doesn't create a new lead: it goes to a **Re-enquired** bucket, appends a timeline event and raises `reEnquiryCount`.
- Pipeline statuses: `NEW → CONTACTED → QUALIFIED → VISIT_SCHEDULED → VISIT_DONE → NEGOTIATION → CONVERTED | LOST`, with a transition table like assets have.
- Screens: Leads list (filters, search), **Kanban board** with animated drag between statuses, lead detail with timeline.

### Phase 2: Assignment rules engine (~3 days)
- Rule = conditions (source, project, location/PIN, budget band) + action:
  - **Round robin** among a zone's active employees
  - **Percentage split** (e.g. 60/40), per project
  - **Specific person** or **Zone pool** (Zone Admin assigns by hand)
- Rules are ordered and have **Active / Inactive** toggles. The first matching active rule wins; no match goes to the Super Admin inbox.
- **Test a rule**: a dry run against a sample lead shows who would get it, without assigning.
- Every rule change is audited (who changed what, before/after). Manual reassignment keeps full history.
- Screen: Assignment rules (Super Admin; Zone Admin can see and edit rules for their own zone).

### Phase 3: Follow-up, contact and scoring (~3 days)
- The Call / WhatsApp / Mail buttons (already built) also show on leads. After a click, a quick **"How did it go?"** prompt logs an activity (connected, no answer, call back, not interested) and can set the next follow-up.
- WhatsApp **message templates** (intro, site-visit confirmation, brochure share) with fields filled from the lead.
- **First-response target**: a new lead not contacted within N minutes is flagged, and after a longer limit it's escalated to the Zone Admin (in-app notice).
- **Lead score** from simple rules: source quality, budget given, replied, visit done, recency (decays). Hot/Warm/Cold badge and sorting.
- Lead follow-ups join the existing Follow-ups page and dashboard panel.

### Phase 4: Site visits and field check-in (~2–3 days)
- Schedule a visit (date, project/property, assigned employee); reminders.
- **Check-in on the phone** using the browser's location service. It's compared with the property's coordinates and a radius (e.g. 200 m) and marked *Verified* or *Outside area*. Dummy coordinates around Bengaluru.
- Visit outcome (interested, needs another visit, not interested) moves the lead's status.
- Optional: clock-in/out attendance for field staff, and a "clock in before using the app" setting.

### Phase 5: Conversion and reports (~2 days)
- **Convert to asset** in one transaction: create the asset, assign the same zone and employee, link both records, audit both. Converted leads become read-only.
- **Mark lost** with a required reason (budget, location, bought elsewhere, not reachable, junk).
- Reports (in the dashboard style): conversion funnel, leads and conversion by source, response-time distribution, employee leaderboard, lost reasons. Campaign spend entered by hand gives cost per lead and cost per conversion.

## 3. Tests to add (same suite as the current 17)
- An employee can't see or open another employee's lead (404); reassignment removes access at once.
- The same phone from two sources produces one lead and one re-enquiry, not two leads.
- A round-robin over 30 leads gives each of 3 employees 10. A 60/40 split stays within tolerance.
- Inactive rules are skipped. A rule test makes no changes. Every rule edit is in the audit log.
- Conversion that fails half-way leaves no asset and an unchanged lead.
- Every role × every lead action matches an extended permission matrix.

## 4. Not included (later or real system only)
Real portal, Facebook and Google integrations; WhatsApp Business API sending; phone-system call logging; email sync; drip campaigns; property inventory and matching; post-sales (bookings, payment demands, collections, partner commissions); AI brochure import.

## 5. Decisions needed
1. **Model:** separate Lead module that converts to assets (recommended), or turn assets into leads?
2. **Scope of the first build:** Phases 1–3 (recommended, ~9 days of prototype work), or all five?
3. **Projects:** add a simple Project list (name, location, zone) so routing and visits can use it? Recommended yes, as dummy data.
