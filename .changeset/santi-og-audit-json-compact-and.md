---
"@santi020k/og": minor
---

`santi-og audit --json --compact` and `santi-og inspect --json --compact` print a one-line report that keeps every finding and the totals but leaves out the metadata of each page and the checks that passed. The audit report replaces `pages` with `pageCount`. Quality's `santi-og-json` parser reads both forms, and the audit of a 1,063-page site shrinks from 1.7 MB to 25 KB.
