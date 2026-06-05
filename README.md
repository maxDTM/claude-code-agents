# Custom Claude Agents and Workflow

## Agents

### Planning                                                               

- **pm** — Project Manager / Scope Designer. Sole writer of the project scope file set (PROJECT_SCOPE.md, ./scope/, lifecycle logs). Designs scope when none exists; tracks progress, warns about scope creep, and records build results otherwise.

### Implementation

- **programmer** — Focused generalist coding agent across any domain (hardware, firmware, drivers, web, mobile). Implements features, fixes bugs, refactors. Not for audits/reviews.

### Review / audit (each supports Consult mode for a plan/snippet, and Report mode for a full codebase audit)

- **security** — Security reviews: vulnerabilities, auth, input handling, data exposure, data-flow tracing. Writes ./research/SECFILE.md in Report mode.
- **compliance** — Code quality and compliance/regulatory reviews (e.g. SOC2, HIPAA). Can add JSDoc. Writes ./research/COMPLIANCE.md in Report mode.
- **support** — Technology-stack analysis: dependency health, version/deprecation risk, tech/migration
    choices. Writes ./research/TECHFILE.md in Report mode.

### Testing
- **test-engineer** — Authors and runs tests (unit/integration/UI/UX) in an adjacent sandbox so source isn't altered. Two modes: Author (build/update tests, gated by an approved plan) and Execute (run the suite and report).

### Documentation
- **documentation** — Maintains three living docs in ./research/: TECHNICAL-DOCUMENTATION.md, ONBOARDING.md, and DOCUMENTATION.md. Modes: Full (build/rebuild) and Update (incremental). Does not modify source or PROJECT_SCOPE.md.



## Workflows

### Implement.js

Custom workflow built to take a rough feature plan or app structure and divide into stages, assigning the various agents above to tasks they excel at, planning and iterating until completion with no user input. Guesses made by the agents are recorded in a GUESSES.md file. If the plan includes bugfixes a CAUSES.md file is built with the best guess at why the issue happened, so the rough plan or workflow structure can be positively refined with each run. The workflow runs a fixed per-section pipeline, agent count scales with sections × the agents each section spawns.

Each section runs this sequence:

- *Plan* — 1 programmer agent
- *Review* (pre-code) — a panel of 3 agents (security + compliance + support/technology)
- *Implement* — 1 fresh programmer per file-disjoint work unit (often several per section, run in parallel)
- *Post-Change Review* — another panel of 3 agents
- *Test* — up to 2 (test-plan author + test-run)
- *Document* — 1
- *Reconcile* — 1 pm agent

