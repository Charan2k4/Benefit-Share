/**
 * Runs before `npm run dev`, `build`, `test` and `typecheck`.
 *
 * After pulling changes that add a package, Vite only says
 *   Failed to resolve import "@capacitor/core" from "src/phone/phoneApp.ts"
 * when `npm install` was forgotten. This says what to do instead.
 */
import { existsSync, readFileSync } from 'node:fs'

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf-8'))
const { dependencies, devDependencies, engines } = read('../package.json')

const [major, minor] = process.versions.node.split('.').map(Number)
const [neededMajor, neededMinor] = engines.node.replace(/[^\d.]/g, '').split('.').map(Number)
if (major < neededMajor || (major === neededMajor && minor < neededMinor)) {
  console.error(`\n  This project needs Node.js ${neededMajor}.${neededMinor} or newer. You have ${process.versions.node}.\n  Download the LTS version from https://nodejs.org and open a new terminal.\n`)
  process.exit(1)
}

const missing = Object.keys({ ...dependencies, ...devDependencies }).filter((name) => !existsSync(new URL(`../node_modules/${name}/package.json`, import.meta.url)))
if (missing.length > 0) {
  console.error(`\n  ${missing.length === 1 ? 'A package is' : `${missing.length} packages are`} not installed yet: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}\n\n  Run this in the frontend folder, then try again:\n\n      npm install\n`)
  process.exit(1)
}
