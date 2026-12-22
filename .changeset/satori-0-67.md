---
"@santi020k/og": patch
---

Satori 0.67.1 renders the cards. Its new legacy compatibility flags are opt-in, so cards look the same, but each card's cache key changes and the cards regenerate once.

The worker pool now reports a renderer crash to active and queued jobs even when the renderer throws a string.
