---
"@chartpatch/mcp": patch
---

Load local `.csv` files with `chartpatch-mcp --dataset`. The first row names the fields, empty cells become `null`, and a malformed file stops the server with the line number of the problem.
