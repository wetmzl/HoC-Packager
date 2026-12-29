import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function adapt(root, pack, key) {
  const edit = async (name, edits, prefix = '') => {
    const path = join(root, name);
    let source = (await readFile(path, 'utf8')).replaceAll('\r\n', '\n');
    for (const [before, after] of edits) {
      if (source.split(before).length !== 2) throw Error('不兼容的 Core 版本 · ' + name + ' · ' + before);
      source = source.replace(before, () => after);
    }
    await writeFile(path, prefix + source);
  };
  await copyFile(join(import.meta.dirname, 'runtime.ts'), join(root,'src/distribution.ts'));
  await writeFile(join(root,'src/distribution.json'), JSON.stringify(pack));
  await edit('src/main.ts', [
    ['  installUiFeedback();', '  installUiFeedback();\n  if (!await acceptDistribution()) return;'],
    ['then(() => launcher.mount())', 'then(() => launcher.mount(true))']
  ], 'import { acceptDistribution } from "./distribution";\n');
  await edit('src/launcher.ts', [
    ['async mount(): Promise<void> {', 'private rescue = false;\n  async mount(initial = false): Promise<void> {'],
    ['this.showLauncherLoading("准备资源");', 'this.showLauncherLoading("准备资源");\n    if (initial && pack.skip) return this.startGame();'],
    ['this.wire();', 'configureLauncher(this.root, this.rescue || !startable || Boolean(error));\n      this.wire();'],
    ['if (!await this.controller.startGame(this.root)) {', 'if (!await this.controller.startGame(this.root)) {\n          this.rescue = true;'],
    ['this.busy = false;\n        await this.refresh();\n        const failure', 'this.busy = false;\n        this.rescue = true;\n        await this.refresh();\n        const failure']
  ], 'import pack from "./distribution.json";\nimport { configureLauncher } from "./distribution";\n');
  await edit('src/platform/core-update.ts', [
    ['if (!this.supported || (!manual && !canPrompt())) return;', 'if (!this.supported || (manual ? pack.hideManual : pack.quiet || !canPrompt())) return;'],
    ['if (manual && action === "check") {', `if (Capacitor.isNativePlatform() || (!manual && pack.noAuto)) {
        if (manual || (canPrompt() && this.read(skipKey) !== identity)) {
          if (!manual) this.save(skipKey, identity);
          await this.ui.notice("应用更新", "发现官方版本 " + release.version + "。整合包请向制作者获取兼容版本。");
        }
        return;
      }
      if (manual && action === "check") {`]
  ], 'import pack from "../distribution.json";\n');
  await edit('desktop/main.mjs', [
    ["join(app.getPath('appData'), 'HoC-Core')", "join(app.getPath('appData'), 'HoC-Packs', '" + key + "')"],
    ["app.setName('命运牌桌');", 'app.setName(' + JSON.stringify(pack.name) + ');'],
    ["title: '命运牌桌'", 'title: ' + JSON.stringify(pack.name)]
  ]);
  await edit('scripts/electron.mjs', [
    ['const config = buildConfig(root, metadata.devDependencies.electron, target);', `const config = buildConfig(root, metadata.devDependencies.electron, target);
  config.appId = 'org.hocpack.${key}';
  config.win.signAndEditExecutable = false;
  config.electronDist = join(root, 'node_modules/electron/dist');`]
  ]);
  await edit('android/app/build.gradle', [
    ['applicationId "io.github.wetmzl.blackjack"', 'applicationId "org.hocpack.' + key + '"'],
    ['    buildTypes {', `    signingConfigs {
        bundleAuthor {
            storeFile file(System.getenv("PACK_STORE"))
            storePassword System.getenv("PACK_PASS")
            keyAlias "author"
            keyPassword System.getenv("PACK_PASS")
        }
    }
    buildTypes {`],
    ['release {\n            debuggable false', 'release {\n            signingConfig signingConfigs.bundleAuthor\n            debuggable false']
  ]);
  const label = pack.name.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');
  await edit('android/app/src/main/res/values/strings.xml', ['app_name','title_activity_main'].map(id => [
    '<string name="' + id + '">命运牌桌</string>', '<string name="' + id + '" formatted="false">"' + label + '"</string>'
  ]));
  await edit('android/app/src/main/java/io/github/wetmzl/blackjack/CoreUpdateManager.java', [
    ['put("supported", supported())', 'put("supported", true)'],
    ['requireSupported(); CoreUpdateRelease.channel(channel);', 'CoreUpdateRelease.channel(channel);']
  ]);
}
