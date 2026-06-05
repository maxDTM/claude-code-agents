export const meta = {
  name: 'implement',
  description: 'Build out PROJECT_SCOPE.md section by section: review each plan (security/compliance/tech) before coding, implement in parallel, brief post-change review, author tests, refresh docs, and call the pm agent to reconcile scope.',
  whenToUse: 'Run after the pm agent has produced a current PROJECT_SCOPE.md and the user wants the Implementation Plan built. Pass args:{section:"<name>"} to build a single section (checkpoint style), or no args to build every incomplete section in order.',
  phases: [
    { title: 'Scope', detail: 'pm agent reads PROJECT_SCOPE.md and returns the Implementation Plan' },
    { title: 'Plan', detail: 'programmer drafts file-disjoint work units for the section' },
    { title: 'Review', detail: 'security + compliance + technology consult on the plan before any code' },
    { title: 'Implement', detail: 'fresh programmer per work unit, in parallel' },
    { title: 'Post-Change Review', detail: 'brief security/compliance/tech consult on what changed' },
    { title: 'Test', detail: 'test-engineer backfills missing tests and tests new features' },
    { title: 'Document', detail: 'documentation agent refreshes the three research docs' },
    { title: 'Reconcile', detail: 'pm agent records results into PROJECT_SCOPE.md' },
  ],
}

// ---------------------------------------------------------------------------
// Schemas — agents with a schema are forced to return validated JSON.
// ---------------------------------------------------------------------------

const SECTIONS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sections'],
  properties: {
    sections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'tasks', 'complete'],
        properties: {
          name: { type: 'string' },
          tasks: { type: 'array', items: { type: 'string' } },
          complete: { type: 'boolean', description: 'true if every task in the section is already [x]' },
        },
      },
    },
  },
}

const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['workUnits', 'risks'],
  properties: {
    workUnits: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'title', 'brief', 'files'],
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          brief: { type: 'string', description: 'Self-contained instructions; the implementer has no other context.' },
          files: { type: 'array', items: { type: 'string' }, description: 'Files this unit will create/edit. Units running in parallel MUST be file-disjoint.' },
        },
      },
    },
    risks: { type: 'array', items: { type: 'string' } },
  },
}

const REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'findings', 'blockers'],
  properties: {
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'issue', 'recommendation'],
        properties: {
          severity: { type: 'string', enum: ['blocker', 'high', 'medium', 'low', 'info'] },
          issue: { type: 'string' },
          recommendation: { type: 'string' },
        },
      },
    },
    blockers: { type: 'array', items: { type: 'string' }, description: 'Issues that must be resolved before/after coding; empty if none.' },
  },
}

const IMPL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['unitId', 'status', 'filesChanged', 'verification'],
  properties: {
    unitId: { type: 'string' },
    status: { type: 'string', enum: ['done', 'stuck'] },
    filesChanged: { type: 'array', items: { type: 'string' } },
    verification: { type: 'string', enum: ['pass', 'fail', 'none'] },
    diagnosis: { type: 'string', description: 'Required when status=stuck or verification=fail.' },
    deferred: { type: 'array', items: { type: 'string' } },
  },
}

const TEST_PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['plan', 'coversExisting', 'coversNew'],
  properties: {
    plan: { type: 'array', items: { type: 'string' } },
    coversExisting: { type: 'array', items: { type: 'string' }, description: 'Existing features/UI lacking tests that this plan now covers.' },
    coversNew: { type: 'array', items: { type: 'string' }, description: 'New features/elements from this section the plan covers.' },
  },
}

const TEST_RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['authored', 'passed', 'failed', 'summary'],
  properties: {
    authored: { type: 'array', items: { type: 'string' } },
    passed: { type: 'integer' },
    failed: { type: 'integer' },
    summary: { type: 'string' },
  },
}

const DOC_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['files', 'summary'],
  properties: {
    files: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'state'],
        properties: {
          path: { type: 'string' },
          state: { type: 'string', enum: ['created', 'updated', 'unchanged'] },
        },
      },
    },
    summary: { type: 'string' },
  },
}

const RECONCILE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['tasksMarkedDone', 'scopeChangesLogged', 'notes'],
  properties: {
    tasksMarkedDone: { type: 'array', items: { type: 'string' } },
    scopeChangesLogged: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Shared anti-monolith rule for the planning/reference files the workflow's
// agents author (section plans, ./research/PROGRAMMING-RESEARCH.md, the
// ./research/ docs). Keeps them small and cross-linked instead of growing into
// a single unwieldy file — the same discipline the PM applies to scope files.
const SPLIT_CONVENTION =
  `\n\n## File-size discipline\n` +
  `Keep planning/reference files small. When a file you author or update would exceed ~150-200 lines, ` +
  `split it into multiple focused files by stage or aspect (e.g. a long technical doc → one file per subsystem; ` +
  `a long plan → one file per work-stream) rather than letting it grow monolithic. ` +
  `Link split files BOTH ways: each child points back to its parent/index, and the parent/index lists and points at each child — no one-directional or dangling links. ` +
  `The parent/index points; it does not duplicate. Keep headings/anchors stable so cross-references survive the split.`

// Format a reviewer panel's findings into a compact brief for downstream agents.
function digestReviews(panel) {
  const lines = []
  for (const r of panel) {
    if (!r) continue
    lines.push(`### ${r.agent} — ${r.review.summary}`)
    for (const f of r.review.findings || []) {
      lines.push(`- [${f.severity}] ${f.issue} → ${f.recommendation}`)
    }
    for (const b of r.review.blockers || []) lines.push(`- BLOCKER: ${b}`)
  }
  return lines.join('\n') || '(no findings)'
}

function collectBlockers(panel) {
  const out = []
  for (const r of panel) {
    if (!r) continue
    for (const b of r.review.blockers || []) out.push(`${r.agent}: ${b}`)
  }
  return out
}

// Run the three reviewers in Consult mode over the same payload. Barrier:
// we need every reviewer's verdict before deciding whether to proceed.
async function reviewPanel(payload, phaseName, sectionName) {
  const reviewers = [
    { agent: 'security', lens: 'security vulnerabilities, auth, input handling, data exposure' },
    { agent: 'compliance', lens: 'code quality, standards, and regulatory/compliance concerns' },
    { agent: 'support', lens: 'technology choices, dependency health, version/deprecation risk' },
  ]
  const results = await parallel(reviewers.map((rv) => () =>
    agent(
      `Mode: Consult\n\nReview the following for section "${sectionName}" from a ${rv.lens} perspective. ` +
      `Return findings and any hard blockers. Do not read the whole codebase — analyze only what is given. Never edit any scope file.\n\n${payload}`,
      { agentType: rv.agent, schema: REVIEW_SCHEMA, phase: phaseName, label: `${phaseName}:${rv.agent}` }
    ).then((review) => (review ? { agent: rv.agent, review } : null))
  ))
  return results.filter(Boolean)
}

// Implement one work unit; if the programmer reports "stuck", retry up to 2x
// with the diagnosis fed back in (mirrors the old PM Step E retry cap).
async function implementUnit(unit, planRisks, reviewDigest) {
  const base =
    `You are implementing ONE self-contained work unit. You have no other context.\n\n` +
    `## Work unit ${unit.id}: ${unit.title}\n${unit.brief}\n\n` +
    `## Files you own (do not touch files outside this set — parallel peers own the rest)\n${unit.files.join('\n')}\n\n` +
    `## Plan risks to keep in mind\n${(planRisks || []).join('\n') || '(none)'}\n\n` +
    `## Reviewer guidance to incorporate (from security/compliance/technology)\n${reviewDigest}\n\n` +
    `Read CLAUDE.md and ./research/PROJECT_INFO.md first. Reuse existing code. Verify (lint/test/build), cap retries at 2. ` +
    `Never edit any scope file (the PROJECT_SCOPE.md index, ./scope/ files, or lifecycle logs). Report per your Output Contract.` +
    SPLIT_CONVENTION

  let res = await agent(base, { agentType: 'programmer', schema: IMPL_SCHEMA, phase: 'Implement', label: `impl:${unit.id}` })
  let attempt = 0
  while (res && res.status === 'stuck' && attempt < 2) {
    attempt++
    res = await agent(
      `Retry attempt ${attempt} for work unit ${unit.id}. Previous attempt was stuck:\n"${res.diagnosis || 'no diagnosis'}"\n\n` +
      `Re-approach with this in mind. Same constraints.\n\n${base}`,
      { agentType: 'programmer', schema: IMPL_SCHEMA, phase: 'Implement', label: `impl:${unit.id}:retry${attempt}` }
    )
  }
  return res
}

// ---------------------------------------------------------------------------
// Per-section pipeline
// ---------------------------------------------------------------------------

async function runSection(section, runningContext) {
  const name = section.name
  log(`▶ Section "${name}" — ${section.tasks.length} task(s)`)

  // --- Plan -----------------------------------------------------------------
  phase('Plan')
  const plan = await agent(
    `Do NOT write code. Produce a step-by-step implementation plan for this Implementation Plan section, ` +
    `broken into INDEPENDENT, FILE-DISJOINT work units that can be built in parallel (units that would touch the same ` +
    `file must be merged into one unit). Read CLAUDE.md and ./research/PROJECT_INFO.md to ground the plan.\n\n` +
    `## Section: ${name}\n${section.tasks.map((t) => `- ${t}`).join('\n')}\n\n` +
    `## Carry-over context from earlier sections (reviewer feedback, decisions)\n${runningContext || '(none yet)'}` +
    SPLIT_CONVENTION,
    { agentType: 'programmer', schema: PLAN_SCHEMA, phase: 'Plan', label: `plan:${name}` }
  )
  if (!plan || !plan.workUnits || plan.workUnits.length === 0) {
    log(`⚠ Section "${name}" produced no work units — skipping.`)
    return { name, skipped: true, reason: 'planner returned no work units' }
  }

  // --- Review BEFORE implementation ----------------------------------------
  phase('Review')
  const planPayload =
    `PROPOSED PLAN for section "${name}":\n\n` +
    plan.workUnits.map((u) => `- [${u.id}] ${u.title}: ${u.brief} (files: ${u.files.join(', ')})`).join('\n') +
    `\n\nRisks noted by planner:\n${(plan.risks || []).join('\n') || '(none)'}`
  const planReview = await reviewPanel(planPayload, 'Review', name)
  const planBlockers = collectBlockers(planReview)
  const reviewDigest = digestReviews(planReview)
  if (planBlockers.length) log(`⚠ Pre-implementation blockers in "${name}": ${planBlockers.length} (proceeding; surfaced in final report)`)

  // --- Implement (parallel, one fresh programmer per disjoint unit) ---------
  phase('Implement')
  log(`Implementing ${plan.workUnits.length} unit(s) in parallel for "${name}".`)
  const implResults = (await parallel(
    plan.workUnits.map((u) => () => implementUnit(u, plan.risks, reviewDigest))
  )).filter(Boolean)
  const done = implResults.filter((r) => r.status === 'done')
  const stuck = implResults.filter((r) => r.status === 'stuck')
  const changedFiles = Array.from(new Set(implResults.flatMap((r) => r.filesChanged || [])))

  // --- Brief post-change review (feeds updated info to pm + next planning) --
  phase('Post-Change Review')
  const changePayload =
    `BRIEF post-change review for section "${name}". The following changed:\n` +
    `Files: ${changedFiles.join(', ') || '(none reported)'}\n` +
    `Units done: ${done.map((r) => r.unitId).join(', ') || 'none'}; stuck: ${stuck.map((r) => r.unitId).join(', ') || 'none'}\n` +
    `Verification: ${implResults.map((r) => `${r.unitId}=${r.verification}`).join(', ')}\n\n` +
    `Give a QUICK pass: only flag regressions or new concerns introduced by these changes, plus one-line updated guidance for the next section.`
  const postReview = await reviewPanel(changePayload, 'Post-Change Review', name)
  const postDigest = digestReviews(postReview)
  const postBlockers = collectBlockers(postReview)

  // --- Tests: backfill existing + cover new --------------------------------
  phase('Test')
  const testPlan = await agent(
    `Mode: Author\n\nTwo objectives for section "${name}":\n` +
    `1. Backfill tests for EXISTING features or UI in the affected areas that currently lack coverage.\n` +
    `2. Author tests for the NEW features/elements introduced by this section.\n\n` +
    `Changed files: ${changedFiles.join(', ') || '(none reported)'}\n` +
    `Section tasks: ${section.tasks.join('; ')}\n\n` +
    `Return your test plan; do not write tests yet.` +
    SPLIT_CONVENTION,
    { agentType: 'test-engineer', schema: TEST_PLAN_SCHEMA, phase: 'Test', label: `test-plan:${name}` }
  )
  let testResult = null
  if (testPlan && (testPlan.plan || []).length) {
    testResult = await agent(
      `APPROVED-TEST-PLAN\n\nImplement the approved test plan for section "${name}", then run the suite (Mode: Execute) ` +
      `and report results. Plan:\n${testPlan.plan.map((p) => `- ${p}`).join('\n')}`,
      { agentType: 'test-engineer', schema: TEST_RESULT_SCHEMA, phase: 'Test', label: `test-run:${name}` }
    )
  }

  // --- Docs: incremental refresh -------------------------------------------
  phase('Document')
  const docResult = await agent(
    `Mode: Update\n\nSection "${name}" just landed. Changed files: ${changedFiles.join(', ') || '(none)'}. ` +
    `New/affected capabilities: ${section.tasks.join('; ')}. ` +
    `Refresh ./research/TECHNICAL-DOCUMENTATION.md, ./research/ONBOARDING.md, and ./research/DOCUMENTATION.md — ` +
    `update only the sections this change affects.` +
    SPLIT_CONVENTION,
    { agentType: 'documentation', schema: DOC_SCHEMA, phase: 'Document', label: `docs:${name}` }
  )

  // --- Reconcile: ONLY the pm agent may write the scope file set ------------
  phase('Reconcile')
  const reconcilePayload =
    `You are being called by the implement workflow to record results for section "${name}" into the owning ` +
    `SPRINT-*/detail file under ./scope/ and the PROJECT_SCOPE.md index rollup ` +
    `(you are the sole writer of these files). Update checkboxes and log scope/plan changes.\n\n` +
    `## Completed tasks (mark [x])\n${done.map((r) => r.unitId).join('\n') || '(none)'}\n\n` +
    `## Stuck / blocked (mark with ⚠ blocked note)\n${stuck.map((r) => `${r.unitId}: ${r.diagnosis || 'no diagnosis'}`).join('\n') || '(none)'}\n\n` +
    `## Section tasks for mapping\n${section.tasks.map((t) => `- ${t}`).join('\n')}\n\n` +
    `## Reviewer feedback to fold in (pre + post change)\nPRE:\n${reviewDigest}\n\nPOST:\n${postDigest}\n\n` +
    `## Tests\n${testResult ? testResult.summary + ` (pass ${testResult.passed}/${testResult.passed + testResult.failed})` : 'no tests authored'}\n\n` +
    `## Blockers needing a user decision\n${[...planBlockers, ...postBlockers].join('\n') || '(none)'}`
  const reconcile = await agent(reconcilePayload, { agentType: 'pm', schema: RECONCILE_SCHEMA, phase: 'Reconcile', label: `reconcile:${name}` })

  // Updated info to carry into the NEXT section's planning.
  const carry =
    `From section "${name}": ${postDigest}` +
    (stuck.length ? `\nUnresolved: ${stuck.map((r) => r.unitId).join(', ')}` : '')

  return {
    name,
    skipped: false,
    done: done.map((r) => r.unitId),
    stuck: stuck.map((r) => ({ id: r.unitId, diagnosis: r.diagnosis })),
    changedFiles,
    planBlockers,
    postBlockers,
    tests: testResult,
    docs: docResult,
    reconcile,
    carry,
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

phase('Scope')
const scope = await agent(
  `Read the PROJECT_SCOPE.md index in the current working directory (and the relevant SPRINT-*/detail files under ./scope/ it points to) ` +
  `and return the Implementation Plan as structured data: ` +
  `one entry per section (e.g. "Phase 1: Foundation"), its task lines, and whether the section is already fully complete. ` +
  `Do not modify any file.`,
  { agentType: 'pm', schema: SECTIONS_SCHEMA, phase: 'Scope', label: 'read-scope' }
)

if (!scope || !scope.sections || scope.sections.length === 0) {
  log('No Implementation Plan found in PROJECT_SCOPE.md. Run the pm agent (Phase 1) first.')
  return { error: 'no-scope' }
}

// Decide which sections to build. args.section → just that one (checkpoint mode).
const wanted = (args && args.section) ? String(args.section).toLowerCase() : null
let queue = scope.sections.filter((s) => !s.complete)
if (wanted) {
  queue = scope.sections.filter((s) => s.name.toLowerCase().includes(wanted))
  if (!queue.length) {
    log(`No section matching "${args.section}". Available: ${scope.sections.map((s) => s.name).join(' | ')}`)
    return { error: 'no-matching-section', available: scope.sections.map((s) => s.name) }
  }
}
if (!queue.length) {
  log('All sections already complete. Nothing to build.')
  return { done: true, message: 'all sections complete' }
}
log(`Building ${queue.length} section(s): ${queue.map((s) => s.name).join(' | ')}`)

// Sections run sequentially (ordered build, and each section's post-change
// review informs the next section's plan). Per-area scope files mean PM writes
// no longer contend on one document, but sequencing still chains the reviews.
// Work units WITHIN a section fan out in parallel.
const summaries = []
let runningContext = ''
for (const section of queue) {
  const result = await runSection(section, runningContext)
  summaries.push(result)
  if (result && result.carry) runningContext += `\n${result.carry}`
}

// Final full documentation pass once the build run is done.
phase('Document')
const finalDocs = await agent(
  `Mode: Full\n\nThe implement build run just finished sections: ${queue.map((s) => s.name).join(', ')}. ` +
  `Do a full consolidation pass on ./research/TECHNICAL-DOCUMENTATION.md, ./research/ONBOARDING.md, and ` +
  `./research/DOCUMENTATION.md so they reflect the current state of the codebase.`,
  { agentType: 'documentation', schema: DOC_SCHEMA, phase: 'Document', label: 'docs:final' }
)

const openBlockers = summaries.flatMap((s) => [...(s.planBlockers || []), ...(s.postBlockers || [])])
const stillStuck = summaries.flatMap((s) => (s.stuck || []).map((u) => `${s.name}/${u.id}: ${u.diagnosis}`))

return {
  sectionsBuilt: summaries.map((s) => s.name),
  completedUnits: summaries.flatMap((s) => (s.done || []).map((u) => `${s.name}/${u}`)),
  stuck: stillStuck,
  blockersNeedingUser: openBlockers,
  tests: summaries.map((s) => ({ section: s.name, result: s.tests })),
  finalDocs,
  note: 'PROJECT_SCOPE.md updated by the pm agent per section. Blockers above need a user decision before they can be cleared.',
}
