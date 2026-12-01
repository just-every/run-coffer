# Brightpath Physio

Brightpath is a fictional Leeds physiotherapy group with 30 practitioners
across City Centre, Headingley, Chapel Allerton and Horsforth. The community
team runs a spring fundraising appeal for free mobility workshops and needs to
route supporter follow-ups to the clinic that knows each supporter. This is a
local demonstration with synthetic supporters and a USD campaign goal.
Patient records, UK payment processing and tax receipts are outside the example.

## Start the example

From a fresh checkout with the [local prerequisites](../../RUN-LOCALLY.md),
run the following before its first `rer dev`. Setup writes this checkout's
`src/branding.json`, so keep the example checkout separate if you also work
on the seed.

```sh
rer install
mkdir -p .cache
install -m 600 examples/brightpath-physio/setup-answers.json .cache/brightpath-setup.json
rer setup --answers .cache/brightpath-setup.json --non-interactive
rer dev
```

Open the private `RER_OPEN` link and finish setup. The sign-in and staff
screens use **Brightpath Physio** and dark teal (`#0f665d`).

## Brand the public appeal

In the local app, use **Giving → Publish a campaign**. Name it **Move Well
Leeds**, with page address
`move-well-leeds`, fund **Unrestricted**, and a sample goal of `2500`. Use the
following description:

> Help Brightpath Physio run free mobility workshops across Leeds.

Go to **Giving → Donation form settings → Move Well Leeds** and set **Form
heading** to **Help Leeds move with confidence**. Set **Form copy** to
the text below, and **Button color** to `#0f665d`. Leave **Form logo** at
**No logo**. After each edit, move focus away and wait for **Saved**.

> Support free, friendly movement workshops led by our physiotherapists in
> City Centre, Headingley, Chapel Allerton and Horsforth. Your support helps
> cover venue hire and accessible equipment.

Open `/give/move-well-leeds` signed out. Check the name in the header and
browser title, the heading and copy, and the teal button treatment. With no
payment providers connected, the page displays the appeal and disables giving.

## Record and find supporters by clinic

In **More → Letter settings → Custom fields**, add a constituent field with
key `supporter_clinic`, label **Supporter clinic**, value type **Text** and
entry method **Pick one**. Enter these choices on separate lines:

```text
City Centre
Headingley
Chapel Allerton
Horsforth
```

As owner or admin, use **Donors → Add a donor → Custom constituent fields**
to add fictional supporters **Rowan Sample** with **Headingley** and
**Morgan Sample** with **Horsforth**. To keep the example private, leave
**Supporter clinic** off the public giving form.

In **More → Export donor records → Filter this list**, choose **Supporter
clinic**, enter `Headingley` as the custom field value and apply the filters.
Save the search as **Headingley supporters**. Choose that list and download a
**Constituents** CSV. Expect one row for Rowan with
`{"supporter_clinic":"Headingley"}` in the decoded `custom_fields` cell. Change
Rowan's clinic in their **Custom record fields** card and choose the saved list
again to confirm it now has zero matches.

## Escalate missed follow-ups sooner

In **More → Letter settings → Task escalation**, set **Business days before
escalation** to `1`, move focus away and wait for **Saved**. Brightpath's
central community coordinator checks for overdue work after the next business
day so another clinic can pick it up. Use **Team managers** on the same page to
set the coordinator as an active staff member's manager. In **Calls → Assign
a task**, assign a follow-up to that staff member. The local owner serves as
the fallback when no manager is configured. On Tuesday, a task due the previous Friday
will have escalated. The two-day default would escalate it on Wednesday.
Check the result in **Calls** with development mail suppressed.

Use `rer dev --stop` when finished.
