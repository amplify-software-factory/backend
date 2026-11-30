# Changelog
Notable changes to the backend. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html), with the bump rules in the backend
coding standards §9.2.
## [0.1.0] - 2026-12-01
The first template release.
### Added
- Sign-in with email, Google and Apple, with sign-up linking.
- Users, organizations with members, roles, invitations and ownership transfer.
- Onboarding progress, legal acceptance, notifications and their counters, the audit log, idempotent writes.
- Device installs, an assets bucket behind a CDN, alarms, a Stripe webhook receiver.
- Live smoke checks, release scripts and CI.
