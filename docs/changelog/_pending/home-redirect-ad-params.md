---
date: 2026-12-08
version: pending
intent: The home page redirect keeps only the ad parameters.
---

Decision: v1.8.0 kept the whole query, so edition settings (`?motion=on`) stayed on the home page and its menu links, which the released-website cursor check does not expect. Only `utm_*` and `fbclid` are kept now; everything else is dropped as before v1.8.0.

Alternative rejected: changing the release check to accept the wider behaviour.

Files: coming-soon/pages.tsx, measurement/pixelPolicy.ts.
