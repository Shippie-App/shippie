# Ship with Shippie

**Apps that start on your device and stay understandable.**

Shippie team · June 2026

---

## The Point

Shippie is a place to run, build, inspect, and remix small useful apps.

The promise is simple:

- Open an app without ceremony.
- See when it connects outside.
- Keep routine app data on the device by default.
- Move, export, or delete what matters.

Shippie is not trying to be a broader cloud platform. It is a narrower, more legible home for apps that do not need to take your whole account hostage.

---

## The Product Rule

Every public Shippie app should answer four questions quickly:

- What does it do?
- What data does it touch?
- Does it connect outside?
- Who made it?

Quiet apps stay quiet. Riskier connections are disclosed. Source, maker, license, domains, and reports are always close enough to inspect without hunting.

---

## Apps

Apps run inside the Shippie shell with a consistent trust layer: Apps, Ship, You, feedback, and Your Data.

Makers can ship a built app, share a short-lived shipped link, or remix an existing app. The public path is intentionally small:

```ts
import { shippie } from '@shippie/sdk';

await shippie.local.db.save('receipts', receipt);
const receipts = await shippie.local.db.list('receipts');

await shippie.local.files.write('receipt.jpg', photoBlob);
await shippie.local.ai.classify('Uber to Heathrow', ['travel', 'food']);
```

```sh
shippie deploy ./dist
```

Shippie handles installability, the runtime shell, proof events, Your Data, secure backup controls, and marketplace presentation.

---

## Ship

Ship is for one-off digital things: an HTML page, image, PDF, document, small app, or response form. Create a private link, share it, let it expire.

<!-- claim:sealed-zk verified-by:prove-sealed-drop -->
**Sealed shipments** encrypt the body in your browser before upload. Shippie stores ciphertext and cannot read the sealed body. The key lives in the URL fragment, which browsers do not send to the server.

The honest caveat: the key is in the link. Anyone with the full link can read the shipped item, and the title is visible server-side metadata. Do not put secrets in the title.

<!-- claim:shareable-public -->
**Shareable shipments** are public by design. Shippie can read them, scan them, serve them from an isolated origin, and suspend them if reported.

All shipped links expire. Deleted or expired shipped links are archive records, not active links.

---

## Data

Data starts on the device. Some features may use explicit external services: weather, sports scores, AI calls, public reference data, private relay, or optional backup. The UI should make those movements visible.

<!-- claim:sealed-backup verified-by:prove-sealed-cloud -->
Secure backup is optional encrypted continuity. Backup is not identity. The device copy is the working copy.

Data Passport v0 lets apps describe the family and schema of the data they own:

```json
{
  "data_passport": {
    "family": "receipt-inbox",
    "schema": "receipt-inbox.v1"
  }
}
```

Future remixes can use that metadata to offer compatibility, migrations, and rollback.

---

## Enforcement

Every public app upload runs the same policy scanner before publishing. The scanner blocks common privacy breaks:

- Hosted user databases for core app data
- External auth required for core use
- Trackers, ad pixels, and analytics SDKs
- Insecure transports
- Bundled secrets

It allows useful external data and service calls when disclosed.

Shippie also runs user reports, behavior-delta checks, transparency badges, and a kill switch for published apps.

---

## Isolation

Each published app is served from its own origin. The platform applies CSP, injects the SDK wrapper, and keeps app storage scoped.

Apps can talk to each other only through declared Shippie primitives. That is the difference between useful connection and hidden coupling.

---

## Limits

Static scanning cannot prove privacy perfectly. Runtime-created hosts, clever obfuscation, and user-pasted links still need reports, review, and restraint.

Local AI depends on device support. Some workflows will need user-approved external calls until local models are good enough.

Data Passport is metadata today, not migration magic. Compatibility checks and migration runners come later.

---

## The Line

Not every useful thing needs an account.

Not every app needs a server.

Not every link should live forever.

Shippie is for apps that stay clear, inspectable, and close to the user.
