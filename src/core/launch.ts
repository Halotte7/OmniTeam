import type { Profile, RequestSpec, SharedPreview } from '../shared'

// The fast path is deliberately narrow. A change in the authoritative
// preview always returns to review, even if a stale UI predicted no context.
export function quickLaunch(
  spec: RequestSpec,
  models: Profile[],
  notes: number,
  preview?: SharedPreview,
) {
  return (
    models.length === 1 &&
    ['codex', 'claudePlan', 'ollama'].includes(models[0].provider) &&
    !spec.reference &&
    !spec.selected.length &&
    !notes &&
    !spec.budget &&
    (!spec.allowFiles || spec.mode === 'guided') &&
    !spec.independentReview &&
    !preview?.memory &&
    !preview?.files.length
  )
}
