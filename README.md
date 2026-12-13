<p align="center">
  <a href="https://afffast.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://www.afffast.com/brand/afffast-logo-dark.svg">
      <img src="https://www.afffast.com/brand/afffast-logo.svg" alt="AffFast" width="260" height="60">
    </picture>
  </a>
</p>

# AffFast CLI

The command-line tool for the [AffFast](https://afffast.com) API. It has one command for each API operation: conversions, clicks, programs, payouts, links, stats, webhooks and more. The answer is JSON, so you can use it in scripts, in CI and from AI agents.

```bash
npm install --global @afffast/cli
afffast login                      # paste an API key (make one in the dashboard, page "API keys")
afffast whoami
afffast list-conversions --limit 3
```

Node.js 22 or later. No runtime dependencies.

## Usage

```bash
afffast operations                         # all commands
afffast help list-conversions              # the flags of one command
afffast retrieve-conversion conv_123       # a path parameter is a word
afffast get-stats --date[gte] 2026-11-01 --date[lte] 2026-11-30 --group_by network
afffast create-link --data '{"destination": "https://example.com/product"}'
afffast create-link --data @link.json      # the body from a file (or - for stdin)
afffast list-conversions --all             # all pages in one list
afffast list-conversions --csv > conversions.csv
afffast api GET "/v1/conversions?limit=1"  # any request
afffast mcp                                # add the AffFast MCP server to an AI app
```

| Flag or variable                | Use                                                                    |
| ------------------------------- | ---------------------------------------------------------------------- |
| `AFFFAST_API_KEY`               | The API key. It wins over the key of `afffast login`.                  |
| `--base-url`, `AFFFAST_API_URL` | The API. Default: `https://api.afffast.com`.                           |
| `--api-version`                 | The dated API version. Default: the version of the CLI.                |
| `--idempotency-key`             | For a `POST`. Default: a new random key.                               |
| `--max-pages`                   | The page limit of `--all`. Default: 1000.                              |
| `AFFFAST_CONFIG`                | The config file. Default: `~/.config/afffast/config.json` (mode 0600). |

Exit codes: 0 for success (JSON on stdout), 1 for an API error (the error object on stderr), 2 for a wrong command or no key.

There is no flag for the key, because the shell history keeps flags. The CLI sends the key only over HTTPS, or to `localhost`.

## Links

- [CLI docs](https://docs.afffast.com/docs/cli)
- [API reference](https://docs.afffast.com/reference)
- [Quickstart](https://docs.afffast.com/docs/quickstart)
- [MCP server](https://docs.afffast.com/docs/mcp)

## License

MIT
