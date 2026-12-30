import {execFileSync} from 'node:child_process'

function branch() {
  try {
    return execFileSync('git', ['branch', '--show-current'], {
      cwd:new URL('../', import.meta.url), encoding:'utf8', stdio:['ignore','pipe','ignore']
    }).trim()
  } catch { return '' }
}

// One build decision for the hosted games, offline pages and native pack.
// Never enable diagnostics on a production deployment or a main build.
export function previewStats(env = process.env, localBranch = branch) {
  const {VERCEL_ENV, VERCEL_TARGET_ENV, VERCEL_GIT_COMMIT_REF, TRAMPED_PREVIEW} = env
  if (VERCEL_ENV === 'production' || VERCEL_TARGET_ENV === 'production' || TRAMPED_PREVIEW === '0') return false
  const target = VERCEL_ENV || VERCEL_TARGET_ENV
  const ref = VERCEL_GIT_COMMIT_REF || env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME ||
    (env.VERCEL || target ? '' : localBranch())
  if (ref === 'main' || ref === 'refs/heads/main') return false
  if (target) return target === 'preview' || target === 'development'
  if (env.VERCEL) return false
  return !!ref || TRAMPED_PREVIEW === '1'
}
