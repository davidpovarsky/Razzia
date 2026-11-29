# Live deployment evidence

Deployed 29 November 2026 at 15:29 UTC. Application source:
`76f90e31d301adc0e1d0e42bfbf7f29f849342f9`, based on the previous production
revision `611b37a9f9cf9e189ee8fce72ba455c985c71b21`.

- Image: `sha256:84091de881456b6744a2bd82ca2159a48056d8856969b86c6a8215168d3a89eb`.
- Public HTML SHA256: `7252fa4cbeed6931c3c772bc6139ea3911bcbc252a578a280ff5cf289352b398`.
- 84 focused tests passed: 66 billing/core, 11 API/migration, 7 policy checks.
  Scoped format, lint, source-diff checks and application/native builds passed.
- Compiled image HTTP checks passed in an isolated container with no network:
  health, live catalog readiness, account authentication and invalid signature rejection.
- Browser checked the built candidate's pricing, login and purchase controls.
  The Studio adapter uses the existing platform components and theme tokens.
- Sandbox provider payments completed with test cards. API reconciliation granted
  one game per distinct paid order in an isolated database; no real money charged.
- Production public catalog and browser showed USD 60.13 / 83.51 / 106.89 / 167.02
  for 20 / 50 / 100 / 250 participants. Applicable tax is shown at checkout.
- Production configuration: enabled=true, configured=true, environment=live.
- Creem's signed checkout sample reached the live endpoint and returned HTTP 200
  with `received:true`. The inbox processed it without granting a real purchase:
  one processed event, zero grants and zero purchases at the post-deploy audit.
- Zero active rooms observed before cutover. Eight existing account access rights,
  388 private payload files, mounts, host configuration and phone gateway preserved.

Rollback container: `tadazz-pre-creem-76f90e31d301`.
Private stopped-data backup and operator receipts remain under
`/home/ubuntu/tadazz-unified-site-creem-76f90e31d301/` on the production host.
The operator restores the retained container on failure; it never overwrites
customer data with an automatic restore.

Creem approved live payment collection. A payout bank destination is still absent.
The owner must complete that financial confirmation directly in Creem:
https://www.creem.io/dashboard/balances/accounts . English instructions were sent
to the authorised recipient and Gmail confirmed SENT. No bank destination or
withdrawal was created by the agent. API keys and signing secret remain private.
