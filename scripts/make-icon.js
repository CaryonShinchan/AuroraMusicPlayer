/* 图标生成入口(供 npm run icon / npm run dist 调用)
   实际渲染在 scripts/build-icon.js, 需要以 Electron 主进程方式运行。
   这里负责以正确的运行环境(nativeImage / BrowserWindow 可用)启动它。 */
const { spawnSync } = require('child_process');

const env = { ...process.env };
// 某些环境(如 IDE 集成)会注入该变量, 导致 Electron 退化成纯 Node, 无法渲染
delete env.ELECTRON_RUN_AS_NODE;

let electronBin;
try {
  electronBin = require('electron'); // 包导出可执行文件路径
} catch (e) {
  console.error('未安装 electron, 请先 npm i -D electron');
  process.exit(1);
}

const args = ['scripts/build-icon.js', ...process.argv.slice(2)];
const r = spawnSync(electronBin, args, { stdio: 'inherit', env, cwd: require('path').join(__dirname, '..') });
process.exit(r.status === null ? 1 : r.status);
