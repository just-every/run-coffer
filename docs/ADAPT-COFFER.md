# Adapt Coffer for your organization

Coffer is a US donor and fundraising ledger. Start with a workflow that fits
that model. The seed uses USD amounts, US receipt and EIN rules, and
US-specific payment options. Review those assumptions before using real data
or enabling payments for another jurisdiction.

## Start with local setup

Use a fresh checkout for the adaptation. Install the pinned dependencies with
`rer install`. Before the first `rer dev`, set up the name, accent colour and
owner with a private mode-0600 answers file. The field names are `APP_NAME`,
`PRIMARY_COLOR` and `OWNER_EMAIL`. Setup writes the public app name and colour
to `src/branding.json`, which is tracked. Commit the file on your own edition
if these should be its defaults, or run a sample in a separate local checkout
to preserve the seed defaults. Open the private `RER_OPEN` link and finish the
one-time setup. [Local setup and recovery](../RUN-LOCALLY.md).

## Change what supporters see

The setup name and colour are used by the sign-in and staff app. The public
campaign also uses the setup name unless a name has been saved in organization
and letter settings. Use **Form logo** to show an uploaded campaign image in
the header or to display the organization name by itself.

In the local staff app, use **Giving → Publish a campaign**. Open **Donation
form settings**, choose the campaign, and set **Form heading**, **Form copy**
and **Button color**. Wait for **Saved**. The form has its own background, text
colour and optional image. Choose six-digit hex colours with sufficient
contrast. Visit `/give/<page-address>` on the local app. The campaign story is
visible without Stripe. Payments also require the giving protection connection. [Online giving](ONLINE-GIVING.md).

## Add a field and review the whole data path

An owner or admin can define a pick-one constituent field in **More →
Letter settings → Custom fields**. Pick a stable key and write one choice per
line. The field appears in **Donors → Add a donor → Custom constituent fields**
and in the existing donor's **Custom record fields** card.

Use **More → Export donor records → Filter this list** to search by field and
value. Save the search as a live list, select **Constituents** and download a
CSV. The field's key and stored value are in each matching row's
`custom_fields` JSON column. Change a value and re-run the saved list to check
that membership follows the record. [Custom fields](CUSTOM-FIELDS.md) ·
[CSV exports](CSV-EXPORTS.md).

Use the [installation archive](../README.md#back-up-restore-and-erase) to
transfer Coffer records and saved list definitions. To move selected
supporters from a CSV, extract each custom
value into a separate spreadsheet column and map it in **More → Move in from
a CRM → Map any spreadsheet**. A direct CSV upload leaves the `custom_fields`
JSON column under **Columns left out** unless you explicitly map that column.

## Change a staff rule

Use **More → Letter settings → Task escalation** for the installation-wide
delay, or **More → Gift rules** to review automated gift actions. Verify the
change with synthetic records before connecting providers. For task
escalation, open **Calls** to check who receives overdue work. The current
delay uses Monday through Friday in the configured organization time zone.
[Calls and task settings](PIPELINE.md).

For a worked example, use [Brightpath Physio](../examples/brightpath-physio/README.md).
