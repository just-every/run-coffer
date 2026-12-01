# Atlas Robotics workforce training fund

Atlas Robotics is a fictional 120-person robotics startup in Berlin. Its team
ships warehouse robots and works with US warehouses, equipment suppliers and
training providers. In this example a fictional US fiscal sponsor receives USD
gifts for its warehouse safety training program. Atlas's Berlin team uses
Coffer to track supporting partners and prepare letters for the sponsor's
approval. Use the synthetic records below for the local exercise.

## Start a separate local installation

Use a fresh checkout of this branch. Install `rer` as in the [main README](../../README.md#start-from-a-fresh-clone),
then run these commands from the checkout root before its first `rer dev`.

```sh
rer install
(
  atlas_answers=$(mktemp .atlas-answers.XXXXXX) || exit
  trap 'rm -f "$atlas_answers"' EXIT
  install -m 600 examples/atlas-robotics/setup.json "$atlas_answers" &&
    rer setup --answers "$atlas_answers" --non-interactive
) && rer dev
```

Open the private `RER_OPEN` link on the same computer, confirm setup, and open
**Today**. The Lobby, sign-in page and app display **Atlas Robotics** with
deep teal (`#00685c`) on primary actions. Setup writes the brand to the local
checkout's `src/branding.json`. Keep that generated change in the example
installation. For runtime download errors, use the [pinned runtime fallback](../../RUN-LOCALLY.md#when-automatic-runtime-downloads-fail).

## Review the donor wording and seven-day deadline

Open **More → Letter settings** and edit **Your organization and letters**.
Use **Warehouse Skills Foundation** as the (fictional) fiscal sponsor,
`00-0000000` as its test-only EIN, and `Europe/Berlin` as the team time zone.
Keep the threshold at **250.00 USD** and set **Send within (days)** to **7** so
Atlas's Berlin team can surface outstanding letters in its weekly finance
review. Keep the goods-or-services statements and the human approval step.
Use **Thank you for supporting warehouse safety training** as the subject and
paste the following in **Letter** before saving:

```text
Dear {{donor_name}},

Thank you for your gift of {{amount}}, received on {{gift_date}}. Your support helps warehouse teams train safely around mobile robots through the Atlas Robotics workforce training program.

{{goods_statement}}

{{organization}} (EIN {{ein}}) received your gift as the program's fiscal sponsor.
```

## Classify, find and export supporting partners

1. In **Letter settings → Custom fields**, open **Add a custom field**. Use key
   `partner_role`, label **Partner role**, record kind **Constituent**, value
   type **Text**, and entry method **Pick one**. Enter **Equipment sponsor**,
   **Pilot warehouse**, and **Training provider**, one per line. Select **Add
   field**.
2. In **Donors → Add a donor**, add **North Dock Equipment** as an organization.
   Open **Custom constituent fields**, choose **Equipment sponsor** for
   **Partner role**, and select **Add donor**. Add **Harbor Training Lab** with
   **Training provider**. Choose **business** under **Organization type**.
3. Follow the **report builder** link in **Custom fields**. In **Import a
   definition**, enter **Equipment sponsors**, choose `partner-report.json`
   from this directory and select **Import report**. The saved report filters
   **Partner role** to **Equipment sponsor** and shows North Dock Equipment.
   To browse all partners, clear the filter in **Edit definition** and save.
   **Download CSV** exports the same selection with column `custom.partner_role`.
4. On North Dock Equipment's donor page, record a **300.00 USD** synthetic gift
   with **No goods or services**. **Letters** shows its due date seven calendar
   days after the gift date. Prepare a draft to see the warehouse safety wording.
   Stop before sending. The local setup suppresses mail.
