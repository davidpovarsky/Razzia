# Tadazz AI Support foundation (not live)
Node 24; no external dependencies. Run: node --test *.test.mjs
This package deliberately has no HTTP listener, no automatic AI activation and no real provider credentials. Only trusted adapters may invoke the internal policy. See docs/tadazz-ai-support/ARCHITECTURE.md for exact integration contracts, pending gaps, provider and acceptance gates. All provider tests use fake fetch. Do not deploy this scaffold as customer support.
