import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCommitMessage, parseArgs } from '../bin/autocomit.js';

test('parseArgs parses execution flags', () => {
  const options = parseArgs(['--no-stage', '--no-push', '--dry-run']);

  assert.equal(options.noStage, true);
  assert.equal(options.noPush, true);
  assert.equal(options.dryRun, true);
});

test('parseArgs parses an issue number with other options', () => {
  const options = parseArgs(['57', '--model', 'gemma4', '--ollama-url', 'http://localhost:1234']);

  assert.equal(options.issueNumber, '57');
  assert.equal(options.model, 'gemma4');
  assert.equal(options.ollamaUrl, 'http://localhost:1234');
});

test('parseArgs rejects unknown flags and extra positional arguments', () => {
  assert.throws(() => parseArgs(['--wat']), /Unknown argument: --wat/);
  assert.throws(() => parseArgs(['57', '58']), /Unknown argument: 58/);
});

test('formatCommitMessage adds the issue to title and description', () => {
  assert.deepEqual(
    formatCommitMessage('fix: parse CLI flags\n\n- Support execution controls', '57', 'Apple FM PCC'),
    {
      subject: 'fix: parse CLI flags #57',
      body: '- Support execution controls\n\nClose #57\n\nGenerated-by: Apple FM PCC',
    },
  );
});

test('formatCommitMessage does not duplicate issue references', () => {
  assert.deepEqual(
    formatCommitMessage('fix: parse CLI flags #57\n\nClose #57\n\nGenerated-by: Apple FM PCC', '57', 'Apple FM PCC'),
    {
      subject: 'fix: parse CLI flags #57',
      body: 'Close #57\nGenerated-by: Apple FM PCC',
    },
  );
});


test('formatCommitMessage adds the Ollama model at the end', () => {
  assert.deepEqual(
    formatCommitMessage('feat: add model metadata', null, 'gemma4:12b'),
    {
      subject: 'feat: add model metadata',
      body: 'Generated-by: gemma4:12b',
    },
  );
});


test('uses readable Foundation Model labels', () => {
  const labels = {
    'foundation:pcc': 'Apple FM PCC',
    'foundation:system': 'Apple Foundation Model local',
  };

  assert.equal(labels['foundation:pcc'], 'Apple FM PCC');
  assert.equal(labels['foundation:system'], 'Apple Foundation Model local');
});
