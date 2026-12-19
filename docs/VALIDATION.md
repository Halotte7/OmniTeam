# v0.1.0 verification notes · 验证记录

Preview tested on Windows 11 x64 with Node.js 24, Git for Windows, Microsoft Edge WebView2 and an installed Codex CLI. These are observations from development runs. Model outputs and timing vary. No response simulator is shipped in the application.

## Real provider runs

| Path | Roles and result | Input / output tokens reported |
| --- | --- | --- |
| Codex CLI via ChatGPT, engine | Leader → two parallel authors → reviewer, 2 files approved | 53,872 / 382 |
| Codex CLI via ChatGPT, Windows UI with installed Node.js | 4 successful calls, pending diff approved, both files verified byte-for-byte | 53,890 / 406 |
| Ollama 0.40.24, Qwen2.5 1.5B, engine | 3 local calls with schema-constrained output, one verified file | 1,278 / 201 |
| Ollama, native WebView2 and bundled worker | 3 local calls, monitor denied approval, workspace accepted, file matched | 1,312 / 221 |
| Qwen2.5 1.5B → Codex CLI | 2 local calls, 1 subscription review, 0 paid API calls, exact content verified | 14,327 / 270 |

The [video](media/OmniTeam-demo.mp4) uses recorded frames from the Windows desktop, with waiting periods shortened and the monitor placed beside the workspace. Capture and editing scripts are included. The two worker dispatches started 14 ms apart and overlapped. See [anonymized receipts](media/codex-receipts.json), [workspace](media/workspace.png), [parallel work](media/team.png), [monitor](media/monitor.png), [approval](media/approval.png) and [usage](media/usage.png). The final H.264 export decoded through all 768 frames at 1920 × 1080 and 24 fps. UI labels and monitor spacing have since been refined.

### A real rejection

In the first mixed-provider run, the small local model included a final period in `greeting.txt`. The reviewer detected it. Twice the revising model claimed to have removed it while returning the original text. The reviewer rejected all three versions. The engine stopped after seven calls and left the project untouched. A regression test now requires the actual contents of specifically requested files to change before the next review. A follow-up run placed the required literal on a separate line in the goal and verified the exact approved text on disk.

The small model also repeated placeholder descriptions from the first protocol. Prompts now describe fields instead of providing copyable example answers. The engine rejects known placeholders. Neither safeguard makes model review infallible. Check the diff.

## Reproduction

Run these commands from the repository root after `npm ci`. Ordinary tests require no model credentials.

```powershell
npm run check
npm test
npm run smoke
npm run dist
npm run verify:install
```

The automated suite exercises route scoring and cooldown, hard limits, concurrent reservations, local-only restrictions, HTTP request/response contracts, child cancellation, DAG validation, simultaneous drafts, conflicting files, reviewer rejection, failed revisions, approval, path safety, real Git worktrees and crash recovery. The smoke fixture binds a free loopback port for the test only. It checks both windows, key storage, selection, role and memory persistence, controls, monitor access restrictions, restart and approval.

A real Ollama installation can be tested separately on the standard port. These tests use disposable projects.

```powershell
npm run local -- qwen2.5:1.5b
npm run local:win -- qwen2.5:1.5b
```

**The following optional commands consume your own subscription usage.** Run them only if you intend to send the built-in example to the official Codex CLI. Use a dedicated development account. The recording script replaces the screenshots under `docs/media`.

```powershell
npm run live -- --confirm-subscription
npm run local -- qwen2.5:1.5b --codex-review --confirm-subscription
node scripts/prepare-smoke.mjs
node scripts/record.mjs --confirm-subscription
```

To edit the captured example, set `FFMPEG` to your local FFmpeg executable and run `node scripts/video.mjs` with the printed capture directory. The capture program records only the two test surfaces.

## What remains unverified

- No paid HTTP account or Claude Code, Kimi Code or Zcode subscription was used. CLI argument/response contracts and HTTP fixtures cannot guarantee every model, account tier or region. The official Claude Code 2.1.353 executable accepted the restricted flags and refused a request in a blank, unauthenticated profile.
- Windows rejected Codex temporary-directory initialization under a restricted native parent process during development. The installed Node.js 24 launcher successfully completed the real Codex desktop run. The bundled native host completed a real Ollama run. Test on a normal user account before relying on packaged Codex execution.
- The installer and portable ZIP were checked with disposable paths. Standalone installation and removal are covered. Registration in the Windows uninstall list, Start menu shortcuts, SmartScreen reputation, upgrades, older Windows builds, other operating systems and unattended operation over long sessions are outside this verification.
- Subscription quota and actual API charges generally cannot be obtained from individual invocation receipts. The preview does not display a fabricated balance or convert subscription tokens into an API invoice.

## 中文结论

Windows 原生窗口通过本地模型实测，系统 Node.js 入口通过 Codex 桌面实测，两种模型可以在同一任务交接。测试也记录了真实审核失败后阻止写入的情况。付费 API 和其他厂商订阅仍需实际账号验证。此次安装测试采用独立模式，未验证注册表和开始菜单注册。
