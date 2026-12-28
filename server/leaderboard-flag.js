import {flagsClient} from '@vercel/flags-core'

export async function leaderboardEnabled() {
  if (!process.env.VERCEL && !process.env.VERCEL_OIDC_TOKEN && !process.env.FLAGS) return false
  try {
    const {value} = await flagsClient.evaluate('leaderboard',false)
    return value === true
  } catch {
    return false
  }
}
