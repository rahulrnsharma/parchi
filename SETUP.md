# One-time setup: MongoDB Community Server

This app stores all its data (bills, customers, ledger, everything) in a
real MongoDB database running on the same PC as a Windows service. This is
a one-time setup step for whoever sets up the shop's computer — the app
itself never needs internet access after this.

## Install

1. Download **MongoDB Community Server** for Windows:
   https://www.mongodb.com/try/download/community
2. Run the installer.
3. On the "Service Configuration" screen, make sure **"Install MongoDB as a
   Service"** is checked, and leave "Run service as Network Service user"
   selected (the default). Leave the default port (**27017**).
4. Finish the installer. You do **not** need to install MongoDB Compass or
   any other optional tools it offers.

That's it — the installer starts the service automatically, and Windows
will keep starting it automatically every time the PC boots, with no
further action needed.

## Verify it's running

- Press `Win + R`, type `services.msc`, press Enter.
- Find **"MongoDB Server (MongoDB)"** in the list — its Status should say
  "Running". If it says nothing / is stopped, right-click it → Start.

## If the app shows "MongoDB Not Found" on launch

This means the service isn't running. Open `services.msc` as above, find
"MongoDB Server (MongoDB)", and click Start (or right-click → Properties →
set "Startup type" to Automatic if it's been changed). Then click **Retry**
in the app's dialog — no need to restart the whole app.

## Upgrading from an older version of this app

Older versions of this app ran their own bundled database automatically —
you didn't need to install anything. If you're upgrading a shop PC that
was already using this app before, install MongoDB as above, then launch
the new version once: it automatically detects your old data and copies it
into the new real database the very first time it connects. Nothing needs
to be done manually, and your existing bills/customers are not deleted —
they're copied, and the app logs a confirmation to its console output the
first time this runs.
