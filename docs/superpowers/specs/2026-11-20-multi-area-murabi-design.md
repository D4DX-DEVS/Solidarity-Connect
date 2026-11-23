# Multi-Area Murabi Admin — Design

20 Nov 2026 · Ilyas

A Murabi Admin is an area-level admin who manages 1 or more areas inside one district, sees each
area's report separately, and can one-click mark each area's report. Every mark records whether an
Area Admin or a Murabi Admin made it.

## Decisions

Murabi stays `role: 'group_admin'` + `adminKind: 'murabi'` (no new role enum). What changes: one
Murabi account holds a **list of areas** instead of one.

1. Area-level admins are the Area Secretary, Area President and Murabi, with the same powers. A Murabi
   logs in and works like an area admin.
2. The only difference: a Murabi holds 1–6 areas, all in the same district, and switches between them.
3. Inside each area a Murabi has every area function the Area Admin has today. Features behind an off
   flag (Baithul Maal, Meetings) stay hidden; their routes already use the same area scoping.
4. When creating a Murabi, the creator picks the district, then multi-selects the areas.
5. One Murabi per area. An area that already has an active Murabi cannot be given to another.
6. Area reports are shown per area; there is no combined Murabi total across areas.
7. Marking: the Murabi makes a one-click mark per area per month, not the full report form. Area
   admins can make the same mark. Every mark records who did it ("Marked by Area Admin" /
   "Marked by Murabi Admin"). What the mark stands for is pending the client (Q1).
8. State and district admins see which areas have a Murabi, who it is, and who marked each area.
9. Coordinator Admin is unchanged (single area, read-only on reports).

## Review resolutions (checked against the code, 20 Nov 2026)

| # | Conflict found | Resolution |
|---|---|---|
| R1 | Frontend table / E2E said the Murabi "fills report"; decisions say mark only | **Mark only.** Murabi never gets `canFill`; action item = "Mark" per unmarked area. |
| R2 | Mark stored twice (`murabiMark` form field and `MonthlyReport.mark`) | `MonthlyReport.mark` is the source of truth. Until Q1 is answered no form field is flagged; once a field is flagged in Setup, the mark endpoint also writes that answer. Editing the form never changes `mark`. |
| R3 | Meetings is hidden (`FEATURES.meetings` off) | Out of scope like Baithul Maal; no new touchpoint. |
| R4 | Matrix said Area/Murabi "manage members"; members add/edit is state-only today | Unchanged: Area Admin and Murabi **view** members in their areas (plus the in-district move rules that already exist). |
| R5 | Login picker merges Murabi into the Area Admin login (`listAccounts` dedupes by group) and the UI labels every area-level login "Area Admin" | Murabi becomes its own login card again, labelled **Murabi Admin**; Coordinator stays merged. |
| R6 | `POST/PUT /api/users` and the Admins page are state-admin only | District admins may create/edit **Murabi accounts in their own district only**; the Admins page opens to them with the role locked to Murabi. |
| R7 | Leader roles are edited only on the leader record and synced | Murabi creation goes through the existing `POST /users` → `applyAreaAccess` → `syncNewAccount` path; `murabiAreas` is access scope, never synced from other records. |
| R8 | Plan listed 3 direct `roleTag.roleDescription` readers | There are 5: `members.js` list filter (~l.89) and `memberViewError` (~l.433), `groups.js` (~l.49), `reports.js` (~l.33), `dashboardOverview.js` label. All move to `areasOf()` / `areaGroupIdsFor()`. |
| R9 | Mark vs edit window | The mark follows the report's edit window (`editState`: own month + 2, unlock by a higher level). |
| R10 | Area identity | An area = an anchor Group id + its name; scoping keeps today's rule (all groups in the district with that name, anchored, case-insensitive). The report `scopeKey` keeps using `areaOf()`'s anchor so Murabi and Area Admin share one document. |
| R11 | Login endpoint names | DOB login (`/auth/login/verify-dob`, `/login/select-account`, `/auth/me`, `/switch-account`) — all return `murabiAreas`. |

## Data model

### User (`solidarity-api/src/models/User.js`)

```js
// Areas a Murabi Admin manages. Each entry = one area (anchor group + its name).
murabiAreas: [{
  _id: false,
  group: { type: ObjectId, ref: 'Group', required: true },
  name:  { type: String, trim: true, required: true }
}]
```

- Required (1..`MAX_MURABI_AREAS` = 6, in `src/config/features.js`) when `adminKind === 'murabi'`,
  no duplicate groups, every group in `user.district`. Validated in the route (needs DB lookups).
- `user.group` and `roleTag.areaId/roleDescription` point at the first area, so legacy code and the
  login picker keep working.
- Index `{ 'murabiAreas.group': 1 }`.

### MonthlyReport (`src/models/MonthlyReport.js`)

```js
submittedByKind:  { type: String, enum: ADMIN_KINDS_FOR_REPORTS },   // 'state'|'district'|'area'|'murabi'|'coordinator'
lastEditedByKind: { type: String, enum: ADMIN_KINDS_FOR_REPORTS },
history[].byKind: { type: String, enum: ADMIN_KINDS_FOR_REPORTS },
mark: { value: Boolean, by: ObjectId<User>, byKind: 'area'|'murabi', at: Date }
```

Old reports have no kind; the UI falls back to the populated user's current kind. History action
gains `'marked'` / `'unmarked'`.

### ReportForm field

`murabiMark: Boolean` on area-form fields (Setup flag, at most one) — R2.

## Scoping

```js
export const areasOf = (user) => {            // [{ group, name }]
  if (user?.adminKind === 'murabi' && user.murabiAreas?.length) return user.murabiAreas;
  const name = user?.roleTag?.roleDescription;
  return name ? [{ group: user.roleTag?.areaId || user.group?._id || user.group, name }] : [];
};
export const areaGroupIdsFor = async (user, { only } = {}) => { /* union over areasOf, `only` narrows to one */ };
```

- `only` narrows to one area (area switcher); the server re-checks it is in the list.
- The D1 shim falls back to mingo for `$in` with RegExp values (no SQL push-down) — supported.

## Reports

- `reportScopeFor(user, { area })` — Murabi: `areas: [{ id, name }]` + the selected area's scope
  (default first), `canFill: false`, `canMark: true`. Area admin proper: `canMark: true` too.
- `GET/PUT /mine?area=`, `GET /status?area=`, `GET /consolidated` (Murabi: one row per own area, no
  grand total), `scopeCovers` gains the `areas` case.
- `POST /api/monthly-reports/mark { area, year, month, value }` — Murabi own areas, area admin own
  area; respects the edit window.
- Every save stamps `*ByKind`.

## Oversight

- Admins page: Areas column (chips) for Murabis, "Murabi Admins" filter.
- Master Data → Areas: Murabi column + "No Murabi" filter.
- Consolidated: "Marked by Area / Murabi Admin" badge + name per area row; history shows kind; Excel
  column "Marked by".
- Dashboard (state/district): "Areas without a Murabi: X of Y" with Assign Murabi.
- `GET /api/groups/areas?district=&murabi=none` — areas with their Murabi (active accounts only).

## Phases

1. **Multi-area accounts and scoping** — model, `areasOf`/`areaGroupIdsFor`, 5 readers, users API
   (district admin for Murabi), `/groups/areas`, auth payload, login card, Admins page picker +
   Areas column, area switcher on lists, migration script.
2. **Reports per area + marking** — scope with areas, `/mark`, kind stamps, My Report area chips,
   consolidated per-area cards, kind badges, Excel, dashboard action items.
3. **Oversight views** — Areas panel column + filter, "Areas without a Murabi" card, marked-by counts.

## Tests

- `areaGroupIdsFor`: Murabi with 3 areas = union; `only` outside list = []; area admin unchanged;
  anchoring (ALAPPUZHA ≠ AMBALAPPUZHA).
- `reportScopeFor` / `scopeCovers`: Murabi covers each own area, not a 4th area in the district,
  never district/state reports.
- `canFill`: area admin yes, Murabi no; mark: Murabi own area yes, other area no, coordinator no.
- Marking stamps `byKind`; a later area-admin edit stamps `lastEditedByKind: 'area'`.
- User validation: other-district area, >6, empty, area held by another active Murabi (409),
  district admin outside own district — all rejected.
- E2E on a throwaway local mongod (never the live Atlas DB).

## Open questions

| # | Question | Answer |
|---|---|---|
| Q1 | What does the one-click mark stand for? | **Pending client.** Both Area Admin and Murabi can make it. |
| Q2 | More than one Murabi per area? | No. |
| Q3 | Max areas per Murabi | 6 |
| Q4 | Area Admin and Murabi editing the same month | Murabi does not fill the form; one click marks it. |
| Q5 | What a Murabi sees | Same as Area Secretary / President, per area, with an area switcher. No district view. |
| Q6 | Unit leaders and other area functions | Yes — every area function, same login flow as area admins. |
