import { execFile } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ANSI_PATTERN = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;
const FM_PORT = Number(process.env.AUTOCOMIT_FM_PORT || 11555);
const FM_BASE_URL = `http://127.0.0.1:${FM_PORT}`;
const FM_PID_FILE = join(tmpdir(), 'autocommit-fm-serve.pid');
const FM_LOG_FILE = join(tmpdir(), 'autocommit-fm-serve.log');

export function sanitizeCommitMessage(message) {
  return String(message || '')
    .replace(ANSI_PATTERN, '')
    .replace(/^```[a-zA-Z]*\n?/, '')
    .replace(/```$/, '')
    .trim();
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function appleScriptEscape(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function runFile(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(String(stderr || stdout || error.message).trim()));
        return;
      }
      resolve(stdout);
    });
  });
}

async function healthCheck(fetchImpl = fetch) {
  const response = await fetchImpl(`${FM_BASE_URL}/health`, {
    signal: AbortSignal.timeout(1000),
  });
  if (!response.ok) throw new Error(`fm health returned ${response.status}`);
}

async function stopExistingServer() {
  try {
    const pid = Number((await readFile(FM_PID_FILE, 'utf8')).trim());
    if (pid > 1) process.kill(pid, 'SIGTERM');
  } catch {
    // No managed server is running.
  }
  await rm(FM_PID_FILE, { force: true });
}

export async function ensureFoundationServer({
  fetchImpl = fetch,
  runFileImpl = runFile,
  timeoutMs = 15000,
} = {}) {
  try {
    await healthCheck(fetchImpl);
    return;
  } catch {
    await stopExistingServer();
  }

  const shell = `cd ~; echo $$ > ${shellQuote(FM_PID_FILE)}; exec fm serve --host 127.0.0.1 --port ${FM_PORT} > ${shellQuote(FM_LOG_FILE)} 2>&1`;
  const script = `tell application "Terminal" to do script "${appleScriptEscape(shell)}"`;
  await runFileImpl('osascript', ['-e', script]);

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await healthCheck(fetchImpl);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  const log = await readFile(FM_LOG_FILE, 'utf8').catch(() => '');
  throw new Error(`fm serve did not become healthy${log.trim() ? `: ${log.trim()}` : ''}`);
}

export async function runFoundationModel({
  model,
  prompt,
  timeoutMs = 30000,
  fetchImpl = fetch,
  ensureServer = ensureFoundationServer,
}) {
  await ensureServer({ fetchImpl });
  const response = await fetchImpl(`${FM_BASE_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      stream: false,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`fm returned ${response.status}${text ? `: ${text}` : ''}`);
  }

  const payload = await response.json();
  const message = sanitizeCommitMessage(payload?.choices?.[0]?.message?.content);
  if (!message) throw new Error(`Apple Foundation Model ${model} returned an empty commit message.`);
  return message;
}

export async function generateCommitMessage({
  prompt,
  platform = process.platform,
  askFoundation = runFoundationModel,
  askOllama,
  foundationTimeoutMs,
  log = () => {},
}) {
  if (platform === 'darwin') {
    for (const model of ['pcc', 'system']) {
      try {
        log(`Calling Apple Foundation Model ${model}...`);
        const message = await askFoundation({ model, prompt, timeoutMs: foundationTimeoutMs });
        log(`Apple Foundation Model ${model} answered.`);
        return { message, provider: `foundation:${model}` };
      } catch (error) {
        log(`Apple Foundation Model ${model} unavailable: ${error.message}`);
      }
    }
  }

  log('Falling back to Ollama...');
  const message = await askOllama();
  return { message, provider: 'ollama' };
}
