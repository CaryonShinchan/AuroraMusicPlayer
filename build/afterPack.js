/* electron-builder afterPack 钩子
   打包后用 rcedit 写入图标与版本信息
   (跳过签名工具链时, electron-builder 不会自动改 exe 资源) */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

exports.default = async function afterPack(context) {
  const exeName = 'AuroraMusic.exe';
  const exePath = path.join(context.appOutDir, exeName);
  const icoPath = path.join(__dirname, 'icon.ico');
  const rcedit = path.join(__dirname, 'rcedit-x64.exe');

  if (!fs.existsSync(exePath) || !fs.existsSync(icoPath) || !fs.existsSync(rcedit)) {
    console.log('[afterPack] 跳过 rcedit:', { exePath, icoPath, rcedit });
    return;
  }

  const version = context.packager.appInfo.version;
  const args = [
    exePath,
    '--set-icon', icoPath,
    '--set-file-version', version,
    '--set-product-version', version,
    '--set-version-string', 'FileDescription', '极光音乐播放器',
    '--set-version-string', 'ProductName', '极光音乐',
    '--set-version-string', 'CompanyName', 'Aurora Music',
    '--set-version-string', 'LegalCopyright', '仅供学习交流使用',
  ];
  try {
    // 刚拷完的 exe 可能被系统/杀软短暂占用, 失败重试几次
    for (let i = 1; i <= 4; i++) {
      try {
        execFileSync(rcedit, args, { stdio: 'inherit' });
        console.log('[afterPack] 已写入 exe 图标与版本信息');
        break;
      } catch (e) {
        if (i === 4) throw e;
        console.warn(`[afterPack] rcedit 第 ${i} 次失败, 重试...`);
        await new Promise((r) => setTimeout(r, 1200 * i));
      }
    }
    const check = execFileSync(rcedit, [exePath, '--get-version-string', 'ProductName']).toString().trim();
    console.log('[afterPack] 回读 ProductName =', check);
  } catch (e) {
    console.warn('[afterPack] rcedit 执行失败:', e.message);
  }
};
