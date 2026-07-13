import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCommitMessage, sanitizeCommitMessage } from '../lib/model-provider.js';

test('uses PCC first on macOS', async () => {
  const calls = [];
  const result = await generateCommitMessage({
    prompt: 'diff',
    platform: 'darwin',
    askFoundation: async ({ model }) => {
      calls.push(model);
      return 'feat: from pcc';
    },
    askOllama: async () => {
      calls.push('ollama');
      return 'feat: from ollama';
    },
  });

  assert.deepEqual(calls, ['pcc']);
  assert.equal(result.provider, 'foundation:pcc');
});

test('falls back from PCC to the on-device model', async () => {
  const calls = [];
  const result = await generateCommitMessage({
    prompt: 'diff',
    platform: 'darwin',
    askFoundation: async ({ model }) => {
      calls.push(model);
      if (model === 'pcc') throw new Error('unavailable');
      return 'feat: from system';
    },
    askOllama: async () => {
      calls.push('ollama');
      return 'feat: from ollama';
    },
  });

  assert.deepEqual(calls, ['pcc', 'system']);
  assert.equal(result.provider, 'foundation:system');
});

test('falls back to Ollama when both Foundation Models fail', async () => {
  const calls = [];
  const result = await generateCommitMessage({
    prompt: 'diff',
    platform: 'darwin',
    askFoundation: async ({ model }) => {
      calls.push(model);
      throw new Error('unavailable');
    },
    askOllama: async () => {
      calls.push('ollama');
      return 'feat: from ollama';
    },
  });

  assert.deepEqual(calls, ['pcc', 'system', 'ollama']);
  assert.equal(result.provider, 'ollama');
});

test('uses Ollama directly outside macOS', async () => {
  const calls = [];
  const result = await generateCommitMessage({
    prompt: 'diff',
    platform: 'linux',
    askFoundation: async ({ model }) => {
      calls.push(model);
      return 'unexpected';
    },
    askOllama: async () => {
      calls.push('ollama');
      return 'feat: from ollama';
    },
  });

  assert.deepEqual(calls, ['ollama']);
  assert.equal(result.provider, 'ollama');
});

test('sanitizes markdown fences and ANSI output', () => {
  assert.equal(sanitizeCommitMessage('\u001b[31m```text\nfeat: clean\n```\u001b[0m'), 'feat: clean');
});
