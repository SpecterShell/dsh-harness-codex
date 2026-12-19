# Security policy

## Supported versions

Security fixes target the latest release.

## Reporting a vulnerability

Do not open a public issue. Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/SpecterShell/dsh-harness-codex/security/advisories/new). Expect a response within a week.

Include the package version, DSH version, provider and model, and the steps or sanitized session log needed to reproduce the issue.

## Scope

This package executes shell commands on the user's machine on behalf of the agent under DSH's sandbox and approval policy. Any command that escapes sandbox confinement or approval, or any cross-agent session leak, is a security bug in this package.

Issues in DeepSeek Harness itself, its sandbox implementation, or an upstream model provider belong to those respective projects.

## Verifying a release

Every release publishes with npm provenance, and the GitHub release tarball carries a build-provenance attestation:

```sh
npm audit signatures
gh attestation verify dsh-harness-codex-X.Y.Z.tgz --repo SpecterShell/dsh-harness-codex
```
