import './config.ts'
import { spawn } from 'node:child_process'

const address = 'http://127.0.0.1:' + (process.env.PORT || 4280)
async function available() {
  try {
    const res = await fetch(address + '/api/health', {signal: AbortSignal.timeout(1500)})
    const health = await res.json()
    return health.ok && typeof health.samples === 'number'
  } catch {
    return false
  }
}
if (!(await available())) {
  await import('./index.ts')
  if (!(await available())) throw Error('无法连接本机服务，请检查 HOST 和 PORT')
}
console.log('管理员入口 ' + address + '/')
console.log('司机端入口 ' + address + '/driver')
spawn('explorer.exe', [address + '/'], { windowsHide: true, stdio: 'ignore' }).unref()
