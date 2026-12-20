# Journey Forever — repository instructions

## Before working
Read README.md, website/README.md and uploader/README.md, and inspect the relevant addon, website and uploader code. Agree on designs before implementing material changes unless explicitly delegated.

## Architecture and safeguards
- Keep SavedVariables parsing local (browser or uploader); never upload raw files. Preserve removal of other players' identifiers.
- Preserve private-by-default journeys, account deletion, authorization, upload limits and screenshot isolation.
- Keep authenticated pages' WoWHub assets local and preserve CSP and uploader security boundaries.
- If a change modifies website parsing or leaderboard code bundled by the uploader, bump the uploader version in the same PR; inspect the current build/version mechanism first.
- Run relevant component tests and builds; use Windows host smoke tests and manual addon/client validation where applicable. Report tests not run.

## Review and release
Keep uploader release and approval controls separate. Prepare PRs for maintainer review; do not merge, publish or deploy without authorization. Never request or expose credential values.
