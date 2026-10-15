<!-- build-lane:begin — managed by `build-lane init`; edits inside these markers are overwritten -->
## Build lane project

This project uses the build lane (`/build <goal>`), not the spec kit: no spec phases, approvals or task check-offs apply here.
- State is `BRIEF.md` + git. `/build` starts or resumes; a `## Finish` section means done.
- Work through to done. Stop only if the goal or a success example would change, an external or destructive action is needed, or a stated constraint would be crossed.
- Success examples in `BRIEF.md` are append-only: never edit or delete one to make it pass.
- Run every check as `~/.claude/build-lane/bin/build-check <name> -- <cmd>`. Claim only checks that are in `.build/checks.log`.
- Stay inside this directory. A hook asks the owner before writes outside it, force-push, publish/deploy, sudo, or touching other repos.
- Never report a check or review as passed when it did not run.
<!-- build-lane:end -->
