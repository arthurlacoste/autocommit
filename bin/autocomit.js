#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import { generateCommitMessage, sanitizeCommitMessage } from '../lib/model-provider.js';

// Load environment variables from .env file
dotenv.config();

const DEFAULT_MODEL = process.env.AUTOCOMIT_MODEL || 'gpt-oss:20b';
const DEFAULT_OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const MAX_DIFF_CHARS = Number(process.env.AUTOCOMIT_MAX_DIFF_CHARS || 60000);
const OLLAMA_TIMEOUT_MS = Number(process.env.AUTOCOMIT_OLLAMA_TIMEOUT_MS || 120000);
const FOUNDATION_TIMEOUT_MS = Number(process.env.AUTOCOMIT_FOUNDATION_TIMEOUT_MS || 30000);

function logStep(message) {
  console.error(`[acm] ${message}`);
}

function runGit(args, options = {}) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: options.stdio || ['ignore', 'pipe', 'pipe'],
    ...options,
  });
}

export function parseArgs(argv) {
  const opts = {
    model: DEFAULT_MODEL,
    ollamaUrl: DEFAULT_OLLAMA_URL,
    dryRun: false,
    noPush: false,
    noStage: false,
    issueNumber: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--no-push') opts.noPush = true;
    else if (arg === '--no-stage') opts.noStage = true;
    else if (arg === '--model') opts.model = argv[++i];
    else if (arg === '--ollama-url') opts.ollamaUrl = argv[++i];
    else if (arg === '-h' || arg === '--help') {
      printHelp();
      process.exit(0);
    } else if (/^\d+$/.test(arg) && opts.issueNumber === null) {
      opts.issueNumber = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function printHelp() {
  console.log(`acm

Usage:
  acm [issueNumber] [--model gpt-oss:20b] [--ollama-url http://127.0.0.1:11434] [--no-stage] [--no-push] [--dry-run]

What it does:
  1. Stages all current changes with git add -A, unless --no-stage is provided.
  2. Reads the staged git diff with git diff --cached.
  3. On macOS, tries Apple Foundation Models: PCC, then on-device. Falls back to Ollama.
  4. Runs git commit with that message.
  5. Runs git push, unless --no-push is provided.

Notes:
  Use --no-stage if you want to stage files manually first.
  Set AUTOCOMIT_MODEL, OLLAMA_URL, AUTOCOMIT_MAX_DIFF_CHARS, AUTOCOMIT_FOUNDATION_TIMEOUT_MS, or AUTOCOMIT_OLLAMA_TIMEOUT_MS to override defaults.
`);
}

function ensureInsideGitRepo() {
  try {
    runGit(['rev-parse', '--is-inside-work-tree']);
  } catch {
    throw new Error('Not inside a git repository.');
  }
}

function stageChanges() {
  logStep('Staging all changes with git add -A...');
  runGit(['add', '-A'], { stdio: 'inherit' });
}

function getStagedDiff() {
  logStep('Reading staged files...');
  const nameStatus = runGit(['diff', '--cached', '--name-status']).trim();
  if (!nameStatus) {
    throw new Error('No changes found to commit.');
  }

  logStep('Reading staged diff...');
  const diff = runGit(['diff', '--cached', '--no-ext-diff', '--unified=3']);
  if (!diff.trim()) {
    throw new Error('Staged changes exist, but no textual diff was produced. Commit binary-only changes manually or add a custom message.');
  }

  return { nameStatus, diff };
}

function truncateDiff(diff) {
  if (diff.length <= MAX_DIFF_CHARS) return diff;
  return `${diff.slice(0, MAX_DIFF_CHARS)}\n\n[Diff truncated at ${MAX_DIFF_CHARS} characters]`;
}

function buildPrompt(nameStatus, diff, issueNumber) {
  return `You write excellent git commit messages.

Return only the commit message. Use this format:
<type>: <short summary under 72 chars>

- <bullet explaining an important change>
- <bullet explaining another important change if useful>

Rules:
- Use English.
- Prefer one of: feat, fix, refactor, docs, test, chore, build, ci.
- Do not mention that you are an AI.
- Do not wrap the answer in quotes or markdown fences.
- Base the message only on the staged diff.
- If an issue number is provided, it is ${issueNumber}.

Staged files:
${nameStatus}

Staged diff:
${truncateDiff(diff)}
`;
}

async function askOllama({ ollamaUrl, model, prompt, retried }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt,
      stream: false,
      options: {
        temperature: 0.2,
      },
    }),
    signal: controller.signal,
  });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(`Ollama did not answer after ${Math.round(OLLAMA_TIMEOUT_MS / 1000)}s. Check that Ollama is running and that the model is available.`);
    }
    const isConnRefused =
      error?.cause?.code === 'ECONNREFUSED' ||
      error?.cause?.code === 'ECONNRESET' ||
      error.message?.includes('ECONNREFUSED') ||
      error.message?.includes('connect');

    if (isConnRefused && !retried) {
      clearTimeout(timeout);
      logStep('Ollama is not running. Starting ollama serve...');
      const child = spawn('ollama', ['serve'], {
        stdio: 'ignore',
        detached: true,
      });
      child.unref();
      logStep('Waiting for Ollama to be ready...');
      for (let i = 0; i < 30; i++) {
        try {
          const res = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/tags`, { signal: AbortSignal.timeout(2000) });
          if (res.ok) {
            logStep('Ollama is ready. Retrying...');
            return askOllama({ ollamaUrl, model, prompt, retried: true });
          }
        } catch {
          // not ready yet
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
      throw new Error('Failed to start Ollama. Please start it manually with "ollama serve".');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Ollama request failed: ${response.status} ${response.statusText}${text ? `\n${text}` : ''}`);
  }

  const payload = await response.json();
  const message = String(payload.response || '').trim();
  if (!message) throw new Error('Ollama returned an empty commit message.');
  return sanitizeCommitMessage(message);
}

export function formatCommitMessage(message, issueNumber, model) {
  const parts = message.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  let subject = parts[0];
  let body = parts.slice(1).join('\n');

  if (issueNumber) {
    const issueRef = `#${issueNumber}`;
    if (!subject.includes(issueRef)) subject = `${subject} ${issueRef}`;
    if (!body.includes(`Close ${issueRef}`)) {
      body = body ? `${body}\n\nClose ${issueRef}` : `Close ${issueRef}`;
    }
  }

  if (model && !body.includes(`Generated-by: ${model}`)) {
    body = body ? `${body}\n\nGenerated-by: ${model}` : `Generated-by: ${model}`;
  }

  return { subject, body };
}

function commit(message, issueNumber, model) {
  const { subject, body } = formatCommitMessage(message, issueNumber, model);

  if (body) {
    runGit(['commit', '-m', subject, '-m', body], { stdio: 'inherit' });
  } else {
    runGit(['commit', '-m', subject], { stdio: 'inherit' });
  }
}

function push() {
  runGit(['push'], { stdio: 'inherit' });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  ensureInsideGitRepo();
  if (!opts.noStage) stageChanges();
  const { nameStatus, diff } = getStagedDiff();
  logStep(`Staged files:\n${nameStatus}`);
  logStep(`Diff size: ${diff.length} characters${diff.length > MAX_DIFF_CHARS ? `, truncated to ${MAX_DIFF_CHARS}` : ''}.`);
  const prompt = buildPrompt(nameStatus, diff, opts.issueNumber);
  const { message, provider } = await generateCommitMessage({
    prompt,
    foundationTimeoutMs: FOUNDATION_TIMEOUT_MS,
    log: logStep,
    askOllama: async () => {
      logStep(`Calling Ollama at ${opts.ollamaUrl} with model ${opts.model}...`);
      const result = await askOllama({ ollamaUrl: opts.ollamaUrl, model: opts.model, prompt });
      logStep('Ollama answered.');
      return result;
    },
  });
  const model = provider === 'ollama'
    ? opts.model
    : provider === 'foundation:pcc'
      ? 'Apple FM PCC'
      : 'Apple Foundation Model local';
  const formattedMessage = formatCommitMessage(message, opts.issueNumber, model);
  logStep(`Commit message generated with ${model}.`);

  console.log('\nGenerated commit message:\n');
  console.log(formattedMessage.subject);
  if (formattedMessage.body) console.log(`\n${formattedMessage.body}`);
  console.log('');

  if (opts.dryRun) {
    logStep('Dry run enabled, skipping git commit and git push.');
    return;
  }

  logStep('Auto-yes enabled by default, running git commit without confirmation.');
  logStep('Running git commit...');
  commit(message, opts.issueNumber, model);
  if (!opts.noPush) {
    logStep('Running git push...');
    push();
  } else {
    logStep('Skipping push because --no-push was provided.');
  }
}

const isDirectExecution = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  main().catch((error) => {
    console.error(`autocomit: ${error.message}`);
    process.exit(1);
  });
}
