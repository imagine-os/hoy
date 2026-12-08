---
date: 2026-12-08
version: pending
intent: Measure HOY's ads with Meta's browser Pixel on the public website.
---

Decision (Anuraag, 8 Dec): the standard Pixel on the page itself, only after the visitor allows it, only on public website pages (home, about, classes, class pages, modalities, schedule, teachers, plans, FAQ), never for a signed-in visitor, never on the app, sign-in, staff, contact, legal or account-deletion pages. Entering the app after the script loaded starts a fresh document. Automatic events are off; PageView and a generic ViewContent are the only events. Off unless the environment sets `META_PIXEL_ID`.

Alternative rejected: a sandboxed or separate-origin frame (#175, #187): Meta's script needs cookies and service workers, so it sent nothing.

Not covered: CompleteRegistration and InitiateCheckout (inside the app: a server-side send, later), Purchase (needs the online payment flow). Events Manager must keep automatic advanced matching off. The privacy notice needs an advertising paragraph (owner's side).

Residual risk: any script on this origin can read what the origin stores; the signed-in check and the fresh document narrow it, they do not remove it. A visitor's Allow stays on that browser until changed, including on a shared device.

Files: src/measurement/, SiteShell.tsx, website/strings.ts, App.tsx, auth/appConfig.ts, coming-soon/pages.tsx (the home page keeps the ad's query), .railway/railway.ts, server/config.mjs, server/app.mjs, server/README.md.
