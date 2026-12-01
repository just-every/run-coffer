Everyone signs in with their own account. What they can do depends on their role, and Coffer checks it on every request.

| Role | Can |
| --- | --- |
| Owner | Everything an admin can, plus download backups, restore and erase a donor. |
| Admin | Approve and export letters and appeals, reverse gifts, answer goods-or-services questions, move records in, change letter settings, manage agent keys, and download letter and audience files. |
| Member | Add and edit donors, and record ordinary gifts, pledges and consent. An owner or admin defines custom fields and enters custom values. |
| Read-only member | View ordinary constituents, gifts, pledges, tasks and opportunities and nonconfidential timelines. |
| Agent key | Read records, and prepare letter batches and appeal audiences for a person to approve. |

**More → Data & access** summarizes the roles and lists everyone with access.

## Invite someone

1. An owner or admin opens **More → Data & access**.
2. Under **People and roles**, enter the person's email address and, if you like, their name, and choose **Member** or **Admin**.
3. Press **Send invitation**.

On a hosted Coffer, the person gets an email with a one-use sign-in link. Opening it signs them in with the role you chose; after that they sign in with that address from the sign-in page whenever they like. Invitations need the installation's mail settings ([Coffer deployment details](/docs/deployment#mail)).

Coffer on your own computer sends no email. **Sign in as** appears for
invited accounts and active members and switches the current browser to their
account. Run
`rer dev --as person@example.com` from the same checkout to get a private
`RER_OPEN` link for an invited or active account. Open that link in a
separate browser profile to keep the owner session. The in-app **Sign in as**
link needs a browser that already has local access. If the CLI member launch
fails its browser check, open the owner’s private link in a separate profile
and use **Sign in as** from that profile. Run `rer dev` for a fresh owner
link if you switched accounts in the owner’s browser.

The person's role and status show in the list. The owner can invite members and admins; an admin can invite members.

## Limit an existing member to read-only

Once their account is active, an owner or admin opens **More → Data & access →
People and roles → Team access**, chooses **Read-only** next to their name
and saves. The restriction applies to their existing session. Choose
**Native member access** to give that member their normal data-entry access.

A normal invitation initially grants the native Member role. If someone
should have read-only access from their first use of real records, keep them on a
rehearsal installation with synthetic data until you can provision their
working account with the required access. An
existing read-only restriction is installation-specific. After restoring a
backup, recreate it in the destination.

Check with the member’s own session. With normal Member access, add a test
constituent or gift in a rehearsal installation and confirm that settings
changes, record exports and backups are refused. With read-only access, open
an ordinary constituent and confirm the edit forms, confidential notes,
attachments and exports are inaccessible. This role can see ordinary
records across the installation, so it is suitable when someone can view
the shared donor list.

## Agent keys

An owner or admin creates a key in **More → Data & access** under **Agent keys**: describe what the agent is for and press **Create key**. The key is shown once; copy it into your agent's private settings. Keys expire after 30 days and can be revoked at any time. A key also stops working if the person who created it is switched off or changes role.

An agent can read donors, gifts, letters and appeals, and prepare letter batches and appeal audiences. It can never approve, export, record gifts or consent, move records in, restore or erase. [Agent keys and commands](/docs/agent-commands) lists everything an agent can call.
