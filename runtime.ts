import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { chooseGameDialog, alertGameDialog } from "./game-dialog";
import pack from "./distribution.json";

const title = "第三方整合包声明";
const message = [
  "您正在使用由第三方制作的《命运牌桌》整合包。",
  "本整合包可能包含第三方制作的角色、资源、插件及游戏规则修改，其内容与运行表现由整合包制作者负责。",
  "游戏原开发者未对本整合包进行审核或提供兼容性保证。更新游戏本体可能导致部分模组失效或存档无法正常读取。",
  "请确保您信任本整合包的来源。",
  "整合包信息\n名称：" + pack.name + "\n版本：" + pack.version + "\n制作人：" + pack.author,
  ...(pack.statement ? ["制作者附加声明\n" + pack.statement] : [])
].join("\n\n");

export async function acceptDistribution() {
  const key = "hoc.pack." + pack.id;
  try { if (localStorage.getItem(key) === message) return true; } catch {}
  const result = await chooseGameDialog(title, message, [
    { value: "exit", label: "退出" }, { value: "accept", label: "我已知晓，继续", style: "primary" }
  ]);
  if (result !== "accept") {
    if (Capacitor.isNativePlatform()) await App.exitApp();
    else window.close();
    return false;
  }
  try { localStorage.setItem(key, message); } catch {}
  return true;
}

export function configureLauncher(root: HTMLElement, rescue: boolean) {
  const settings = root.querySelector("[data-launcher-settings]");
  const button = document.createElement("button");
  button.className = "secondary-button";
  button.textContent = title;
  button.onclick = () => void alertGameDialog(title, message);
  settings?.querySelector("h2")?.after(button);
  if (!pack.manage && !rescue) {
    root.querySelector("[data-open-packages]")?.remove();
    root.querySelector("[data-package-drawer]")?.remove();
  }
  if (pack.hideManual) {
    root.querySelector("[data-check-core-update]")?.remove();
    settings?.querySelector('[aria-labelledby="launcher-update-title"]')?.remove();
  } else {
    if (pack.noAuto || Capacitor.isNativePlatform()) {
      const select = settings?.querySelector<HTMLSelectElement>("[data-core-auto-download]");
      if (select) { select.value = "never"; select.disabled = true; }
    }
    if (Capacitor.isNativePlatform()) {
      settings?.querySelectorAll('[data-update-action="install"],[data-update-action="download"]').forEach(b => b.remove());
    }
  }
}
