#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Patch official Windows Gemini Desktop with gemini-desktop-linux userscripts support.
// Zero external npm dependencies: rebuilds app.asar in pure Node.js while preserving
// all unpacked entries (e.g. src/gemini_native.node, assets, _locales) verbatim.
//
// Usage:
//   node scripts/patch-windows.mjs [--app-dir "<path-to-app-dir>"] [--repo "<path-to-repo>"]
//   node scripts/patch-windows.mjs --restore [--app-dir "<path-to-app-dir>"]

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const FUSE_SENTINEL = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX', 'ascii');
const FUSE_ENABLE_NODE_CLI_INSPECT = 3;
const FUSE_ENABLE_ASAR_INTEGRITY = 4;
const ASAR_BLOCK_SIZE = 4 * 1024 * 1024;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

function getArg(flag) {
  const i = args.indexOf(flag);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
}

const restoreMode = args.includes('--restore');
const enableInspect = args.includes('--enable-inspect');
const repoDir = path.resolve(getArg('--repo') || path.resolve(__dirname, '..'));
const explicitAppDir = getArg('--app-dir');

function writeFileAtomic(targetPath, data) {
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, {force: true});
    } catch {}
    throw err;
  }
}

function findGeminiInstall() {
  const candidates = [];
  if (explicitAppDir) {
    candidates.push(path.resolve(explicitAppDir));
  } else {
    const localAppData = process.env.LOCALAPPDATA || '';
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const roots = [
      localAppData && path.join(localAppData, 'Google', 'Gemini', 'Application'),
      localAppData && path.join(localAppData, 'Programs', 'Gemini'),
      path.join(programFiles, 'Google', 'Gemini', 'Application'),
    ].filter(Boolean);

    for (const root of roots) {
      candidates.push(root);
      if (fs.existsSync(root)) {
        for (const entry of fs.readdirSync(root, {withFileTypes: true})) {
          if (entry.isDirectory()) candidates.push(path.join(root, entry.name));
        }
      }
    }
  }

  for (const dir of candidates) {
    const exePath = path.join(dir, 'Gemini.exe');
    const asarPath = path.join(dir, 'resources', 'app.asar');
    if (fs.existsSync(exePath) && fs.existsSync(asarPath)) {
      return {dir, exePath, asarPath};
    }
    const parentExe = path.join(path.dirname(dir), 'Gemini.exe');
    if (fs.existsSync(parentExe) && fs.existsSync(asarPath)) {
      return {dir, exePath: parentExe, asarPath};
    }
  }
  throw new Error('Could not find Gemini.exe and resources/app.asar. Pass --app-dir "<dir>".');
}

function readAsarFuseState(exePath) {
  const buf = fs.readFileSync(exePath);
  const pos = buf.indexOf(FUSE_SENTINEL);
  if (pos < 0) throw new Error(`Electron fuse sentinel not found in ${exePath}`);
  const base = pos + FUSE_SENTINEL.length;
  const version = buf[base];
  const count = buf[base + 1];
  if (version !== 1 || count <= FUSE_ENABLE_ASAR_INTEGRITY) {
    throw new Error(`Unsupported Electron fuse layout: version=${version}, count=${count}`);
  }
  return {
    buf,
    fuseOffset: base + 2,
    asarIntegrityEnabled: buf[base + 2 + FUSE_ENABLE_ASAR_INTEGRITY] === 0x31,
  };
}

function calcIntegrity(buf) {
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  const blocks = [];
  for (let i = 0; i < buf.length; i += ASAR_BLOCK_SIZE) {
    blocks.push(crypto.createHash('sha256').update(buf.subarray(i, i + ASAR_BLOCK_SIZE)).digest('hex'));
  }
  if (blocks.length === 0) {
    blocks.push(crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
  }
  return {algorithm: 'SHA256', hash, blockSize: ASAR_BLOCK_SIZE, blocks};
}

function loadAsar(asarPath) {
  const origBuf = fs.readFileSync(asarPath);
  const headerSize = origBuf.readUInt32LE(4);
  const strLen = origBuf.readUInt32LE(12);
  const dataStart = 8 + headerSize;
  const header = JSON.parse(origBuf.subarray(16, 16 + strLen).toString('utf8'));
  const packedFiles = new Map();

  function collect(node, prefix) {
    if (node.files) {
      for (const [k, v] of Object.entries(node.files)) {
        collect(v, prefix ? `${prefix}/${k}` : k);
      }
    } else if (!node.unpacked) {
      const off = Number(node.offset);
      const sz = Number(node.size);
      packedFiles.set(prefix, Buffer.from(origBuf.subarray(dataStart + off, dataStart + off + sz)));
    }
  }
  collect(header, '');
  return {header, packedFiles};
}

function writeAsar(outPath, header, packedFiles) {
  const chunks = [];
  let offset = 0;

  function insertEntry(root, relPath, buf) {
    const parts = relPath.split('/');
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      cur.files[parts[i]] ||= {files: {}};
      cur = cur.files[parts[i]];
    }
    cur.files[parts[parts.length - 1]] = {
      size: buf.length,
      offset: String(offset),
      integrity: calcIntegrity(buf),
    };
    chunks.push(buf);
    offset += buf.length;
  }

  for (const [k, buf] of packedFiles.entries()) {
    insertEntry(header, k, buf);
  }

  const headerJson = Buffer.from(JSON.stringify(header), 'utf8');
  const pad = (4 - (headerJson.length % 4)) % 4;
  const headerPadded = Buffer.concat([headerJson, Buffer.alloc(pad)]);
  const innerPickleSize = 4 + headerPadded.length;
  const outerPickleSize = 4 + innerPickleSize;
  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(outerPickleSize, 4);
  prefix.writeUInt32LE(innerPickleSize, 8);
  prefix.writeUInt32LE(headerJson.length, 12);

  writeFileAtomic(outPath, Buffer.concat([prefix, headerPadded, ...chunks]));
}

function patchOnce(packedFiles, key, re, repl, label) {
  const raw = packedFiles.get(key);
  if (!raw) throw new Error(`[${label}] Missing ${key} in app.asar`);
  const src = raw.toString('utf8');
  const gRe = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  const matches = [...src.matchAll(gRe)];
  if (matches.length !== 1) {
    throw new Error(`[${label}] Expected 1 match in ${key}, found ${matches.length}`);
  }
  packedFiles.set(key, Buffer.from(src.replace(re, repl), 'utf8'));
  console.log(`  [OK] ${label}`);
}

const {exePath, asarPath} = findGeminiInstall();
const exeBackup = `${exePath}.orig`;
const asarBackup = `${asarPath}.orig`;

if (restoreMode) {
  if (!fs.existsSync(exeBackup) || !fs.existsSync(asarBackup)) {
    throw new Error('Missing .orig backups; cannot restore.');
  }
  fs.copyFileSync(exeBackup, exePath);
  fs.copyFileSync(asarBackup, asarPath);
  console.log('Restored Gemini.exe and resources/app.asar from .orig backups.');
  process.exit(0);
}

const usSrcPath = path.join(repoDir, 'gemini-desktop-bin', 'linux-userscripts.cjs');
const uiSrcPath = path.join(repoDir, 'gemini-desktop-bin', 'linux-settings-userscripts.js');
const builtinSrcDir = path.join(repoDir, 'userscripts');
for (const p of [usSrcPath, uiSrcPath, builtinSrcDir]) {
  if (!fs.existsSync(p)) {
    throw new Error(`Missing repo source: ${p} (pass --repo "<path>")`);
  }
}

console.log(`Target exe : ${exePath}`);
console.log(`Target asar: ${asarPath}`);

const currentFuse = readAsarFuseState(exePath);
let currentAsarPatched = false;
try {
  const probe = loadAsar(asarPath);
  currentAsarPatched = probe.packedFiles.has('src/linux-userscripts.cjs');
} catch {}
if (!fs.existsSync(exeBackup) || currentFuse.asarIntegrityEnabled) {
  console.log('Refreshing Gemini.exe.orig backup from unpatched official binary...');
  fs.copyFileSync(exePath, exeBackup);
}
if (!fs.existsSync(asarBackup) || (currentFuse.asarIntegrityEnabled && !currentAsarPatched)) {
  console.log('Refreshing app.asar.orig backup from unpatched official archive...');
  fs.copyFileSync(asarPath, asarBackup);
} else {
  console.log('Patching from existing .orig backups...');
}

const {header, packedFiles} = loadAsar(asarBackup);

let usCode = fs.readFileSync(usSrcPath, 'utf8');
const cfgRe = /const base = xdg \|\| path\.join\(homedir\(\), '\.config'\);/;
if (!cfgRe.test(usCode)) throw new Error('configDir anchor not found in linux-userscripts.cjs');
usCode = usCode.replace(
  cfgRe,
  "const base = xdg || (process.platform === 'win32' && env.APPDATA ? String(env.APPDATA).trim() : path.join(homedir(), '.config'));"
);
packedFiles.set('src/linux-userscripts.cjs', Buffer.from(usCode, 'utf8'));
packedFiles.set('src/settings/linux-settings-userscripts.js', fs.readFileSync(uiSrcPath));

const builtins = [];
for (const name of fs.readdirSync(builtinSrcDir).sort()) {
  if (name.endsWith('.js')) {
    packedFiles.set(`userscripts/${name}`, fs.readFileSync(path.join(builtinSrcDir, name)));
    builtins.push(name);
  }
}
console.log(`Bundled built-in scripts: ${builtins.join(', ')}`);

patchOnce(
  packedFiles,
  'src/main.js',
  /([$\w]+\.app\.enableSandbox\(\))/,
  '($1,require("./linux-userscripts.cjs").configureCdp(),require("./linux-userscripts.cjs").init())',
  'main.js: init + configureCdp'
);
patchOnce(
  packedFiles,
  'src/main.js',
  /([$\w]+)\.handleIpc\("settings:open-windows-update",async ([$\w]+)=>\{([$\w]+)\(\2,([$\w]+)\)&&await ([$\w]+)\("windowsupdate"\)\}\)/,
  '$&,require("./linux-userscripts.cjs").registerSettingsIpc($1,ev=>$3(ev,$4))',
  'main.js: registerSettingsIpc'
);
patchOnce(
  packedFiles,
  'src/main.js',
  /([$\w]+)==="dev"&&([$\w]+)\.push\(\{type:"separator"\},\{label:([$\w]+)\("inspect_element"\),click:\(\)=>\{([$\w]+)\.isDestroyed\(\)\|\|\4\.inspectElement\(([$\w]+)\.x,\5\.y\)\}\}\)/,
  'require("./linux-userscripts.cjs").isDevToolsMenuEnabled()&&$2.push({type:"separator"},{label:$3("inspect_element"),click:()=>{if(!$4.isDestroyed()){$4.isDevToolsOpened()||$4.openDevTools({mode:"detach"});$4.inspectElement($5.x,$5.y)}}})',
  'main.js: devtools context menu'
);
patchOnce(
  packedFiles,
  'src/preload.js',
  /([$\w]+)\.contextBridge\.exposeInMainWorld\("geminiNative",/,
  'try{$1.contextBridge.exposeInMainWorld("geminiLinuxBridge",Object.freeze({sendKoeBridge:payload=>$1.ipcRenderer.invoke("linux:koebridge-send",payload)}))}catch{}$&',
  'preload.js: geminiLinuxBridge'
);
patchOnce(
  packedFiles,
  'src/settings/settings_preload.js',
  /(openWindowsUpdate:\(\)=>([$\w]+)\.ipcRenderer\.invoke\("settings:open-windows-update"\))/,
  '$1,getUserscripts:()=>$2.ipcRenderer.invoke("settings:get-userscripts"),setUserscriptsConfig:p=>$2.ipcRenderer.invoke("settings:set-userscripts-config",p),reloadUserscripts:()=>$2.ipcRenderer.invoke("settings:reload-userscripts"),openUserscriptsFolder:()=>$2.ipcRenderer.invoke("settings:open-userscripts-folder"),readUserscript:f=>$2.ipcRenderer.invoke("settings:read-userscript",f),openUserscriptFile:f=>$2.ipcRenderer.invoke("settings:open-userscript-file",f),deleteUserscript:f=>$2.ipcRenderer.invoke("settings:delete-userscript",f)',
  'settings_preload.js: userscripts bridge'
);
patchOnce(
  packedFiles,
  'src/settings/settings.html',
  /<script src="settings\.js"><\/script>/,
  '<script src="settings.js"></script><script src="linux-settings-userscripts.js"></script>',
  'settings.html: inject settings UI'
);

const chkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-win-chk-'));
try {
  for (const key of [
    'src/main.js',
    'src/preload.js',
    'src/linux-userscripts.cjs',
    'src/settings/settings_preload.js',
    'src/settings/linux-settings-userscripts.js',
  ]) {
    const tmpFile = path.join(chkDir, path.basename(key));
    fs.writeFileSync(tmpFile, packedFiles.get(key));
    execFileSync(process.execPath, ['--check', tmpFile]);
  }
} finally {
  fs.rmSync(chkDir, {recursive: true, force: true});
}

writeAsar(asarPath, header, packedFiles);

const {buf, fuseOffset} = readAsarFuseState(exeBackup);
buf[fuseOffset + FUSE_ENABLE_ASAR_INTEGRITY] = 0x30;
if (enableInspect) {
  buf[fuseOffset + FUSE_ENABLE_NODE_CLI_INSPECT] = 0x31;
}
writeFileAtomic(exePath, buf);

console.log('Done! Restart Gemini Desktop and open Desktop Settings (Ctrl+,) -> Scripts.');
