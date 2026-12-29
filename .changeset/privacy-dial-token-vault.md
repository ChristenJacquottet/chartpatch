---
"@chartpatch/agent": patch
"@chartpatch/ai-sdk": patch
---

Add a 3-tier configurable `PrivacyMode` (`strict-zero-row`, `pseudonymized-vault`, `aggregated-only`) and zero-dependency streaming PII token vault (`createPrivacyVault`) to `@chartpatch/agent`, and wire optional `privacyMode` and `vault` support into `@chartpatch/ai-sdk`'s `chartTool()` while keeping `strict-zero-row` as the backward-compatible default.
