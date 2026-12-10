---
date: 2026-12-10
version: pending
intent: Keep online payments dormant until the deployment switches them on.
---

"Pagar en línea" (the checkout option, the pack and trial button) is offered only when the web service has `ONLINE_PAYMENTS_ENABLED=true`, exactly that string. Unset, empty or any other value: customers see what they saw before, and the browser never books an online hold or asks for a checkout. The switch reaches the browser through `/app-config.json` (`onlinePayments: true`, absent otherwise). An online hold that already exists still reads as online; the return page and the notification forwarder work with or without the switch (Company OS answers the notification 404 while it is off). Set by hand in Railway on the test and the production web service; declared `preserve()` in `.railway/railway.ts`, so a deploy never wipes it.
