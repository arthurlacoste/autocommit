# autocommit

`acm` stages the current changes, generates a commit message, then runs `git commit` and `git push`.

Model priority:

1. Apple Foundation Model on Private Cloud Compute, on macOS when available.
2. Apple Foundation Model on-device, on macOS when available.
3. Ollama fallback.

## Requirements

- Node.js 18+
- Git
- On macOS: Apple Foundation Models when available. `acm` starts `fm serve` through Terminal.app so PCC keeps the required execution context.
- Ollama and the configured model for fallback

## Install as `acm`

```bash
cd /Users/art/Dropbox/dev/autocommit
npm link
```

Then use it from any Git repository:

```bash
acm --dry-run
acm
```

Remove the local link with:

```bash
npm unlink -g autocommit
```

## Usage without linking

```bash
npx /Users/art/Dropbox/dev/autocommit --dry-run
npx /Users/art/Dropbox/dev/autocommit
```

Or from this folder:

```bash
npm start -- --dry-run
npm start
```

By default, `acm` runs `git add -A`. Use `--no-stage` to keep manual staging.

Commit and push run automatically. Use `--dry-run` to preview. Use `--no-push` to commit without pushing.

## Options

```bash
acm --model gpt-oss:20b --ollama-url http://127.0.0.1:11434
acm --no-stage
acm --no-push
acm --dry-run
```

Environment variables:

```bash
AUTOCOMIT_MODEL=gpt-oss:20b
OLLAMA_URL=http://127.0.0.1:11434
AUTOCOMIT_MAX_DIFF_CHARS=60000
AUTOCOMIT_FOUNDATION_TIMEOUT_MS=30000
AUTOCOMIT_FM_PORT=11555
AUTOCOMIT_OLLAMA_TIMEOUT_MS=120000
```
