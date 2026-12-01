# Fernleaf Field Services

Fernleaf is a fictional 40-person Portland landscaping and grounds-maintenance
company. Its North Portland, East Portland and West Hills crews also run
school-garden workdays. This copy of Coffer tracks the sponsorship gifts for
that program. The company's commercial jobs and invoices stay in its existing
systems. Use only synthetic records for this walkthrough.

## Set up the example

1. In a separate checkout, copy `examples/fernleaf/branding.json` to
   `src/branding.json` before running `rer dev`. This is the installation
   branding file read by setup. Finish setup from the private `RER_OPEN`
   link. Keep just the public branding in the business branch.
2. In **More → Letter settings**, use the organization name, Portland time
   zone, subject and letter body from `installation.json`. Leave the existing
   goods-or-services statements and $250 threshold in place. Use the
   synthetic EIN `12-3456789` in this local rehearsal. Set **Days to send** to
   **5** because Fernleaf's coordinator reviews gifts twice a week. A $300.25
   gift dated October 12 should be due October 17. Preview the letter without
   sending it.
3. In **Giving**, create the campaign in `installation.json`. Open the
   campaign and review its copy. If the screen shows a publication step,
   publish the draft in this local install. Open **More → Letter settings →
   Donation forms**, choose the campaign and set the primary color to
   `#245b3e`. Leave the light background and dark body text. Open
   `/give/neighborhood-greening` signed out to see the name, wording and green
   accent. These settings control the campaign content and form. This release
   still includes the seed name in the browser title and the seed mark when a
   campaign logo is omitted.
4. Under **More → Letter settings → Custom fields**, define **Project crew**
   with key `fernleaf_crew`, record kind **Gift**, value type **Text**, and
   entry method **Pick one**. Enter the three crew names from
   `installation.json`, one per line. This field is for staff; leave it off
   the public giving form.
5. As the owner or an admin, create a synthetic donor. Open the donor, expand
   **Custom gift fields** under **Record a gift**, and record a gift with
   **North Portland** selected. **More → Gift custom fields** lists the
   entries and totals by crew and has a CSV. To search one crew, use
   **More → Report builder**, choose **Gifts**, include **Project crew** in the
   columns, and under **Record filters** select **Project crew**, **Equals**,
   and type **North Portland**. Create the report, then download its CSV.
   A gift export under **Export donor records** also carries the value by key
   in the `custom_fields` column.

## Check the handoff

- **Staff.** Invite the coordinator as **Member** under **More → Data &
  access → People and roles**. Run `rer dev --as fernleaf-coordinator@example.test`
  and open its private link in another browser profile, or use **Sign in as**
  in a profile already signed in as the owner. The coordinator can
  record a plain sponsorship gift. Assigning the crew, viewing the report
  exports, and taking the backup are owner or admin tasks, with backup
  reserved for the owner. Use **Team access** to try read-only access on the
  active account. Confirm the same account can view the donor but cannot
  record another gift.
- **Upgrade.** Use a rehearsal checkout with the business branding and sample
  records to follow the [upgrade guide](../../docs/upgrade.md). The real
  v0.1.1 to v0.1.2 source diff does not overlap Fernleaf's branding file.
  Campaign copy, crew settings, letter policy and gifts are database records.
  Check all four after upgrading in place.
- **Leave and restore.** Download the gift CSV as an owner or admin for use
  elsewhere. Take the owner backup using
  `rer export --output exports/fernleaf.rer` with the app stopped. Restore
  into an empty installation of the same adapted revision using the
  [backup guide](../../docs/backup.md). Start the destination as its own
  owner. Check the gift total, crew report, letter deadline and public
  campaign. Re-invite the coordinator and reapply their intended restriction.

The local rehearsal merged v0.1.2 into a Fernleaf copy of v0.1.1 and checked
the campaign, $325.25 ledger total, crew CSV, five-day deadline and sponsor
attachment. A fresh local installation restored the same records with its
own owner. Re-exporting produced the same archive content hash.

The sample uses configuration, campaigns, custom gift fields, reports and
letter settings. Applying it requires no changes to Coffer's core or
migration history. The generic changes in this branch improve the procedures
and navigation for upgrades, restores and member handoffs.
