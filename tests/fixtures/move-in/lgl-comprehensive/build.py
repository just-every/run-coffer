"""Generate a reproducible synthetic Little Green Light Comprehensive Export."""
import csv
import io
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
NAMES = ["Amélie", "Mateo", "Asha", "İpek", "Mārtiņš", "Mina", "Noor", "Zoë", "Eli", "Jun"]
SURNAMES = ["Bērziņš", "Rivera", "D’Souza", "Nguyễn", "Østergård", "Park", "Haddad"]


def table(bundle, name, headers, rows):
    body = io.StringIO(newline="")
    writer = csv.writer(body)
    writer.writerow(headers)
    writer.writerows(rows)
    member(bundle, "full_archive/" + name, body.getvalue().encode("utf-8"))


def member(bundle, name, content):
    entry = ZipInfo(name, (2026, 12, 2, 0, 0, 0))
    bundle.writestr(entry, content, compress_type=ZIP_DEFLATED)


def donor(number):
    first = NAMES[(number - 1001) % len(NAMES)]
    last = SURNAMES[(number - 1001) % len(SURNAMES)] + " " + str(number)
    org = number == 1005
    email = "shared-household" if number in (1001, 1002) else "same-inbox" if number in (1003, 1004) else f"record-{number}"
    street = "12 Bay Road" if number in (1001, 1002) else f"{number} Harbor Way"
    return [number, "old-" + str(number), "Organization" if org else "Individual",
            "Dr." if number == 1001 else "", "" if org else first, "J." if number == 1001 else "",
            "" if org else last, "Jr." if number == 1001 else "",
            "Laurel Cartography Guild" if org else f"{last}, {first}",
            "The Rivera–Bērziņš Residence" if number == 1001 else "", "Amélie & Mateo" if number == 1001 else "",
            "Yes" if number == 1006 else "No", "11/01/2026" if number == 1006 else "",
            email + "@example.com", "fallback-1001@example.com" if number == 1001 else "",
            "617-555-0109" if number < 1007 else "",
            street, "Boston", "MA", "02108",
            "Do not email; Do not mail" if number == 1001 else "",
            "Harbor Notes" if number == 1003 else "", "2026-11-01T01:15:00-04:00" if number == 1006 else ""]


DONOR_HEADERS = ["LGL Constituent ID", "External constituent ID", "Constituent Type", "Prefix",
                 "First Name", "Middle Name", "Last Name", "Suffix", "Sort Name", "Addressee", "Salutation",
                 "Is deceased?", "Deceased date", "Pref. Email", "Email", "Pref. Phone",
                 "Pref. Street", "Pref. City", "Pref. State/Province", "Pref. ZIP/Postal Code",
                 "Communication Tags", "Email List", "Date added"]
GIFT_HEADERS = ["LGL Gift ID", "LGL Constituent ID", "Gift type", "Gift date", "Gift amount", "Fund", "Campaign",
                "Payment type", "Gift Note", "LGL Parent Gift ID", "Tax Deductible Amt", "Acknowledgment Status", "Acknowledgment Date"]
DATES = ["12/31/2025", "01/01/2026", "03/08/2026", "11/01/2026"]

with ZipFile(HERE / "harbor-learning-collective.zip", "w") as archive:
    constituents = [donor(n) for n in range(1001, 2201)]
    constituents.insert(1, constituents[0])
    table(archive, "constituent_overview.csv", DONOR_HEADERS, constituents)
    table(archive, "gift_gifts.csv", GIFT_HEADERS, [
        [50001 + i, 1001 + i % 1200, "Gift", DATES[i % 4], f"{275 + i % 310}.{i % 100:02d}",
         "Literacy" if i % 2 == 0 else "General", "Harbor 2026", "Check" if i % 2 == 0 else "Credit card",
         'Restricted to “family reading”, per donor.' if i == 0 else "", 80001 + i if i < 24 else "",
         f"{275 + i % 310}.{i % 100:02d}", "Acknowledged" if i == 0 else "", "01/15/2026" if i == 0 else ""]
        for i in range(1900)
    ])
    table(archive, "gift_pledges.csv", GIFT_HEADERS[:10], [
        [80001 + i, 1001 + i, "Pledge", "12/01/2025", f"{275 + i}.00" if i == 0 else "750.00",
         "Literacy" if i % 2 == 0 else "General", "Harbor 2026", "Check", "Annual pledge", ""]
        for i in range(24)
    ])
    table(archive, "gift_soft_credits.csv", GIFT_HEADERS[:10], [
        [90001 + i, 1002 + i, "Soft Credit", DATES[i % 4], "70.00", "Literacy" if i % 2 == 0 else "General",
         "Harbor 2026", "Check" if i % 2 == 0 else "Credit card", "", 50001 + i]
        for i in range(25)
    ])
    table(archive, "constituent_relationships.csv",
          ["Relationship ID", "LGL Constituent ID", "Related Constituent ID", "Relationship Type"],
          [[60001 + i, 1001 + 2 * i, 1002 + 2 * i, "Spouse" if i == 0 else "Introduced by"] for i in range(30)])
    table(archive, "activity_notes.csv", ["Note ID", "LGL Constituent ID", "Note Date", "Note Text"], [
        [70001 + i, 1001 + i, "11/01/2026",
         '  Première visite, «lecture»\r\n' + "Échange sur l’accès et la lecture. " * 180 + "Fin.  " if i == 0 else f"Follow-up entry {i + 1}."]
        for i in range(80)
    ])
    table(archive, "gift_installments.csv", ["Installment ID", "Parent Gift ID", "Due Date", "Installment Amount"],
          [[88001 + i, 80001 + i // 2, "12/15/2025" if i % 2 == 0 else "11/30/2026", "137.50" if i < 2 else "375.00"] for i in range(48)])
    table(archive, "gift_in_kind.csv", GIFT_HEADERS[:8],
          [[92000 + i, 1001 + i, "In Kind", "11/01/2026", "85.00", "Literacy", "Harbor 2026", "Other"] for i in range(3)])
    table(archive, "constituent_memberships.csv",
          ["Membership ID", "LGL Constituent ID", "Membership Level", "Membership Start Date", "Membership End Date", "Membership Note"],
          [[93000 + i, 1001 + i, "Reader", "01/01/2026", "12/31/2026" if i < 35 else "11/30/2026", "Member record"] for i in range(40)])
    table(archive, "activity_documents.csv", ["Document ID", "LGL Constituent ID", "Document Name", "URL"],
          [[94000 + i, 1001 + i, f"Board file {i + 1}", f"https://example.com/private/archive/{i + 1}"] for i in range(4)])
    member(archive, "full_archive/attachments/readme.txt", b"An inert example attachment; never opened on import.\n")

# LGL generates a separate archive for bulk-deleted people. Its records are
# absent from the current database export, so the move-in never uploads it.
with ZipFile(HERE / "bulk-delete-archive.zip", "w") as archive:
    table(archive, "constituent_overview.csv", DONOR_HEADERS, [donor(9901)])
