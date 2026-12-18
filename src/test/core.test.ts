import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cliPath = path.join(projectRoot, 'dist/src/cli.js');
const fixturePath = path.join(projectRoot, 'fixtures/slack-failure.json');
import { classify, planFromLog, renderMarkdown, checkPlan, validateActionLog, validateRetryPlan } from '../index.js';
const actionCases = [
  ['post_message', 'needs_idempotency_key'],
  ['contact.update', 'needs_idempotency_key'],
  ['messages.publish', 'needs_idempotency_key'],
  ['files/upload', 'needs_idempotency_key'],
  ['contacts.patch', 'needs_idempotency_key'],
  ['patchContact', 'needs_idempotency_key'],
  ['data/put', 'needs_idempotency_key'],
  ['putRecord', 'needs_idempotency_key'],
  ['records-upsert', 'needs_idempotency_key'],
  ['upsertRecord', 'needs_idempotency_key'],
  ['members.add', 'needs_idempotency_key'],
  ['addMember', 'needs_idempotency_key'],
  ['messages.edit', 'needs_idempotency_key'],
  ['editMessage', 'needs_idempotency_key'],
  ['contacts.set', 'needs_idempotency_key'],
  ['setContact', 'needs_idempotency_key'],
  ['files.move', 'needs_idempotency_key'],
  ['moveFile', 'needs_idempotency_key'],
  ['CRMWrite', 'needs_idempotency_key'],
  ['messages.reply', 'needs_idempotency_key'],
  ['replyMessage', 'needs_idempotency_key'],
  ['messages.delete', 'do_not_retry'],
  ['files.remove', 'do_not_retry'],
  ['removeFile', 'do_not_retry'],
  ['messages_archive', 'do_not_retry'],
  ['archiveMessage', 'do_not_retry'],
  ['HTTPDelete', 'do_not_retry'],
  ['issues.close', 'do_not_retry'],
  ['closeIssue', 'do_not_retry'],
  ['users.disable', 'do_not_retry'],
  ['disableUser', 'do_not_retry'],
  ['calendar.cancel', 'do_not_retry'],
  ['cancelEvent', 'do_not_retry'],
  ['grantRole', 'needs_idempotency_key'],
  ['revokeAccess', 'needs_idempotency_key'],
  ['permissions.grant', 'needs_idempotency_key'],
  ['permissions.revoke', 'needs_idempotency_key'],
  ['messages.get', 'safe'],
  ['messages.favorite', 'needs_idempotency_key'],
  ['favoriteMessage', 'needs_idempotency_key'],
  ['messages.star', 'needs_idempotency_key'],
  ['starMessage', 'needs_idempotency_key'],
  ['CRMRead', 'safe'],
  ['HTTPGet', 'safe'],
  ['files.list', 'safe'],
  ['reports.getPostmortem', 'safe'],
  ['contacts.dispatch', 'safe'],
  ['records.putative', 'safe'],
  ['files.removedAt', 'safe'],
  ['messages.archivedList', 'safe'],
  ['members.address', 'safe'],
  ['catalogs.additionalInfo', 'safe'],
  ['messages.credit', 'safe'],
  ['contacts.settings', 'safe'],
  ['files.movement', 'safe'],
  ['reports.closedAt', 'safe'],
  ['messages.replies.list', 'safe'],
  ['users.disabledList', 'safe'],
  ['calendar.cancellationPolicy', 'safe'],
] as const;
test('every classify result validates as a retry plan across status, mutation, and key branches', () => {
  const statuses = [undefined, 'failed', 'success', 'completed', 'pending', 'running'];
  const actions = ['messages.get', 'post_message', 'files.remove'];
  const keys = [undefined, null, 'key-1'];
  for (const status of statuses) {
    for (const action of actions) {
      for (const idempotencyKey of keys) {
        const log = { connector: 'test', action, ...(status === undefined ? {} : { status }), ...(idempotencyKey === undefined ? {} : { idempotencyKey }) };
        const result = classify(log);
        assert.doesNotThrow(() => validateRetryPlan({ source: 'fixture.json', ...result }), JSON.stringify(log));
      }
    }
  }
});
test('classifies boundary-delimited mutation verbs without read-name false positives', () => {
  for (const [action, classification] of actionCases) {
    const plan = planFromLog('fixture.json', { connector: 'test', action });
    assert.equal(plan.classification, classification, action);
    assert.equal(plan.approval === 'none', classification === 'safe', action);
  }
});
test('rejects empty and whitespace-only idempotency keys on action logs and retry plans', () => {
  for (const idempotencyKey of ['', '   ', '\t\n']) {
    assert.throws(() => validateActionLog({ connector: 'test', action: 'post_message', idempotencyKey }), /idempotencyKey must be a non-empty string/);
    assert.throws(() => validateRetryPlan({ source: 'fixture.json', connector: 'test', action: 'post_message', classification: 'needs_human_approval', approval: 'recommended', rationale: ['x'], evidence: [], nextSteps: ['x'], idempotencyKey }), /idempotencyKey must be a non-empty string/);
    assert.throws(() => classify({ connector: 'test', action: 'post_message', idempotencyKey }), /idempotencyKey must be a non-empty string/);
  }
});
test('classifies payload operation evidence as mutation, including destructive operations', () => {
  const remove = classify({ connector: 'test', action: 'execute', payload: { operation: 'delete' } });
  assert.equal(remove.classification, 'do_not_retry');
  assert.equal(remove.approval, 'required');
  const update = classify({ connector: 'test', action: 'execute', payload: { operation: 'record.update' } });
  assert.equal(update.classification, 'needs_idempotency_key');
  assert.equal(update.approval, 'required');
  assert.equal(classify({ connector: 'test', action: 'execute', payload: { operation: 'read' } }).classification, 'safe');
  assert.equal(classify({ connector: 'test', action: 'execute', payload: { data: { operation: 'delete' } } }).classification, 'safe');
});
test('classifies mutation without idempotency as approval gated', () => { const log = JSON.parse(fs.readFileSync(fixturePath,'utf8')); const plan = planFromLog('fixtures/slack-failure.json', log); assert.equal(plan.classification, 'needs_idempotency_key'); assert.equal(checkPlan(plan).length, 0); });
test('classifies keyed update with mandatory provider verification and approval', () => { const log = JSON.parse(fs.readFileSync(path.join(projectRoot, 'fixtures/crm-update.json'),'utf8')); const plan = planFromLog('fixtures/crm-update.json', log); assert.equal(plan.classification, 'needs_human_approval'); assert.equal(plan.approval, 'required'); assert.match(plan.rationale.join(' '), /does not prove the provider supports it/); assert.match(plan.nextSteps.join(' '), /documents idempotency support/); assert.match(plan.nextSteps.join(' '), /permits reusing this exact key/); });
test('classifies keyed reversible mutations with mandatory provider verification', () => {
  for (const action of ['contacts.patch', 'putRecord', 'records-upsert', 'members.add', 'addMember', 'messages.edit', 'setContact', 'files.move', 'CRMWrite']) {
    const plan = planFromLog('fixture.json', { connector: 'test', action, idempotencyKey: 'key-1' });
    assert.equal(plan.classification, 'needs_human_approval', action);
    assert.equal(plan.approval, 'required', action);
    assert.match(plan.nextSteps.join(' '), /Verify the provider documents idempotency support/, action);
    assert.match(plan.nextSteps.join(' '), /permits reusing this exact key/, action);
  }
});
test('keeps keyed irreversible actions non-retryable', () => {
  for (const action of ['files.remove', 'archiveMessage', 'closeIssue', 'users.disable', 'cancelEvent']) {
    const plan = planFromLog('fixture.json', { connector: 'test', action, idempotencyKey: 'key-1' });
    assert.equal(plan.classification, 'do_not_retry', action);
    assert.equal(plan.approval, 'required', action);
  }
});
test('blocks retries for successful and completed records before action heuristics', () => {
  for (const status of ['success', 'succeeded', 'successful', 'complete', 'completed', ' COMPLETED ']) {
    for (const input of [
      { connector: 'test', action: 'messages.get', status },
      { connector: 'test', action: 'post_message', status },
      { connector: 'test', action: 'post_message', status, idempotencyKey: 'already-done' },
    ]) {
      const plan = planFromLog('fixture.json', input);
      assert.equal(plan.classification, 'do_not_retry', `${status}: ${input.action}`);
      assert.equal(plan.approval, 'required');
      assert.match(plan.rationale[0], /successful completion/);
      assert.match(plan.nextSteps[0], /Do not retry/);
      assert.deepEqual(checkPlan(plan), ['plan is marked do_not_retry']);
    }
  }
});
test('continues normal retry classification for failed records', () => {
  assert.equal(planFromLog('fixture.json', { connector: 'test', action: 'messages.get', status: 'failed' }).classification, 'safe');
  assert.equal(planFromLog('fixture.json', { connector: 'test', action: 'post_message', status: 'failed' }).classification, 'needs_idempotency_key');
  const keyed = planFromLog('fixture.json', { connector: 'test', action: 'post_message', status: 'failed', idempotencyKey: 'retry-1' });
  assert.equal(keyed.classification, 'needs_human_approval');
  assert.equal(keyed.approval, 'required');
  assert.match(keyed.nextSteps.join(' '), /Verify the provider documents idempotency support/);
});
test('reports the exact diagnostic for unknown terminal-like provider statuses', () => {
  const diagnostic = 'action log.status must be one of: failed, failure, error, errored, timeout, timed_out, success, succeeded, successful, complete, completed, pending, queued, running, in_progress';
  for (const status of ['done', 'timed_out-ish', ' SUCCESSFUL? ']) {
    for (const action of ['messages.get', 'post_message']) {
      const log = { connector: 'crm', action, status };
      assert.throws(() => validateActionLog(log), { message: diagnostic });
      assert.throws(() => planFromLog('fixture.json', log), { message: diagnostic });
    }
  }
  for (const status of [' ', '\t\n']) {
    assert.throws(() => validateActionLog({ connector: 'crm', action: 'messages.get', status }), { message: 'action log.status must be a non-empty string' });
  }
});
test('blocks retries while actions have an in-flight status', () => {
  for (const status of ['pending', 'queued', 'running', 'in_progress', ' PENDING ']) {
    const plan = planFromLog('fixture.json', {
      connector: 'crm',
      action: 'contact.update',
      status,
      idempotencyKey: 'retry-1',
    });
    assert.equal(plan.classification, 'do_not_retry', status);
    assert.equal(plan.approval, 'required', status);
    assert.match(plan.rationale[0], /may still be active/, status);
    assert.match(plan.nextSteps.join(' '), /Wait for a terminal status/, status);
    assert.match(plan.nextSteps.join(' '), /Inspect provider state/, status);
    assert.doesNotMatch(plan.nextSteps.join(' '), /Retry once/, status);
    assert.deepEqual(checkPlan(plan), ['plan is marked do_not_retry'], status);
  }
});
test('validates every checked-in action log fixture', () => {
  for (const file of fs.readdirSync(path.join(projectRoot, 'fixtures')).filter((name) => name.endsWith('.json'))) {
    assert.doesNotThrow(() => validateActionLog(JSON.parse(fs.readFileSync(path.join(projectRoot, 'fixtures', file), 'utf8'))));
  }
});
test('rejects missing and malformed action log fields', () => {
  assert.throws(() => validateActionLog({}), /action log\.connector must be a non-empty string/);
  assert.throws(() => validateActionLog({ connector: 'slack', action: '', evidence: [] }), /action log\.action must be a non-empty string/);
  assert.throws(() => validateActionLog({ connector: 'slack', action: 'messages.get', evidence: [3] }), /action log\.evidence\[0\] must be a non-empty string/);
});
test('rejects malformed and internally inconsistent retry plans', () => {
  assert.throws(() => validateRetryPlan({}), /retry plan\.source must be a non-empty string/);
  const safe = planFromLog('fixture.json', { connector: 'github', action: 'issues.get' });
  assert.doesNotThrow(() => validateRetryPlan(safe));
  assert.throws(() => validateRetryPlan({ ...safe, classification: 'unknown' }), /retry plan\.classification must be one of/);
  assert.throws(() => validateRetryPlan({ ...safe, approval: 'required' }), /safe classification requires approval "none"/);
  assert.throws(() => validateRetryPlan({ ...safe, rationale: [] }), /retry plan\.rationale must contain at least one item/);
  assert.throws(() => validateRetryPlan({ ...safe, evidence: 'none' }), /retry plan\.evidence must be an array/);
  assert.throws(() => validateRetryPlan({ ...safe, nextSteps: [] }), /retry plan\.nextSteps must contain at least one item/);
});
test('checkPlan validates plans before applying policy', () => {
  assert.throws(() => checkPlan({} as never), /retry plan\.source must be a non-empty string/);
  assert.throws(() => renderMarkdown({} as never), /retry plan\.source must be a non-empty string/);
  const keyed = planFromLog('fixture.json', { connector: 'crm', action: 'contact.update', idempotencyKey: 'key-1' });
  assert.throws(() => checkPlan({ ...keyed, idempotencyKey: null }), /needs_human_approval classification requires a non-empty idempotencyKey/);
});
test('renderMarkdown keeps multiline and Markdown controls inside their fields', () => {
  const plan = planFromLog('logs/[retry] #1.json\n## forged heading', {
    connector: 'demo_*connector*\n- forged item',
    action: 'messages.get\n1. forged step',
    evidence: ['first line\n## Unexpected section', '[ordinary proof](https://example.test)'],
  });
  plan.rationale = ['Read-only **rationale**\n> forged quote'];
  plan.nextSteps = ['Review `output`\n- forged next step'];
  const markdown = renderMarkdown(plan);
  assert.match(markdown, /Source: logs\/\\\[retry\\\] \\#1\\\.json \\#\\# forged heading/);
  assert.match(markdown, /Connector: demo\\_\\\*connector\\\* \\\- forged item/);
  assert.match(markdown, /Action: messages\\\.get 1\\\. forged step/);
  assert.match(markdown, /- first line \\#\\# Unexpected section/);
  assert.match(markdown, /- \\\[ordinary proof\\\]\\\(https:\/\/example\\\.test\\\)/);
  assert.match(markdown, /- Read\\-only \\\*\\\*rationale\\\*\\\* \\> forged quote/);
  assert.match(markdown, /- Review \\`output\\` \\\- forged next step/);
  assert.equal(markdown.match(/^## /gm)?.length, 3);
  assert.equal(markdown.match(/^- /gm)?.length, 4);
});
test('compiled CLI renders hostile log text as literal single-line field content', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'connector-retry-markdown-'));
  const input = path.join(directory, 'hostile-log.json');
  fs.writeFileSync(input, JSON.stringify({
    connector: 'demo\n## Connector heading',
    action: 'messages.get\n- action item',
    evidence: ['proof\n1. evidence item', '**bold evidence**'],
  }));
  const result = spawnSync(process.execPath, [cliPath, 'plan', input], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Connector: demo \\#\\# Connector heading/);
  assert.match(result.stdout, /Action: messages\\\.get \\\- action item/);
  assert.match(result.stdout, /- proof 1\\\. evidence item/);
  assert.match(result.stdout, /- \\\*\\\*bold evidence\\\*\\\*/);
  assert.equal(result.stdout.match(/^## /gm)?.length, 3);
});
test('applies every approval policy consistently to generated safe plans', () => {
  const safe = planFromLog('fixture.json', { connector: 'github', action: 'issues.get' });
  assert.deepEqual(checkPlan(safe, 'none'), []);
  assert.deepEqual(checkPlan(safe, 'risky'), []);
  assert.deepEqual(checkPlan(safe, 'all'), [
    'approval policy "all" rejects safe plans because they have no approval requirement; use "risky" or "none" to accept a safe plan',
  ]);
});
test('compiled CLI rejects empty input, tampered plans, and unsupported approval policy', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'connector-retry-test-'));
  const empty = path.join(directory, 'empty.json');
  fs.writeFileSync(empty, '{}\n');
  const planResult = spawnSync(process.execPath, [cliPath, 'plan', empty], { encoding: 'utf8' });
  assert.notEqual(planResult.status, 0);
  assert.match(planResult.stderr, /action log\.connector must be a non-empty string/);
  const checkResult = spawnSync(process.execPath, [cliPath, 'check', empty], { encoding: 'utf8' });
  assert.notEqual(checkResult.status, 0);
  assert.match(checkResult.stderr, /retry plan\.source must be a non-empty string/);
  const fixturePlan = planFromLog('fixture.json', { connector: 'github', action: 'issues.get' });
  const valid = path.join(directory, 'valid.json');
  fs.writeFileSync(valid, JSON.stringify(fixturePlan));
  const policyResult = spawnSync(process.execPath, [cliPath, 'check', valid, '--require-approval', 'invalid'], { encoding: 'utf8' });
  assert.notEqual(policyResult.status, 0);
  assert.match(policyResult.stderr, /--require-approval must be one of/);
});
test('compiled CLI applies mutation boundaries to action logs', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'connector-retry-actions-'));
  for (const [action, classification] of actionCases) {
    const input = path.join(directory, `${action.replaceAll(/[^a-z0-9]/gi, '-')}.json`);
    const output = path.join(directory, `${action.replaceAll(/[^a-z0-9]/gi, '-')}-plan.json`);
    fs.writeFileSync(input, JSON.stringify({ connector: 'test', action }));
    const result = spawnSync(process.execPath, [cliPath, 'plan', input, '--json', output], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${action}: ${result.stderr}`);
    assert.equal(JSON.parse(fs.readFileSync(output, 'utf8')).classification, classification, action);
  }
});
test('compiled CLI emits blocked plans for completed and in-flight actions and retry plans for failures', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'connector-retry-statuses-'));
  const cases = [
    { name: 'completed-read', log: { connector: 'test', action: 'messages.get', status: 'completed' }, classification: 'do_not_retry' },
    { name: 'succeeded-mutation-keyed', log: { connector: 'test', action: 'post_message', status: 'succeeded', idempotencyKey: 'done-1' }, classification: 'do_not_retry' },
    ...['pending', 'queued', 'running', 'in_progress'].map((status) => ({
      name: `${status}-mutation-keyed`,
      log: { connector: 'test', action: 'post_message', status, idempotencyKey: 'retry-1' },
      classification: 'do_not_retry',
    })),
    { name: 'failed-mutation-keyed', log: { connector: 'test', action: 'post_message', status: 'failed', idempotencyKey: 'retry-1' }, classification: 'needs_human_approval' },
  ];
  for (const item of cases) {
    const input = path.join(directory, `${item.name}.json`);
    const output = path.join(directory, `${item.name}-plan.json`);
    fs.writeFileSync(input, JSON.stringify(item.log));
    const result = spawnSync(process.execPath, [cliPath, 'plan', input, '--json', output], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const generated = JSON.parse(fs.readFileSync(output, 'utf8'));
    assert.equal(generated.classification, item.classification);
    if (['pending', 'queued', 'running', 'in_progress'].includes(item.log.status)) {
      assert.match(generated.nextSteps.join(' '), /Wait for a terminal status/);
      assert.doesNotMatch(generated.nextSteps.join(' '), /Retry once/);
    }
  }
});
test('compiled CLI reports safe-plan outcomes for every approval policy', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'connector-retry-policies-'));
  const input = path.join(directory, 'safe-log.json');
  const output = path.join(directory, 'safe-plan.json');
  fs.writeFileSync(input, JSON.stringify({ connector: 'github', action: 'issues.get', status: 'failed' }));
  const plan = spawnSync(process.execPath, [cliPath, 'plan', input, '--json', output], { encoding: 'utf8' });
  assert.equal(plan.status, 0, plan.stderr);
  for (const policy of ['none', 'risky']) {
    const check = spawnSync(process.execPath, [cliPath, 'check', output, '--require-approval', policy], { encoding: 'utf8' });
    assert.equal(check.status, 0, `${policy}: ${check.stderr}`);
    assert.match(check.stdout, /retry plan check passed/);
  }
  const all = spawnSync(process.execPath, [cliPath, 'check', output, '--require-approval', 'all'], { encoding: 'utf8' });
  assert.equal(all.status, 1);
  assert.match(all.stderr, /policy "all" rejects safe plans/);
  assert.match(all.stderr, /use "risky" or "none"/);
});
test('compiled CLI accepts documented plan and check forms', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'connector-retry-valid-cli-'));
  const markdown = path.join(directory, 'plan.md');
  const json = path.join(directory, 'plan.json');
  const plan = spawnSync(process.execPath, [cliPath, 'plan', fixturePath, '--out', markdown, '--json', json], { encoding: 'utf8' });
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(fs.existsSync(markdown), true);
  assert.equal(fs.existsSync(json), true);
  const check = spawnSync(process.execPath, [cliPath, 'check', json, '--require-approval', 'risky'], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /retry plan check passed/);
});
test('compiled CLI rejects malformed command lines with usage status and no artifacts', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'connector-retry-invalid-cli-'));
  const artifact = path.join(directory, 'must-not-exist.json');
  const cases = [
    { args: ['plan', 'fixtures/slack-failure.json', 'extra.json'], error: /unexpected positional argument/ },
    { args: ['check', 'one.json', 'two.json'], error: /unexpected positional argument/ },
    { args: ['plan', 'fixtures/slack-failure.json', '--unknown', 'value'], error: /option "--unknown" is not valid for plan/ },
    { args: ['plan', 'fixtures/slack-failure.json', '--json', artifact, '--json', artifact], error: /duplicate option "--json"/ },
    { args: ['check', 'plan.json', '--out', artifact], error: /option "--out" is not valid for check/ },
    { args: ['plan', 'fixtures/slack-failure.json', '--require-approval', 'all'], error: /option "--require-approval" is not valid for plan/ },
    { args: ['plan', 'fixtures/slack-failure.json', '--out', '--json', artifact], error: /option "--out" requires a value/ },
    { args: ['check', 'plan.json', '--require-approval', '--out'], error: /option "--require-approval" requires a value/ },
  ];
  for (const item of cases) {
    const result = spawnSync(process.execPath, [cliPath, ...item.args], { encoding: 'utf8' });
    assert.equal(result.status, 2, `${item.args.join(' ')}: ${result.stderr}`);
    assert.match(result.stderr, item.error);
    assert.match(result.stderr, /usage: connector-retry-dryrun/);
  }
  assert.equal(fs.existsSync(artifact), false);
});
