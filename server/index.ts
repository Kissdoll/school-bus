import { app } from './app.ts'
const port = Number(process.env.PORT || 4280)
const host = process.env.HOST || '127.0.0.1'
app.listen(port, host, () =>
  console.log('校车调度服务已启动 http://' + host + ':' + port + '  司机入口 /driver'),
)
