# Move in from a CRM

Open **More → Move in from a CRM** in Coffer. Choose where you are moving from, add your export files, preview them and compare totals before anything changes. The installation checklist links to ordered guides for all six incumbents. The configured CSV report reference below was checked against vendor documentation on 17 October 2026; the supported Neon and Givebutter reads and Zeffy history door are described separately below.

These are the report layouts Coffer reads. Your account may label a column a little differently; Coffer matches common variants. The review lists every filled column it cannot use, so nothing is dropped without you seeing it. Record IDs stay as text, including leading zeroes. Coffer reads uploaded files itself and never asks for your CRM password. The optional Neon and Givebutter read forms use a supplied API key for that read only; the key is not retained.

## Export steps at a glance

| Moving from | File 1: people | File 2: gifts | Optional |
| --- | --- | --- | --- |
| Little Green Light | **Constituents → All constituents → Export results → Customize**; select fields, then **Save Export** as CSV | **Home → Reports → Gift&#47;Pledge Reports → Full Export -- CSV**; edit a copy for all years, then **Save Export** | Constituent search → **Export results → Customize → Relationships (csv only)** |
| Bloomerang | **Reports** → new **Constituent** report → **Export** | **Reports** → new **Transactions** report, all dates → **Export** | **Reports** → **Notes** report |
| Raiser's Edge NXT | Database view → **Export** → **New export** → **Constituent** type, one row per record, **Include header** → **Export now** as CSV | Same with the **Gift** export type | Relationships export |

Upload all the files for one move-in together. The columns to select for each are in the sections below.

## Files and common rules

Upload the constituent report and the matching gift report together, including every constituent that gifts, credits, pledges or relationships point to. CSV files need UTF-8 text with a header row. In an XLSX workbook every sheet is read. One move-in takes up to 20 files, 16 MB in total, 100,000 rows and 256 columns: about 10,000 donors with 80,000 gifts. ZIP backups, old XLS files, PDFs and formulas without saved values cannot be read: save a plain CSV or XLSX report instead. Keep IDs and ZIP codes as text in Excel.

**Bigger than that?** Split the gift report by year and move the years in oldest first. Upload `constituents.csv` again with each year's gift file (the relationships report only with the first). Donors and pledges an earlier move-in brought are found by their CRM ID, never copied, and each year's gifts and pledge payments attach to them. A payment whose pledge is in a later year's file is named in the review: keep that Pledge row in the file, or move that year in first. Each move-in's totals check compares that move-in's files with the same gifts in Coffer, donor by donor.

**How a large move-in runs.** Coffer reads and checks every file first, against what is already in Coffer, and shows the totals. Anything that would stop the move-in part-way (a soft credit repeated for the same gift and person, a gift Coffer already holds with other details) is named in this review with its file and row, not discovered later. When you press **Move these records in**, it moves the records in parts of about 800 (donors first, then relationships, pledges, gifts, soft credits and notes). The journal shows how many parts are in; press **Continue** until it says **Moved in**. You can leave between parts: nothing is applied twice. When the last part is in, Coffer adds up the gifts it now holds from this move-in and compares them with your files by year, fund and donor (**Totals check**). Press **Check totals again** at any time before you switch over.

Dates accept `YYYY-MM-DD`, US `MM/DD/YYYY`, or actual Excel date cells; four-digit years and real calendar dates are required. Dollar amounts accept plain decimals, `$`, and conventional thousands separators, with at most two decimal places. Currency conversion is outside this importer; export one currency matching Coffer's ledger. Refunds, negative adjustments, securities, in-kind gifts, recurring schedules, and unrecognized transaction types require separate review, rather than being converted into received cash.

Column matching ignores capitalization, spaces and punctuation, and accepts the column names listed in this guide. Do not rename an unrelated column to make it match. Select one primary address/email/phone. Full name is preferred; first/middle/last name columns are joined when no full name is supplied. Conflicting donor values for one ID are errors. For LGL, the constituents report supplies the donor names; names repeated in gift and relationship rows are descriptive labels and do not conflict with or replace those names. Household membership needs both a household ID and a household name from the export; names alone are never used to merge families. When the export has no household columns, people linked as **Spouse**, or who share one mailing address (street, unit and ZIP), become one household; organizations never join one. A household never joins one already in Coffer because the names match: when the name is taken, the imported one is numbered (for example *Ana and Sam Rivera (2)*).

## Little Green Light

Use a **Constituents** report for constituent rows and a **Fundraising** report for gift rows. LGL documents the distinction and customizable labels in [Generating custom reports](https://help.littlegreenlight.com/article/126-generating-custom-reports-from-the-constituents-or-fundraising-tab). The gift `Full Export -- CSV` template is a starting point; review its date range and selected fields using [Common reports](https://help.littlegreenlight.com/article/128-common-reports-and-how-to-create-them). A [Comprehensive Export](https://help.littlegreenlight.com/article/459-create-a-comprehensive-export-of-your-database) is a ZIP of CSV files: extract and inspect the relevant files first; the ZIP itself is not accepted.

Select these fields in the report; custom labels may use the listed aliases:

| Report | Required columns | Additional mapped columns |
| --- | --- | --- |
| Constituents | `LGL Constituent ID`, `First Name`/`Last Name` or `Name` (organizations: `Org Name`) | `Middle Name`, `Is Org`, `Email Address`, `Phone Number`, `Address Line 1`, `Address Line 2`, `City`, `State`, `Postal Code`, `Country`, `Note` |
| Fundraising | `LGL Gift ID`, `LGL Constituent ID`, `Gift Type`, `Gift Date`, `Amount` | `Fund`, `Campaign`, `Payment Type`, `Gift Notes`, `LGL Parent Gift ID`, `Deductible Amount`, acknowledgment fields below |

**Names come from the constituents report.** Keep `Constituent Name` in the gift and relationship files: it is a descriptive label, so `Tyler Campbell` there does not conflict with `Tyler M. Campbell` in the constituents report. `Related Constituent Name` and LGL’s `Sort Name` are also descriptive. Coffer links records by their constituent IDs, independent of file order or filenames. Include every referenced person in the constituents report; labels in the other reports cannot create a donor. Different nonempty names for the same ID within constituent rows still block the move-in and identify the row to correct. A full name column in the constituents report takes precedence over separate first/middle/last columns; without one those parts are joined.

LGL explicitly documents constituent/gift IDs and `Parent Gift ID` for pledge payments in [Mapping pledges](https://help.littlegreenlight.com/article/295-mapping-pledges). `Gift` rows become received gifts, `Pledge` rows become commitments, and `Installment` rows become scheduled amounts only. An installment needs its source installment/gift ID, parent pledge ID, due date, and amount. No installment schedule is guessed from frequency; export explicit scheduled rows. A gift linked to a pledge remains one received gift.

For recognition, [Related gifts](https://help.littlegreenlight.com/article/105-gift-entry-soft-credits-and-other-related-gifts) explains selecting the `Related Gifts` field and increasing its Count. Supply one credit per row with the credited constituent ID, credit amount, and original received gift ID (`Related Gift ID`, `Original Gift ID`, or the parent gift field). `Soft Credit` rows never enter cash totals. Names or bundled related-gift text alone cannot establish a reliable reference and remain unmapped.

For LGL's [Relationships report](https://help.littlegreenlight.com/article/454-reporting-on-relationships), start with the constituent search, click **Export results**, then choose **Relationships (csv only)** in **Customize → Report Template**. This is a fixed template; its fields cannot be customized. Coffer needs both constituent IDs (`LGL Constituent ID`, `Related Constituent ID`) and `Relationship Type` on each relationship row. Inspect the CSV headers and preview: custom report labels may differ, and names alone cannot establish a relationship. LGL has no household ID of its own: it keeps a couple as a **Spouse** relationship, so Coffer turns each spouse pair, and people at one mailing address, into one household named after its people (for example *Ana and Sam Rivera*). LGL's `Is Org` column keeps organizations out of households. Upload the relationships report to bring spouses in. Spouses who share one email address both move in as separate people in their household, each retaining the address and their own consent.

The LGL gift report can hold pledges, pledge payments and soft credits in the same file. A `Pledge` row becomes a pledge; its `Campaign` and `Payment Type` are kept in the pledge's note. A `Gift` row with `LGL Parent Gift ID` pays off that pledge. A `Soft credit` row with `Related Gift ID` recognizes its constituent for the original gift; its date, fund and campaign repeat the original gift's, so the original gift keeps them and the money is counted once.

### LGL source confirmations and limits

Checked against official LGL documentation on 18 October 2026:

- [Custom reports](https://help.littlegreenlight.com/article/126-generating-custom-reports-from-the-constituents-or-fundraising-tab) confirms configurable column labels and defines `Sort Name` as last name followed by first name for people, or the organization name. Coffer recognizes that header as a label and does not parse it into a donor name. [Constituent name information](https://help.littlegreenlight.com/article/69-constituent-name-information) confirms distinct first, middle and last name fields and an optional middle-name display setting. It does not specify whether every gift export’s name includes the middle name.
- [Common reports](https://help.littlegreenlight.com/article/128-common-reports-and-how-to-create-them) confirms that the gift Full Export includes constituent names and contact information and initially covers the current fiscal year. Its published example does not provide a complete CSV header row. The [Reporting 101 handout](https://www.littlegreenlight.com/wp-content/uploads/2024/05/LGL-Training_-Reporting-101.pdf), pages 20, 24 and 45, confirms constituent and gift templates, the constituent ID and `Preferred Email`. Coffer also accepts `Email Address`, `Primary Email` and `Primary Email Address`; these aliases are accepted report labels, not a claim that every template emits them.
- [The accounting export guide](https://help.littlegreenlight.com/article/169-working-with-quickbooks-and-lgl) identifies `LGL Gift ID`, `LGL Constituent ID`, gift date, amount and payment type, and uses `Tax Deductible Amt` for the deductible value. Coffer accepts that label as well as `Deductible` and `Deductible Amount`. [Gift field mapping](https://help.littlegreenlight.com/article/288-mapping-gift-fields) requires numerical amounts and four-digit years and recommends `YYYY-MM-DD`. Coffer also reads US `MM/DD/YYYY` dates and saved Excel date cells.
- The [relationship article](https://help.littlegreenlight.com/article/454-reporting-on-relationships) and its screenshots confirm the fixed **Relationships (csv only)** template and separate relationship fields. They do not establish a complete exported header row or a universal display-name format. The ID/type names above are the labels Coffer accepts; verify the downloaded report includes them. Bundled “multiple relationships” columns are not inferred into IDs.
- The stranger-journey export was generated data, not a download from a live LGL account. Its `Constituent Name` spelling, omission of middle initials, and `Related Gift ID` header have not been independently confirmed as universal LGL output. Coffer accepts these labels, while official [related-gift mapping](https://help.littlegreenlight.com/article/228-uploading-related-gifts) confirms the `Parent Gift ID` link, gift type, amount and date. A name is never used in place of that link.

## Bloomerang CRM

Build separate **Constituent**, **Transactions**, and, when needed, **Notes** reports. The official [Report Columns and Filters](https://help.bloomerang.com/en/articles/17568803-report-columns-and-filters) lists exact selectable fields. Use the source's primary contact values, selected through its address/email/phone columns. [Release notes](https://help.bloomerang.com/en/articles/16058779-2026-bloomerang-crm-release-notes) document CSV alongside Excel report export.

| Report | Select these source columns |
| --- | --- |
| Constituents | `Account Number`, `Name`, `Email Address`, `Phone Number`, `Street`, `City`, `State`, `ZIP Code`, `Country`, optionally `Household Name` |
| Transactions | `Transaction Number`, constituent `Account Number`, `Type`, `Date`, `Amount`, `Fund`, `Campaign`, `Method`, `Note`, optionally `Non-deductible Amount`/`Deductible Amount` and acknowledgment fields below |
| Notes | constituent `Account Number`, `Date`, `Note` |

`Donation`, `Pledge Payment`, and `Recurring Donation Payment` are received gifts; `Pledge` is a commitment; `Soft Credit` is recognition. Recurring/membership schedules are not received cash. Preserve linkage to the parent pledge/original transaction in separate ID columns when your report supplies it. First/next/final installment columns alone are not a complete schedule; [Projected Revenue](https://help.bloomerang.com/en/articles/17568826-report-on-projected-revenue) is explicitly based on scheduled amounts, not payment receipts.

Split payments have unique `Transaction Number` values per designation, while sharing a `Payment Number`. Import the designation `Amount` once per transaction; do not substitute `Payment Amount`, which repeats the whole payment. Extra payment-level columns remain visible as unmapped metadata. Credit recipient **names** (`Donor Name`, `Soft Credit Name(s)`) are never treated as the paying constituent. A credit needs a credited account ID plus its original transaction number and amount; missing ID links are blocking errors.

The Relationships column can contain names rather than IDs. Such text remains unmapped. For automatic relationships provide a report with `Account Number`, `Related Account Number`, and `Relationship Type`, preserving direction. Household names alone are likewise insufficient; include the source household account number where available. Bloomerang's [archive](https://help.bloomerang.com/en/articles/16193304-bloomerang-crm-release-notes-archive) documents household account numbers, account/transaction numbers, and notes. General notes keep their text and optional date; an absent date remains unknown.

## DonorPerfect

In DonorPerfect open **Reports → Report Center → Listings → Export to File**. Run **Main/Bio Data** and **Gift/Pledge Transactions** separately with **Include No Mail Names** and **Export to Excel (CSV)**. Set the transaction date range to cover the history you're moving. Use an export template with the fields below. Coffer reads both these field names and common display labels such as **Donor ID**, **Date of Gift** and **Gift Type**. [DonorPerfect export walkthrough](https://www.donorperfect.com/learning-center/on-demand-webinars/export-the-data-you-want/).

| Export | Required fields | Optional fields |
| --- | --- | --- |
| Main/Bio Data | `DONOR_ID` and `FIRST_NAME`/`LAST_NAME` (organization name in `LAST_NAME` with `ORG_REC` set to Y) | `TITLE`, `MIDDLE_NAME`, `SUFFIX`, `EMAIL`, `HOME_PHONE`, `ADDRESS`, `ADDRESS2`, `CITY`, `STATE`, `ZIP`, `COUNTRY`, `SALUTATION`, `NARRATIVE`, `NOMAIL`, `NO_EMAIL` |
| Gift/Pledge Transactions | `DONOR_ID`, `GIFT_ID`, `RECORD_TYPE`, `GIFT_DATE` for G/P, `AMOUNT` for G/S, `TOTAL` for P, `PLINK` for a pledge payment and `GLINK` for a soft credit or split designation | `GIFT_TYPE` (payment method), `GL_CODE` (fund), `SOLICIT_CODE` (appeal), `CAMPAIGN`, `GIFT_NARRATIVE`, `CURRENCY`, `PLEDGE_PAYMENT`, `FMV` (gift benefit value), `REFERENCE`, `NOCALC` |

Select record types **G** for received gifts, **P** for finite pledges and **S** for linked soft credits. Include linked gifts when exporting soft credits. For splits, export the individual **G** designations with their own IDs, amounts and shared `GLINK`. Exclude the **M** summary row. Each designation becomes a separate ledger gift, so compare designation-row counts. Credits linked only to the summary need separate review. Keep noncash gifts, refunds, records marked `NOCALC` and recurring schedules separate from the USD cash export. No Mail and No Email affirmative flags are imported as withdrawals. Negative or blank flags leave permission unchanged. Use the acknowledgment cutoff for gifts you've already thanked. The review lists extra values that aren't imported, including historical details on soft-credit rows. [Record types and links](https://softerware-uploads.s3.amazonaws.com/community/donorperfect/DPO_XML_API_Documentation.pdf#page=26), [DonorPerfect guidance on fair market value](https://www.donorperfect.com/video/end-of-year-sending-a-tax-letter/).

In Coffer open **More → Move in from a CRM**, select **DonorPerfect** and upload both UTF-8 CSVs. Keep the original IDs and include the Main/Bio row for every referenced donor. Names come from Main/Bio Data. Names repeated in transaction rows are display labels, and those rows link by Donor ID. Preview, fix any flagged rows, compare gift counts and dollars with DonorPerfect, then select **Move these records in**.

## Raiser's Edge NXT

Prefer NXT **database-view Export** with separate constituent and gift export types, header inclusion, and one record per row. Blackbaud's [Query & Export Guide](https://webfiles-sc1.blackbaud.com/files/support/guides/re7/query_export.pdf) documents these export types, CSV, IDs, and selecting fields. Its [custom-report tutorial](https://webfiles-sc1.blackbaud.com/files/support/guides/re7ent/crystal_tutorial.pdf) illustrates Gift ID, Gift Amount, Gift Date, and fund descriptions. Configure plain, descriptive column labels; technical abbreviations from older saved export definitions remain unmapped until correctly identified.

| Export | Select these source fields |
| --- | --- |
| Constituent | `Constituent ID`, `Name`, `Email Address`, `Phone`, `Address`, `City`, `State`, `ZIP`, `Country` |
| Gift | `Gift ID`, `Constituent ID`, `Gift Type`, `Gift Date`, `Gift Amount`, `Fund`, `Campaign`, `Pay Method`, `Gift Reference`, optionally parent `Pledge ID`, `Receipt Amount` and acknowledgment fields below |

Use a consistent source ID domain in both files. `Cash`, `Pay-Cash`, and `Recurring Gift Pay-Cash` are received gifts; `Pledge` is a commitment. Soft credits require the credited constituent ID, gift ID, and amount. [Gift records](https://webfiles-sc1.blackbaud.com/files/support/guides/re7/gift_record.pdf) documents pledge payments and recognition. Individual Relationships exports can supply both constituent IDs and the relationship type; preserve which person holds the role. Household aliases are accepted only when an explicit ID/name pair is exported; spouse names alone do not create a household.

NXT web-view [Export Lists](https://webfiles-sc1.blackbaud.com/files/support/helpfiles/rex/content/bb-export-lists.html) expands summary columns and groups multiple campaigns with semicolons. A web list missing constituent/gift IDs is insufficient. `View record` URLs are not guessed into IDs. Grouped multi-fund/campaign splits and repeated gift IDs are blocked: obtain source designation IDs and separately allocated amounts before automatic import. This release does not allocate NXT grouped splits. Anonymous flags and unsupported extra columns remain in the unmapped review.

## Checking totals, and what still needs you

Coffer adds up your gift rows straight from the files (count and dollars, by year, fund and donor) before it turns them into Coffer gifts, then adds up the gifts it would hold, and shows both side by side. Pledges, installments and soft credits are promises and recognition, not money received, so they are not in these totals. Matching totals prove nothing was lost on the way in; they cannot prove your CRM export included every gift. For that, also export a totals report from your CRM.

A totals report adds that second check. Coffer reads count columns such as `Gift Count`, `Total Number of Gifts` or `TG Count`, and amount columns such as `Total Gift Amount`, `TG Amount` or Bloomerang's `Lifetime Revenue`. Each row may be for one `Year`, one `Fund`, one constituent ID, or everything. In LGL, set `TG Amount`/`TG Count` to the same gift types and dates as the gift report: LGL's unfiltered total giving includes pledges and soft credits.

The review marks rows that **must be fixed** (a missing ID, an unreadable date or amount, a repeated gift ID, a repeated soft credit, two unrelated constituents with the same email, a constituent with two different values, a gift whose deductible amount is zero) and rows to **check** (an unfamiliar payment method kept as written, a constituent already in Coffer). **Rows to look at** lists every one with its file, row number, column and what to change, 50 to a page, filtered by kind, reason or file, and downloads them all as a spreadsheet. Fix them and upload the corrected files on the same page: the review checks them again and names anything still to fix. **Columns left out** names each column Coffer has no place for, with how many values it holds and example rows. Fix the file and upload again, or keep the values out and say why in **Why the differences or left-out values are fine**. A gift with a non-deductible amount keeps it; a zero says no goods or services were given. The checkbox on the upload page only fills in gifts where the export says nothing. A gift with no payment method is marked `imported`; an unfamiliar method is kept as written.

**Acknowledgment fields in all three CRM gift reports.** Coffer accepts `Acknowledgment Status` or `Acknowledgement Status`, and the shorter `Acknowledgment`, `Acknowledgement`, `Acknowledged` or Bloomerang's `Acknowledged?`. Export `acknowledged`, `not acknowledged` or `do not acknowledge`; Bloomerang's `Yes`, `No` and `Do Not Acknowledge` retain those three states. Other nonempty values stop the review until corrected. A `Do Not Acknowledge` yes/no flag takes precedence over other acknowledgment evidence; an unknown flag also stops the review.

For **Little Green Light**, select `Acknowledgment Template` (also `Acknowledgement Template`, with optional `Name` suffix). An assigned template establishes acknowledged by letter and retains the template's name, together with the source acknowledged date when present. `Do Not Acknowledge via LGL` as a status or a yes/no flag wins over that template and date. With neither an assigned template nor an acknowledged status, the gift stays not acknowledged.

For **Raiser's Edge NXT**, an acknowledgment date alone or an `Acknowledgment Letter`/`Acknowledgement Letter` (also with `ID`, or prefixed `Linked`) establishes acknowledged, even when a separate status says not acknowledged. A do-not-acknowledge status or flag wins over both. The linked letter's source reference stays with the gift; it does not create a Coffer letter or claim a Coffer batch was sent. With none of those facts the gift stays not acknowledged. An `Acknowledgment Reference` retains a source letter or message reference without creating a Coffer letter or message.

Optional `Acknowledgment Date`/`Acknowledgement Date` (also `Acknowledged Date` or `Acknowledged On`), `Acknowledgment Method`/`Acknowledgement Method` and `Acknowledgment Reason`/`Acknowledgement Reason` (also `Do Not Acknowledge Reason`) retain the source's facts. Dates use the same real-calendar rules as gift dates. A missing date stays unknown even when the gift is acknowledged. Methods normalize to email, letter, phone call, in person, handwritten note or other; capitalization and aliases such as Phone, Call and Meeting are accepted. An unknown explicit method blocks review. A missing method stays unknown unless an LGL acknowledgment template identifies a letter; Coffer never uses its import date or the gift's payment method as a substitute. A method or reason alone does not establish acknowledged. The record names Little Green Light, Bloomerang or Raiser's Edge NXT as its source. These are accepted configured report labels; inspect your export and select the actual acknowledgment fields, independently of receipt or payment fields.

**Linked acknowledgment interactions.** For any of these three configured reports, export `Acknowledgment Interaction ID` (also `Acknowledgement Interaction ID`, `Acknowledgment Action ID` or `Acknowledgement Action ID`) on the gift. Include the matching interaction report with `Interaction ID`, constituent ID, `Interaction Date`, `Interaction Type` (`email`, `call` or `meeting`) and `Note`. `Note ID`/`Note Date`/`Note Type`, `Action ID`/`Action Date`/`Action Type`, and `Contact Report ID`/`Contact Report Date`/`Contact Report Type` are accepted configured headings. The stable source ID links to the imported conversation; it is never treated as a Coffer record ID. A linked acknowledgment conversation requires acknowledged status. The conversation must belong to the gift's donor and match the acknowledgment date and method when the source supplies them. Missing or mismatched interactions block review. An earlier move-in from the same source may supply the interaction without uploading it again. Source references that have no matching interaction report belong in `Acknowledgment Reference`; they remain source text.

Preview saves only the review. The reviewed apply imports the source status and links, and records the applying person in the acknowledgment audit. Repeating the source rows keeps later staff acknowledgment edits. Changed source acknowledgment facts require resolving or undoing the earlier move-in first. Undo refuses a newer acknowledgment change or a later gift that uses an imported interaction; when custody is unchanged, it removes acknowledgment links before the owned interactions and gifts. Standalone soft-credit rows use the same acknowledgment columns, independently of the original gift. For a soft credit carried on a gift row, prefix its acknowledgment columns with `Soft Credit`, such as `Soft Credit Acknowledgment Status`, `Soft Credit Acknowledgment Date`, `Soft Credit Acknowledgment Method` and `Soft Credit Acknowledgment Interaction ID`; unprefixed columns describe only the hard-credit gift. A credit links to a conversation with its credited constituent, never the original giver. Historical missing dates, methods and links stay unknown. Source names and references appear with the separate credit status. Native staff edits clear the imported source reference, retain strict evidence requirements and are preserved by replay. Erasing a credited constituent removes their credit and private source links and blocks replay of the erased move-in.

**Already thanked?** Source gifts marked acknowledged or do not acknowledge never become letters due. Before you move in, Coffer also asks whether gifts before a date (the move-in date by default) were already thanked in your old CRM. With **Yes**, those older gifts never show as letters due or missing receipts. Gifts on or after that date wait for a letter when their source status is not acknowledged or absent. The cutoff remains a separate reviewed policy; it never invents a source acknowledgment date or method.

Relationships normalize Spouse, Employer, Board Member, Foundation Officer, and Introduced By to Coffer's existing directional role names. Other relationship types are listed in the review for you to fix. Notes without a note ID are named by their file and row. Gift, constituent and pledge IDs are always required.

## Tribute gifts

Tribute fields stay attached to their source gift through preview, apply, repeated
imports and undo. Unknown or ambiguous types/honorees block review. No imported
row grants permission to disclose a gift amount in a family notification.

- Bloomerang transaction report: `Tribute` (honoree), `Tribute Type` (`In Honor Of`
  or `In Memory Of`), optional `Has Tribute` (`Yes`/`No`). No notification contact
  is invented from the honoree. [Bloomerang tribute reports](https://help.bloomerang.com/en/articles/17568614-create-tributes).
- Little Green Light gift export: `Tribute Hon./Mem. Name` is the honoree;
  `Tribute Name` is the source group, such as Memorial - General, and never becomes
  a person. Export `Tribute Dedication` as In Honor Of or In Memory Of. Optional
  `Tribute Recipient Name`, `Tribute Recipient Email` and `Tribute Recipient Address`
  retain the family contact. [LGL mapping fields](https://help.littlegreenlight.com/article/479-mapping-tribute-gifts),
  [LGL export workflow](https://help.littlegreenlight.com/article/474-recording-and-managing-tribute-gifts).
- NXT database view: configure export headings `Tribute Honoree` and `Tribute Type`
  with explicit `honor`/`memory` or In Honor Of/In Memory Of values. These are this
  import recipe's configured headings; Coffer does not claim that every NXT export
  uses them. Custom tribute types need an explicit source choice; descriptions are
  never guessed. [Blackbaud tribute guide](https://webfiles-sc1.blackbaud.com/files/support/guides/re7ent/trib_gift.pdf).


### Typed contact columns

For Little Green Light, Bloomerang and configured NXT constituent CSV reports, add separate columns for `Email`, `Email 2`, `Email 3`, with `Email Type`, `Email 2 Type`, `Email 3 Type` and optional `Email N Primary` (`Yes` or `No`). Types are personal, work and other. One explicit primary wins; with none, the first nonempty value is primary. More than one explicit primary is refused. This is a configurable report shape; it is not a claim about each vendor's default export.

Phone columns follow the same pattern through `Phone 3`, with mobile, home or work types. The original Address/City/State/ZIP/Country columns may have `Address Type`. A second address uses `Address 2 Street`, `Address 2 Street 2`, `Address 2 City`, `Address 2 State`, `Address 2 Postal Code`, `Address 2 Country`, `Address 2 Type` and optional `Address 2 Primary`. Types are home, work, vacation, seasonal and other. Seasonal addresses need `Address N From` and `Address N Through`, as yearly MM-DD dates.

Review lists every typed contact and primary before applying. Newly imported constituents retain the complete set with source and import date. Existing matched people keep their current contact details; differences do not overwrite staff edits. Replay uses stable source-contact mappings. Undo refuses newer contact changes, and erasure prevents an older import restoring contacts. Spouses linked in the source household keep their shared emails as separate people, with separate consent; unrelated shared contacts from imports retain separate source identities and gifts and enter duplicate review. Staff add/edit still refuses an unrelated shared email; import, form and merge doors use the duplicate queue. These columns do not authorize a provider send or address-processing connection.

### Reviewed custom columns

Export each custom column with its exact label and stable source record ID. On the preview, open **Map custom report columns**, select an existing field or define its key, label, record kind, value type and entry method, then check the files again. Only explicitly mapped columns move in. Current LGL, Bloomerang and configured NXT CSV/XLSX reports support constituent, gift, pledge, interaction and note values; opportunities have no source importer yet.

Currency uses USD with at most two decimal places. Pick-many cells contain a JSON list, such as `["Board","Volunteer"]`; blanks leave the value unset. Invalid types and choices name the source row and block apply. Imported values retain the source CRM, record ID, donor ID, column, worksheet and original text. Replay keeps later staff edits; undo removes imported values only while their custody is unchanged. Renaming a field label preserves values and source history. These mappings authorize no provider exposure or outbound action.

### Read-only SKY preview

The native CRM move-in screen also reads the supported NXT SKY history slice.
See [Blackbaud source mappings and boundaries](/docs/blackbaud-move-in) before
supplying current credentials and the source-linked review file. Preview
includes parent gifts, designation allocations and reviewed open opportunities;
unsupported source objects and incomplete pagination refuse the read. This
does not establish full NXT parity, live OAuth qualification or vault transfer.

## Ordered switching guides

In **Move in from your CRM**, choose the incumbent under **Installation checklist**.
Each numbered step opens its section in the built installation guide. The public
reference is this page; the installation guide also shows supported doors and
unavailable work without treating documentation as completed work.

### Little Green Light switching order

1. **Export and import history:** Constituents → All constituents → Export results → Customize, then Save Export. For gifts: Home → Reports → Gift&#47;Pledge Reports → Full Export -- CSV; include all years. Export relationships using Relationships (csv only). Follow the detailed column reference above, preview, resolve blocking rows and approve the supported import.
2. **Request the PCI transfer:** identify the processor behind LGL Forms and use the direct-transfer request below. An LGL export does not transfer a vault.
3. **Upload Stripe mapping files:** preserve every card and ACH mapping in the shapes below. Upload and validation remain unavailable.
4. **Review name mapping:** compare constituent name parts, salutations and addressee unchanged; gift-report labels link by ID.
5. **Review custom field mapping:** explicitly map configured custom columns and inspect their native values. Full LGL field and category definition parity remains owed.
6. **Review current reconciliation:** check the journal against source counts and amounts, including an independent totals export. Recheck after changes.
7. **Stop source plans:** the owner stops each plan at LGL Forms or the actual processor and independently confirms each stop before replacement charging. Coffer cannot confirm these stops.
8. **Approve full cutover:** unavailable until the complete inventory, payment migration and plan-level stops are proven; importing history is not sign-off.
9. **Choose bulk email:** use Mango or Mailchimp under current consent and solicitation rules; reading the guide establishes no connection or send.

### Bloomerang switching order

1. **Export and import history:** Reports → new Constituent report → Export; Reports → new Transactions report covering all dates → Export; optionally export Notes. Preserve Account Number and Transaction Number and use designation Amount, never repeated Payment Amount. This release supports configured CSV and XLSX reports; a REST history importer and complete source coverage remain owed.
2. **Request the PCI transfer:** ask Bloomerang which processor holds the cards and bank accounts, then make the direct processor-to-Stripe request below.
3. **Upload Stripe mapping files:** retain the card file and both applicable ACH shapes below. This upload door remains unavailable.
4. **Review name mapping:** compare original constituent names, name parts, addressee and salutations with the actual donor records. Never infer a person from a gift label.
5. **Review custom field mapping:** map exported columns explicitly to typed fields and inspect imported values and current definitions. Use the native source-definition review for the documented Bloomerang types; unsupported types and complete parity remain owed under MOVE-010.
6. **Review current reconciliation:** compare gift counts and exact amounts by year, fund and donor, plus independent controls; inspect every difference and the acknowledgment cutoff. The checklist records only supported current controls.
7. **Stop source plans:** the owner stops each original plan at its actual processor before its replacement first charges. No source-stop confirmation is available here.
8. **Approve full cutover:** full owner sign-off remains unavailable; a name or field review is not that approval.
9. **Choose bulk email:** Mango or Mailchimp replaces bulk email, with fresh consent, topic, frequency and solicitation checks before outbound work.

### Raiser's Edge NXT switching order

1. **Export and import history:** database view → Export → New export → Constituent; include headers and one row per record → Export now. Repeat with Gift and the relationship exports. Use the configured fields above. For the separately supported read-only SKY history door, including parent gifts, designation allocations and reviewed open opportunities, follow the Blackbaud source mappings and boundaries above. Full NXT parity remains owed.
2. **Request the PCI transfer:** identify the processor holding each recurring plan and ask it and Stripe for the direct transfer below.
3. **Upload Stripe mapping files:** retain every returned customer, card and bank mapping in the shapes below; upload and validation remain unavailable.
4. **Review name mapping:** preserve primary addressee and salutation, linking by Constituent ID rather than display-name guesses.
5. **Review custom field mapping:** review configured typed columns; complete constituent, gift and action definitions and code tables remain owed.
6. **Review current reconciliation:** compare counts and signed amounts with independent source controls. Unsupported grouped gifts must be resolved before moving, never treated as reconciled cash.
7. **Stop source plans:** stop and independently confirm each original at its processor before replacement charging; no confirmation door exists here.
8. **Approve full cutover:** unavailable while full migration and source-stop proof remain missing.
9. **Choose bulk email:** use Mango or Mailchimp with current permission checks. No connection or campaign is implied.

### Neon CRM switching order

1. **Read and import history:** an administrator opens Settings → Global Settings → User Management, selects or creates the API user and enables API access. Supply the organization ID and that user's API key in Read Neon history. Confirm USD only after checking the account. Review the supported accounts, pick-one account fields, fully paid donations, activities and paid event registrations; see the [Neon reference](/docs/neon-move-in). Memberships, pledges, recurring migration and remaining source objects are unsupported. The [Neon API reference](https://developer.neoncrm.com/api-v2/) describes the network boundary.
2. **Request the PCI transfer:** identify the processor behind Neon Pay, then arrange its direct transfer to Stripe below.
3. **Upload Stripe mapping files:** keep every card and ACH mapping below. This upload and validation door is unavailable.
4. **Review name mapping:** inspect account name parts and unchanged salutations beside the imported donor records.
5. **Review custom field mapping:** inspect supported pick-one account definitions and values. Donation and activity fields and remaining definition parity stay owed.
6. **Review current reconciliation:** compare supported paid cash and controls with the complete Neon inventory. Unsupported objects were not fetched and cannot be counted as cash or inferred complete.
7. **Stop source plans:** the owner stops each plan in Neon or its actual processor before replacement charging; no source-stop confirmation exists here.
8. **Approve full cutover:** full sign-off is unavailable while omitted objects and payment migration remain unresolved.
9. **Choose bulk email:** use Mango or Mailchimp with current channel and solicitation checks; no campaign is created by this guide.

### Givebutter switching order

1. **Read and import history:** Settings → Developers → API → New API key, then paste it into Read Givebutter history. Check a known source amount before choosing cents or USD dollars. Review contacts, transactions, campaigns and recurring references; attach source evidence for facts absent from the API. See the [history reference](/docs/platform-history) and [Givebutter API documentation](https://docs.givebutter.com/). The read changes no source plan.
2. **Request the PCI transfer:** ask Givebutter which processor holds each payment method, then use the direct request below.
3. **Upload Stripe mapping files:** preserve each card and ACH mapping below. Stored processor references never substitute for this unavailable upload and validation.
4. **Review name mapping:** compare contact first and last names with native donor names and source IDs.
5. **Review custom field mapping:** explicitly map custom-question columns and inspect native values. Unmapped or unsupported questions remain incomplete.
6. **Review current reconciliation:** compare gift totals and independent campaign and fee controls. Recurring references are evidence, never active replacement schedules.
7. **Stop source plans:** the owner stops each plan at the actual processor before its replacement first charges; Coffer cannot confirm the stop.
8. **Approve full cutover:** unavailable until complete migration and owner approval exist.
9. **Choose bulk email:** Mango or Mailchimp handles bulk email; connection, qualification and sending remain separate reviewed work.

### Zeffy switching order

1. **Export and import history:** Contacts → export; Payments → select the complete date range → Export. Choose Zeffy in Coffer and upload both reports with stable contact and payment IDs. Use one row per payment, USD currency and completed payment states; use the configured [history columns](/docs/platform-history) when headings differ. The [Zeffy export instructions](https://support.zeffy.com/export-or-download-all-payments-or-tickets-associated-with-a-specific-form-u0tyj) describe payment exports. Unsupported states and missing source IDs block review.
2. **Request the PCI transfer:** ask Zeffy to identify the processor and coordinate the direct Stripe transfer below. Do not assume portability or a completed transfer.
3. **Upload Stripe mapping files:** preserve every applicable card and ACH mapping. The upload and validation door is unavailable.
4. **Review name mapping:** inspect source first and last names and their native donor records, linked by Contact ID.
5. **Review custom field mapping:** explicitly map supported custom questions to typed fields; inspect values. Unsupported source definitions remain owed.
6. **Review current reconciliation:** compare source payment counts and amounts, campaign totals, fees and receipt history. An absent fact stays unknown.
7. **Stop source plans:** the owner stops and independently confirms each old plan before replacement charging; no confirmation door exists here.
8. **Approve full cutover:** full sign-off remains unavailable, independent of successful history imports.
9. **Choose bulk email:** use Mango or Mailchimp under current consent and solicitation checks. This documentation establishes no send.

### Direct processor-to-Stripe request and required mapping shapes

Ask the incumbent to identify the processor holding each card or ACH mandate.
Ask that processor and Stripe's data migration team to transfer the encrypted
card numbers and bank routing and account numbers **directly to the nonprofit's
own Stripe account**. Never give those numbers to Coffer. Follow
[Stripe's migration process](https://docs.stripe.com/get-started/data-migrations).
Request all post-import mappings and verify the destination account with Stripe.

| Returned file | Required source and destination identifiers |
| --- | --- |
| Card mapping, CSV or JSON | Old customer ID and old card ID to new Stripe customer ID and card payment-method ID |
| ACH mapping, CSV or JSON, payment-method shape | Old customer ID and old bank ID to new Stripe customer ID and bank payment-method ID |
| ACH mapping, CSV or JSON, bank-account shape | Old customer ID and old bank ID to new Stripe customer ID and bank-account ID |

These are semantic shapes, not a released Coffer upload schema. Keep every file
Stripe returns. Pair them with the source recurring-plan export: plan and donor
IDs, amount, frequency, fund, campaign, next charge date and historical
installments. ACH also needs the source debit authorization reference, date and
method. MOVE-009 still owes actual upload, validation, vault matching,
replacement schedules, missing-method review and the exact charge sequence.
Nothing in a guide, history import or checklist tick proves any transfer.

### What the installation checklist proves

Only the current owner or admin may review installation evidence. Completed
history derives from a durable finished import. Name and field reviews bind to
that import and the current native records and definitions. Current
reconciliation is computed again from native records against retained source
controls; its review binds to that result. Changed records, erased donors,
changed definitions, new selected files or an undone import require a new review.
Unmapped values and unsupported work remain visibly incomplete. Reviews survive
reload and ordinary archive restore as historical reviews; restored native
state is checked again before showing completion. No credential or donor text
is stored in checklist reviews.

The checklist never accepts a manual completion flag for PCI transfer, mapping
files, source stops, full cutover sign-off or bulk email readiness. Those steps
remain unavailable or incomplete until their actual doors and proof exist.
The owner must stop each old plan before its replacement first charges; Coffer
never cancels an original plan and this change starts no replacement charge.

When a later year reuses donors or custom values from an earlier completed import,
name and field review includes that earlier import’s current, unerased custody.
The selected import still owns its own totals comparison. A new preview does not
complete an import, and changed or undone evidence requires a fresh review.
Name review follows a merged imported donor to its surviving record, so a later
merge or a rename of that survivor also requires a fresh review.
