# Connector Retry Dry-Run Skill

Local-first retry planner for connector actions with idempotency and approval evidence.

## Quickstart

```bash
npm install
npm run release:check
npm run cli -- plan fixtures/slack-failure.json --out .tmp/retry-plan.md --json .tmp/retry-plan.json
npm run cli -- check .tmp/retry-plan.json --require-approval risky
```

`npm run cli --` builds and runs the checkout's local CLI; no global install or
package link is required.

`--require-approval` accepts `none`, `risky` (the default), or `all`:

- `none` performs structural and retry-safety checks without imposing an
  approval policy.
- `risky` accepts generated safe plans and requires approval guidance on risky
  plans.
- `all` is an intentional rejecting gate for any plan without approval
  guidance. Generated safe plans always have `approval: "none"`, so they fail
  this policy with an actionable message and exit status `1`; use `risky` or
  `none` when safe plans should be accepted. Do not edit a safe plan to add
  approval: the schema deliberately rejects that inconsistent state.

For example, the following generated safe plan passes `none` and `risky`, but
is deliberately rejected by `all`:

```bash
printf '%s\n' '{"connector":"github","action":"issues.get","status":"failed"}' > .tmp/safe-log.json
npm run cli -- plan .tmp/safe-log.json --json .tmp/safe-plan.json
npm run cli -- check .tmp/safe-plan.json --require-approval none
npm run cli -- check .tmp/safe-plan.json --require-approval risky
if npm run cli -- check .tmp/safe-plan.json --require-approval all; then
  echo 'unexpected: all accepted a plan without approval guidance' >&2
  exit 1
fi
```

## JSON inputs

An action log must be a JSON object with non-empty string `connector` and
`action` fields. Optional `status`, `error`, and `idempotencyKey` values must be
non-empty strings (`idempotencyKey` may also be `null`); `payload` must be an
object, and `evidence` must be an array of non-empty strings.

Status matching is case-insensitive and ignores surrounding whitespace.
`success`, `succeeded`, `successful`, `complete`, and `completed` mean the
action already finished successfully. These records always produce a
`do_not_retry` plan, before read-only, mutation, or idempotency heuristics are
considered, because retrying completed work can duplicate effects. Other
terminal statuses, including `failed`, continue through the normal action and
idempotency classification. The in-flight statuses `pending`, `queued`,
`running`, and `in_progress` always produce a `do_not_retry` plan with guidance
to wait for a terminal status and inspect provider state; an idempotency key
does not make a concurrent attempt safe. Unknown non-empty statuses are
accepted as provider evidence and do not imply completion or in-flight work.

A saved retry plan must contain non-empty string `source`, `connector`, and
`action` fields; a supported `classification` and `approval`; non-empty string
arrays for `rationale` and `nextSteps`; and a string array for `evidence`.
Classification, approval, and idempotency must agree:

- `safe` requires `approval: "none"`.
- `needs_idempotency_key` requires `approval: "required"` and no key.
- `needs_human_approval` requires a key and `recommended` or `required`
  approval. A key's presence is not evidence of provider support or safe reuse;
  generated plans require provider-contract verification and human approval
  before any retry.
- `do_not_retry` requires `approval: "required"`.

Mutation detection recognizes boundary-delimited action verbs in the action name and in top-level string payload fields `operation`, `action`, and `method`. These explicit operation fields use the same tokenization as action names, so (for example) `{ "operation": "delete" }` is non-retryable even when the action name is `execute`. Other payload content is not recursively interpreted as an operation. A payload with no recognized mutation evidence does not itself change classification.

Mutation detection recognizes boundary-delimited action verbs including
`post`, `send`, `comment`, `create`, `update`, `patch`, `put`, `upsert`,
`add`, `edit`, `set`, `move`, `delete`, `remove`, `archive`, `write`, `publish`,
`upload`, `reply`, `close`, `disable`, and `cancel`. Destructive or
state-closing verbs (`delete`, `remove`, `archive`, `close`, `disable`, and
`cancel`) are classified as `do_not_retry`; the other mutation verbs follow
the idempotency-key policy above. A supplied key does not establish that the
provider honors it, its scope covers this operation, or reuse is permitted;
verify those contract details and that the original request did not complete
before requesting human approval. Camel/Pascal names split both ordinary word transitions (`crmWrite`)
and acronym-to-word transitions (`CRMWrite`, `HTTPDelete`); acronym-containing
read actions such as `CRMRead` remain safe. See
[the safety model](docs/SAFETY.md#action-name-heuristic) for boundary examples
and limitations.

The library validators throw deterministic field-specific errors. The CLI
prints the same error to standard error and exits nonzero for malformed input,
tampered/inconsistent plans, or unsupported approval policy values.
Command-line usage errors (unknown, duplicate, misplaced, or valueless options
and unexpected positional arguments) print actionable help to standard error,
exit with status `2`, and are rejected before any output artifact is created.

## Runnable Demo

Compare two checked-in failure scenarios without connector credentials, network
access, or output files:

```bash
npm run demo
```

The Slack fixture models a timed-out message post without an idempotency key, so
the planner classifies it as `needs_idempotency_key` with required approval. The
CRM fixture includes an idempotency key, so it is classified as
`needs_human_approval` with required approval. Key presence alone is not proof
that a provider supports idempotency or permits reuse: verify the operation's
provider documentation, key scope, and reuse rules before considering at most
one retry with the same key.
The demo renders both Markdown plans to standard output and does not execute a
retry.

### Markdown rendering contract

Plan-derived text is rendered as literal field or list-item content. Line
breaks and other whitespace are collapsed to a single space, and Markdown
control characters are backslash-escaped. A connector, action, rationale,
evidence, source, or next-step value therefore cannot introduce a heading,
list item, link, or inline formatting into the generated plan. Ordinary text
remains readable; use the JSON plan when exact original whitespace is needed.

## Library

Import from `connector-retry-dryrun-skill` to build local-first automation around the same deterministic planner.

```js
import { planFromLog } from "connector-retry-dryrun-skill";

const plan = planFromLog("failed-action.json", {
  connector: "github",
  action: "issues.get",
  status: "failed"
});

console.log(plan.classification); // safe
```

## Safety Notes

- No live connector calls.
- No credential reads.
- No publishing, tagging, or release creation.
- Treat generated Markdown and JSON as review evidence, not execution approval.

## Feedback

This project does not collect telemetry. See [how to share feedback](docs/FEEDBACK.md) for the voluntary issue/PR path and privacy guidance. No external user observations have been collected yet.

## Limitations

V1 uses conservative heuristics and fixture inputs. Provider-specific state should still be checked by a human before risky external actions.

## Verification

```bash
npm run check
npm test
npm run smoke
npm run package:smoke
npm run release:check
```

`release:check` is the CI and release-candidate gate. It runs TypeScript checks,
fixture-backed tests, the CLI retry-plan smoke path, and an npm pack dry run
after building the CLI.
