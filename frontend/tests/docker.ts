import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const repository = fileURLToPath(new URL('../../', import.meta.url))
export function docker(args: string[], input?: string) {
  return execFileSync('docker', args, { cwd: repository, input, encoding: 'utf8', timeout: 180_000, maxBuffer: 5 * 1024 * 1024 })
}
// These URLs are fixed to the disposable integration database; never accept a development DSN.
const adminDSN = 'postgres://test_admin:integration_only_password@postgres-test:5432/app_resto_test?sslmode=disable'
export function tools(args: string[], input?: string) {
  return docker(['compose', 'run', '--rm', '--no-deps', '-T', '-e', `ADMIN_DATABASE_URL=${adminDSN}`, '-e', `GOOSE_DBSTRING=${adminDSN}`, '-e', 'APP_DB_PASSWORD=integration_app_password', 'tools', ...args], input)
}
