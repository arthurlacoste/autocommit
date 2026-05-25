# autocommit

`acm` stages the current changes, reads the git diff, asks Ollama with the `gpt-oss:20b` model to write a commit summary, then runs `git commit` and `git push`.

## Requirements

- Node.js 18+
- Git
- Ollama running locally
- The `gpt-oss:20b` model available in Ollama

## Install as `acm`

From this project folder, link the CLI locally:

```bash
cd /Users/art/Dropbox/dev/autocommit
npm link
```

Then use it from any git repository:

```bash
acm --dry-run
acm
```

You can remove the local link later with:

```bash
npm unlink -g acm
```


## Usage without linking

```bash
npx /Users/art/Dropbox/dev/autocommit --dry-run
npx /Users/art/Dropbox/dev/autocommit
```

Or from inside this folder:

```bash
npm start -- --dry-run
npm start
```


By default, `acm` runs `git add -A` before generating the commit message. Use `--no-stage` if you want to stage files manually.

During execution, `acm` prints each step: staging, staged files, diff size, Ollama call, commit, and push. Commit and push run automatically by default. Use `--dry-run` to preview without committing or pushing.

## Options

```bash
acm --model gpt-oss:20b --ollama-url http://127.0.0.1:11434
acm --no-stage
acm --no-push
acm --dry-run
acm
```

Environment variables:

```bash
AUTOCOMIT_MODEL=gpt-oss:20b
OLLAMA_URL=http://127.0.0.1:11434
AUTOCOMIT_MAX_DIFF_CHARS=60000
AUTOCOMIT_OLLAMA_TIMEOUT_MS=120000
```
