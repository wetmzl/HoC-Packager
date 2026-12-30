import { readFile, writeFile, cp, mkdir, mkdtemp, rm, readdir, symlink, copyFile } from 'node:fs/promises';
import { existsSync, constants } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, basename } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { adapt } from './adapt.mjs';
import { embed } from './mods.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const home = join(process.env.LOCALAPPDATA || homedir(),'HoC-Packager');
const json = async path => JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));

export function validate(c) {
  const pack = {};
  for (const [key,max] of Object.entries({id:40,version:20,name:48,author:64,statement:2000})) {
    const s = c[key];
    if (typeof s !== 'string' || s.length > max || (key !== 'statement' && !s.trim()) ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(s) ||
        (key !== 'statement' && /[\r\n\t]/.test(s))) throw Error('无效字段 ' + key);
    pack[key] = s.trim();
  }
  if (!/^[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)*$/.test(pack.id) || !/^\d+(\.\d+){1,3}(-[a-zA-Z0-9.-]+)?$/.test(pack.version)
    || /[|$\\"]/.test(pack.name)) throw Error('请检查标识、版本和名称');
  for (const k of ['noAuto','quiet','skip','hideManual','manage','windows','android']) {
    if (typeof c[k] !== 'boolean') throw Error(k);
    if (!['windows','android'].includes(k)) pack[k] = c[k];
  }
  if (!c.windows && !c.android) throw Error('请选择平台');
  if (!Array.isArray(c.mods) || !c.mods.length || c.mods.some(path => typeof path !== 'string' || !path)) throw Error('请添加模组');
  if (!c.core || !c.output) throw Error('请选择 Core 和输出目录');
  const buildId = ['pack',pack.id,pack.version,pack.name].join('|');
  if (buildId.length > 80) throw Error('遥测标识超过 80 字符，请缩短名称或标识');
  return {pack,buildId,key:'p'+hash(pack.id).slice(0,24)};
}

function run(cwd,cmd,args,env={}) {
  const result = spawnSync(cmd,args,{cwd,stdio:'inherit',windowsHide:true,env:{...process.env,...env}});
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(basename(cmd)+' '+args[0]+' 失败 '+result.status);
}

async function dependencies(root) {
  const lock = await readFile(join(root,'package-lock.json'));
  const cache = join(home,'dependencies',hash(lock).slice(0,24));
  if (!existsSync(join(cache,'ready'))) {
    console.log('安装 Core 依赖');
    await mkdir(cache,{recursive:true});
    for (const file of ['package.json','package-lock.json']) await copyFile(join(root,file),join(cache,file));
    run(cache,'cmd.exe',['/d','/c','npm ci --no-audit --no-fund --include=dev']);
    await writeFile(join(cache,'ready'),'');
  }
  await symlink(join(cache,'node_modules'),join(root,'node_modules'),'junction');
}

async function signing(key,java) {
  const dir = join(home,'keys',key);
  await mkdir(dir,{recursive:true});
  const store = join(dir,'author.p12'), file = join(dir,'password');
  if (existsSync(file) !== existsSync(store)) throw Error('签名文件不完整，请从备份恢复 ' + dir);
  if (!existsSync(file)) await writeFile(file,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});
  const env = {PACK_PASS:await readFile(file,'utf8'),PACK_STORE:store};
  if (!existsSync(store)) try { run(dir,join(java,'bin/keytool.exe'),['-genkeypair','-alias','author','-keyalg','RSA','-keysize','3072','-validity','10000','-storetype','PKCS12','-keystore',store,'-storepass:env','PACK_PASS','-dname','CN='+key],env); } catch (error) { if (!existsSync(store)) await rm(file); throw error; }
  console.log('签名备份目录',dir);
  return env;
}

export async function build(c,check=false) {
  const {pack,key,buildId} = validate(c);
  const core = resolve(c.core), output = resolve(c.output);
  const meta = await json(join(core,'package.json'));
  const java = c.java || process.env.JAVA_HOME || 'C:\\Program Files\\Android\\Android Studio\\jbr';
  const sdk = c.sdk || process.env.ANDROID_HOME || join(process.env.LOCALAPPDATA || homedir(),'Android/Sdk');
  if (c.android && (!existsSync(join(java,'bin/keytool.exe')) || !existsSync(join(sdk,'platforms/android-36')))) throw Error('请检查 JDK 21 与 Android SDK 36');
  if (meta.name !== 'hoc-core') throw Error('请选择 HoC-Core 根目录');
  const base = 'HoC-'+pack.id+'-'+pack.version;
  const apk = join(output,base+'.apk'), zip = join(output,base+'-win-x64.zip');
  if (!check && ((c.android && existsSync(apk)) || (c.windows && existsSync(zip)))) throw Error('目标文件已存在，请更换版本或目录');
  console.log('Core',meta.version,buildId);
  const root = await mkdtemp(join(tmpdir(),'hoc-pack-'));
  try {
    for (const file of ['package.json','package-lock.json','src','public','scripts','desktop','android','LICENSE','index.html','vite.config.ts','capacitor.config.ts','.env.electron','.env.capacitor','.env.production','schemas']) {
      await cp(join(core,file),join(root,file),{recursive:true,filter:path=>{
        const name = basename(path);
        return !['local.properties','build','.gradle','.idea','node_modules','capacitor-cordova-android-plugins','.env.local'].includes(name)
          && !/\.(keystore|jks|p12)$/.test(name) && !path.endsWith(join('main','assets','public'));
      }});
    }
    await adapt(root,pack,key);
    await dependencies(root);
    await embed(root,c.mods,c.onlyMods === true);
    if (check) return;
    await mkdir(output,{recursive:true});
    const env = {VITE_HOC_BUILD_ID:buildId,HOC_EMBEDDED_SOURCE:join(root,'public/characters'),HOC_BUILD_CACHE_DIR:join(home,'media'),CSC_IDENTITY_AUTO_DISCOVERY:'false'};
    const node = (...args) => run(root,process.execPath,args,env);
    if (c.android) {
      console.log('Android · org.hocpack.'+key);
      node('scripts/build.mjs','--mode','capacitor');
      run(root,process.execPath,['node_modules/@capacitor/cli/bin/capacitor','sync','android'],{...env,JAVA_HOME:java,ANDROID_HOME:sdk});
      run(join(root,'android'),'cmd.exe',['/d','/c','gradlew.bat :app:assembleRelease --console=plain'],{
        JAVA_HOME:java,ANDROID_HOME:sdk,ANDROID_SDK_ROOT:sdk,...await signing(key,java)
      });
      await copyFile(join(root,'android/app/build/outputs/apk/release/app-release.apk'),apk,constants.COPYFILE_EXCL);
      console.log(apk);
    }
    if (c.windows) {
      console.log('Windows x64');
      node('scripts/build.mjs','--mode','electron','--outDir','output/electron/web');
      node('node_modules/electron/install.js');
      node('scripts/electron.mjs','prepare');
      node('scripts/electron.mjs','dist','--platform','win','--arch','x64','--format','zip');
      const folder = join(root,'output/electron/artifacts/win-x64');
      const file = (await readdir(folder)).find(name=>name.endsWith('.zip'));
      if (!file) throw Error('Windows ZIP 未生成');
      await copyFile(join(folder,file),zip,constants.COPYFILE_EXCL);
      console.log(zip);
    }
  } finally {
    await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await build(await json(process.argv[2]),process.argv[3] === '--check');
    console.log('完成');
  } catch (error) { console.error(error.message); process.exitCode=1; }
}
