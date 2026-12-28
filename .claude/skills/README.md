# Project agent skills

Third-party [Agent Skills](https://agentskills.io) vendored for coding agents that work on OmniTeam. This file records where each skill came from so it can be updated.

## Where agents pick them up

One copy serves both agents:

- **Claude Code** loads project skills from `.claude/skills/<skill-name>/SKILL.md` ([docs](https://code.claude.com/docs/en/skills)).
- **Cursor** loads `.cursor/skills/` and `.agents/skills/`, and also `.claude/skills/` for compatibility ([docs](https://cursor.com/docs/context/skills)).

Keep the layout flat (one folder per skill, folder name = frontmatter `name`). Claude Code does not look inside category subfolders.

## Sources

Files are copied unmodified from upstream at the pinned commit, except for the license files noted below.

| Skill folders | Upstream | Path in upstream | Pinned commit | License |
| --- | --- | --- | --- | --- |
| `brainstorming`, `diagnosing-superpowers`, `dispatching-parallel-agents`, `executing-plans`, `finishing-a-development-branch`, `receiving-code-review`, `requesting-code-review`, `subagent-driven-development`, `systematic-debugging`, `test-driven-development`, `using-git-worktrees`, `using-superpowers`, `verification-before-completion`, `writing-plans`, `writing-skills` | [obra/superpowers](https://github.com/obra/superpowers) v7.1.0 | `skills/<name>` | [`522986d`](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195) | MIT |
| `impeccable` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) skill 0.1.56 | `.claude/skills/impeccable` (Claude Code build) | [`4216d6b`](https://github.com/pbakaus/impeccable/tree/4216d6b1d942f86182a098b63badabaff4019138) | Apache-2.0 |
| `frontend-design`, `webapp-testing`, `mcp-builder`, `skill-creator` | [anthropics/skills](https://github.com/anthropics/skills) | `skills/<name>` | [`719bc4d`](https://github.com/anthropics/skills/tree/719bc4d770751e89b8937629f83a2f87bcdef070) | Apache-2.0 |
| `vercel-react-best-practices`, `vercel-composition-patterns`, `vercel-react-view-transitions`, `web-design-guidelines` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | `skills/react-best-practices`, `skills/composition-patterns`, `skills/react-view-transitions`, `skills/web-design-guidelines` | [`18e8440`](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97) | MIT |
| `context7-mcp` | [upstash/context7](https://github.com/upstash/context7) | `skills/context7-mcp` | [`121183e`](https://github.com/upstash/context7/tree/121183e550f76b9ae8dce9cf7b7fbce8a8a6a441) | MIT |

Full commit hashes:

```text
obra/superpowers          522986dabe61efd8bee711a6ffe30df679cf6195
pbakaus/impeccable        4216d6b1d942f86182a098b63badabaff4019138
anthropics/skills         719bc4d770751e89b8937629f83a2f87bcdef070
vercel-labs/agent-skills  18e8440f8e9eebe072fe1617bf19af957e942a97
upstash/context7          121183e550f76b9ae8dce9cf7b7fbce8a8a6a441
```

### License files

- anthropics/skills: each skill already ships its own `LICENSE.txt`.
- obra/superpowers, upstash/context7: the upstream root `LICENSE` is copied into each skill folder as `LICENSE`.
- pbakaus/impeccable: the upstream root `LICENSE` and `NOTICE.md` are copied into `impeccable/`.
- vercel-labs/agent-skills: upstream declares MIT in its README and SKILL.md frontmatter but has no LICENSE file, so each folder gets a `LICENSE` that says so and reproduces the MIT text.
- The four Vercel folders are named after their frontmatter `name` (for example `react-best-practices` → `vercel-react-best-practices`), because Cursor requires the folder name to match.

### Intentionally not vendored

- impeccable's design hook and subagents (`.claude/agents/impeccable-*.md`, hook settings). The skill works without them and falls back to `reference/degraded/`. Run `npx impeccable install` locally if you want them.
- impeccable's engine binary. `impeccable/scripts/impeccable` downloads a checksum-verified binary from the impeccable GitHub releases on first use; `scripts/bin/` is gitignored.
- Context7's `find-docs` and `context7-cli` skills. They do the same lookups through the `ctx7` CLI and would compete with `context7-mcp` for the same requests.
- The rest of anthropics/skills and vercel-labs/agent-skills (document formats, Vercel deploy, React Native, etc.).

## Context7 MCP server

`context7-mcp` expects the Context7 MCP tools, which are configured per agent:

| Agent | File | Transport |
| --- | --- | --- |
| Cursor | `.cursor/mcp.json` | Local stdio server, pinned `npx -y @upstash/context7-mcp@4.9.20` |
| Claude Code | `.mcp.json` | Hosted `https://mcp.context7.com/mcp` |

Both work without an API key (lower rate limits). For higher limits, get a free key at [context7.com/dashboard](https://context7.com/dashboard) and set it as the `CONTEXT7_API_KEY` environment variable in your shell or system environment before starting the agent. Never commit the key.

Cursor uses the stdio server because Cursor passes `${env:CONTEXT7_API_KEY}` through unexpanded when the variable is unset; the local server ignores that placeholder and runs keyless, while the hosted server would reject it. Both agents ask you to approve project MCP servers the first time.

## Updating

1. Clone the upstream repository and note the new commit (`git rev-parse HEAD`).
2. Replace the skill folder with the upstream path from the table, then re-add the license files listed above.
3. For impeccable, copy the `.claude/skills/impeccable` build, not `skill/` (that is the unbuilt source).
4. For Context7, bump the `@upstash/context7-mcp` version in `.cursor/mcp.json` when you update.
5. Update the commit hashes in this file.
