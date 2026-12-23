# Security policy

## Supported versions

Chartpatch is an engineering preview (`0.1.0-preview.N`). Only the latest preview gets fixes.

## Reporting a vulnerability

Use **Security → Report a vulnerability** on this repository. The report is private to you and the maintainer. Please do not open a public issue for a vulnerability.

Include the affected package or block, its version, and a reproduction that uses synthetic data. Never include real credentials, tokens, tenant hostnames, or customer data. If a report needs a live system to reproduce, describe the setup instead.

You should get an acknowledgement within five working days.

## Scope

The areas where security matters most:

- `@chartpatch/thoughtspot/server` and the reference gateway in `apps/web/server`. This covers token handling, tenant and scope authorization, conversation ownership, and upstream host pinning.
- Secret isolation: no privileged material may reach client bundles or the registry. `pnpm check:secrets` enforces this.
- Rendering untrusted labels and model-proposed chart specs. Chartpatch never executes model-generated code or raw renderer options.

Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc. Vulnerabilities in ThoughtSpot itself should go to ThoughtSpot.
