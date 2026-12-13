import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** DSH 0.3 ships platform rows in the providing client packages, outside the web shell. */
export function dynamicPlatformRow(name, resolvePackage) {
  const react = name === 'react' || name.startsWith('react/') || name === 'react-dom'
  const provider = react ? '@deepseek-ai/dsh-client-ui-react' : name
  const directory = resolvePackage(provider)
  if (!directory) return false
  const entry = join(directory, 'lib/client.js')
  if (!existsSync(entry)) return false
  const code = readFileSync(entry, 'utf8')
  const id = code.match(/window\.__ModuleLoader__\.load\(\{\s*id:\s*["'`]([^"'`]+)["'`]/u)?.[1]
  if (id !== provider) return false
  if (!react) return true
  return code.match(/provides:\s*\{([^}]+)\}/u)?.[1]?.includes(JSON.stringify(name) + ':') ?? false
}
