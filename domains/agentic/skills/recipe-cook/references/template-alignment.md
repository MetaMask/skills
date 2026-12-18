# Portable execution templates

An execution template is a phased Markdown checklist. TASK.md carries the request and required inputs; CHECKLIST.md is the sole step list. Use the same template content and provenance whether invoked by an engineer or another tool.

Step 1 of every template is a self-contained handoff check: it names the one file to read, carries no rule references, and tells the worker to mark it before reading anything else. Keep it that way; workers that hit a reference in step 1 read the whole skill first and mark nothing.

A `[PROOF: <path>]` marker on a step title tells the task marker to refuse that step until the task-relative path exists and is non-empty, and to refuse completion when it changed after the step's last mark. Declare one only when that step itself writes one fixed artifact under `artifacts/` and names it in its instructions. Leave optional or conditional steps unmarked, and files another step rewrites (`review.md`, `learnings.md`) or a step writing several outputs.

Complete the work, write the declared outputs, invoke the task marker, and return the outcome. A completion signal does not publish or clean up resources. Publication is a separately invoked workflow. A caller may impose additional requirements through the task contract, but the skill does not detect or branch on the caller's identity.

`recipe-qa` accepts PR, range and daily scopes. PR runtime validation selects `qa/default`; `qa/pr.mobile` and `qa/pr.extension` are explicit `--template` choices. Static Perps review uses the installed `mms-perps-review-pr/SKILL.md` checklist directly and never launches an app. For a frozen source bundle, the parent task registers the shared skill and repository overlay as consecutive child checklists. No duplicate template catalog is required.

Workflow skills require explicit invocation. Descriptions, labels and changed paths only filter compatible content after invocation. `mm-harness` provides portable task-directory and recipe commands; no control-plane installation or configuration is required.
