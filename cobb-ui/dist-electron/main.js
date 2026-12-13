import { BrowserWindow as e, Menu as t, Notification as n, Tray as r, app as i, globalShortcut as a, ipcMain as o, nativeImage as s, net as c, protocol as l, shell as u } from "electron";
import d from "node:path";
import { fileURLToPath as f } from "node:url";
import p from "node:fs";
import { spawn as m } from "node:child_process";
import h from "node:http";
//#region electron/main.js
var g = d.dirname(f(import.meta.url));
process.env.APP_ROOT = d.join(g, "..");
var _ = process.env.VITE_DEV_SERVER_URL, v = d.join(process.env.APP_ROOT, "dist-electron"), y = d.join(process.env.APP_ROOT, "dist");
process.env.VITE_PUBLIC = _ ? d.join(process.env.APP_ROOT, "public") : y;
var b = process.argv.includes("--background"), x = i.requestSingleInstanceLock();
x || (console.log("[Electron] Another instance is already running. Quitting duplicate."), i.quit()), i.commandLine.appendSwitch("js-flags", "--max-old-space-size=256"), i.commandLine.appendSwitch("disable-site-isolation-trials"), i.commandLine.appendSwitch("renderer-process-limit", "2"), i.commandLine.appendSwitch("disable-speech-api"), l.registerSchemesAsPrivileged([{
	scheme: "app",
	privileges: {
		secure: !0,
		standard: !0,
		supportFetchAPI: !0,
		corsEnabled: !0,
		bypassCSP: !0
	}
}]);
var S, C = null, w = !1, T = null;
function E() {
	let e = [
		d.join(process.env.APP_ROOT, "..", "CobbDashboard", "server.js"),
		"D:\\cobbbb\\CobbDashboard\\server.js",
		d.join(process.cwd(), "..", "CobbDashboard", "server.js"),
		d.join(process.cwd(), "CobbDashboard", "server.js")
	].find((e) => p.existsSync(e));
	if (!e) {
		console.log("[Electron] Backend server.js not found at any candidate path");
		return;
	}
	let t = d.dirname(e);
	d.join(t, "cloud_sync.js");
	try {
		h.get("http://127.0.0.1:5000/api/sales/overview", (e) => {
			console.log("[Electron] Backend server is already running on port 5000");
		}).on("error", () => {
			console.log("[Electron] Starting backend server from:", e), T = m("node", [e], {
				cwd: t,
				stdio: "pipe",
				shell: !1,
				windowsHide: !0
			}), T.stdout.on("data", (e) => {
				console.log(`[Backend] ${e.toString().trim()}`);
			}), T.stderr.on("data", (e) => {
				console.error(`[Backend ERR] ${e.toString().trim()}`);
			}), T.on("close", (e) => {
				console.log(`[Backend] Process exited with code ${e}`), T = null;
			});
		});
	} catch (e) {
		console.error("[Electron] Error checking backend status:", e);
	}
}
function D() {
	T &&= (console.log("[Electron] Stopping backend server..."), T.kill(), null);
}
function O() {
	if (!S || S.isDestroyed()) {
		A({ showImmediately: !0 });
		return;
	}
	S.isMinimized() && S.restore(), S.setSkipTaskbar(!1), S.isVisible() || S.show(), typeof S.moveTop == "function" && S.moveTop(), S.focus(), i.focus({ steal: !0 });
}
function k(e) {
	try {
		if (!e || !p.existsSync(e)) return null;
		let t = p.readFileSync(e), n = s.createFromBuffer(t);
		return n && !n.isEmpty() ? n : null;
	} catch {
		return null;
	}
}
function A({ showImmediately: t = !b } = {}) {
	let n = d.join(process.env.VITE_PUBLIC, "app.ico"), r = d.join(process.env.VITE_PUBLIC, "cobb-icon-512.png"), i = d.join(process.env.VITE_PUBLIC, "cobb-logo.png"), a = p.existsSync(n) ? n : p.existsSync(r) ? r : i, o = k(r) || k(i);
	S = new e({
		title: "COBB ITALY | Showroom POS & Intelligence Command Center",
		width: 1280,
		height: 800,
		minWidth: 1024,
		minHeight: 768,
		show: t,
		icon: o || (p.existsSync(a) ? a : void 0),
		webPreferences: {
			preload: d.join(g, "preload.js"),
			nodeIntegration: !0,
			contextIsolation: !0,
			webSecurity: !1,
			backgroundThrottling: !0,
			spellcheck: !1
		}
	}), S.once("ready-to-show", () => {
		t && S && !S.isDestroyed() && (S.show(), S.focus());
	}), S.on("minimize", () => {
		S && !S.isDestroyed() && S.webContents && S.webContents.session.clearCache().catch(() => {});
	}), S.on("close", (e) => {
		w || (e.preventDefault(), S.hide());
	}), S.on("closed", () => {
		S = null;
	}), S.setMenuBarVisibility(!1), S.setAutoHideMenuBar(!0), S.webContents.on("console-message", (e, t, n, r, i) => {
		let a = typeof e == "object" && e?.message !== void 0 ? e.message : n;
		console.log(`[Renderer Console] ${a}`);
	}), S.webContents.on("before-input-event", (e, t) => {
		t.key === "F11" && t.type === "keyDown" ? (S.setFullScreen(!S.isFullScreen()), e.preventDefault()) : t.key === "F5" && t.type === "keyDown" ? (S.reload(), e.preventDefault()) : t.control && t.shift && t.key.toLowerCase() === "i" && t.type === "keyDown" && (S.webContents.toggleDevTools(), e.preventDefault());
	}), S.webContents.setWindowOpenHandler(({ url: e }) => ((e.startsWith("https://") || e.startsWith("http://wa") || e.startsWith("whatsapp://")) && u.openExternal(e), { action: "deny" })), _ ? (console.log("[Electron] Loading dev server URL:", _), S.loadURL(_)) : (console.log("[Electron] Loading app://index.html"), S.loadURL("app://-/index.html")), S.webContents.on("did-fail-load", (e, t, n) => {
		console.error("[Electron] Failed to load:", t, n);
	}), S.webContents.on("render-process-gone", (e, t) => {
		console.error("[Electron] Renderer process gone:", t?.reason || "unknown"), !w && S && !S.isDestroyed() && S.reload();
	});
}
i.on("window-all-closed", () => {
	w && (D(), process.platform !== "darwin" && (i.quit(), S = null));
}), i.on("activate", () => {
	O();
}), i.on("second-instance", () => {
	O();
}), i.on("before-quit", () => {
	w = !0, D();
}), i.on("will-quit", () => {
	a.unregisterAll();
}), o.handle("open-external", async (e, t) => typeof t == "string" && (t.startsWith("https://") || t.startsWith("http://") || t.startsWith("whatsapp://")) ? (await u.openExternal(t), !0) : !1), o.handle("kick-cash-drawer", async () => (console.log("[Electron POS] Hardware Cash Drawer Kick Triggered (ESC p 0 25 250)"), {
	success: !0,
	timestamp: Date.now()
})), o.handle("print-silent-thermal", async (e, t = {}) => {
	if (!S) return {
		success: !1,
		error: "No active window"
	};
	try {
		let e = (await S.webContents.getPrintersAsync()).find((e) => e.name.toLowerCase().includes("pos") || e.name.toLowerCase().includes("thermal") || e.name.toLowerCase().includes("receipt") || e.isDefault);
		return S.webContents.print({
			silent: !0,
			deviceName: e?.name || "",
			margins: { marginType: "none" },
			...t
		}, (e, t) => {
			console.log("[Electron Thermal Print]", e ? "Success" : `Failed: ${t}`);
		}), {
			success: !0,
			printerName: e?.name
		};
	} catch (e) {
		return {
			success: !1,
			error: e.message
		};
	}
}), o.handle("show-desktop-notification", async (e, { title: t, body: r, icon: i } = {}) => {
	try {
		if (n.isSupported()) {
			let e = d.join(process.env.VITE_PUBLIC, "ors-logo.png"), a = i && p.existsSync(i) ? i : p.existsSync(e) ? e : void 0, o = new n({
				title: t || "Cobb POS Notification",
				body: r || "",
				icon: a
			});
			return o.on("click", () => {
				S && (S.isMinimized() && S.restore(), S.focus());
			}), o.show(), { success: !0 };
		}
	} catch (e) {
		console.warn("[Electron Notification Warning]:", e.message);
	}
	return { success: !1 };
}), i.whenReady().then(() => {
	if (x) {
		E(), l.handle("app", (e) => {
			let t = e.url.substring(8);
			t ||= "index.html", t = t.split("?")[0].split("#")[0];
			let n = d.join(y, t);
			return p.existsSync(n) || (n = d.join(y, "index.html")), c.fetch("file://" + n);
		}), A({ showImmediately: !b });
		try {
			let e = [
				d.join(process.env.VITE_PUBLIC, "cobb-icon-32.png"),
				d.join(process.env.VITE_PUBLIC, "cobb-icon-16.png"),
				d.join(process.env.VITE_PUBLIC, "cobb-icon-512.png"),
				d.join(process.env.VITE_PUBLIC, "cobb-logo.png")
			], n = null;
			for (let t of e) {
				let e = k(t);
				if (e) {
					n = e.resize({
						width: 16,
						height: 16
					});
					break;
				}
			}
			if (!n || n.isEmpty()) console.warn("[Electron Tray Warning]: No valid PNG tray icon found in", process.env.VITE_PUBLIC);
			else {
				C = new r(n);
				let e = process.env.STORE_NAME || "Cobb POS";
				try {
					let t = [d.join(process.env.APP_ROOT, "..", "CobbDashboard", "store_config.json"), "D:\\cobbbb\\CobbDashboard\\store_config.json"].find((e) => p.existsSync(e));
					if (t) {
						let n = JSON.parse(p.readFileSync(t, "utf8"));
						n?.storeProfile?.storeName && (e = n.storeProfile.storeName);
					}
				} catch {}
				C.setToolTip(`${e} — Background Cloud Sync Active`);
				let a = () => O(), o = t.buildFromTemplate([
					{
						label: "Open Cobb POS Dashboard",
						click: a
					},
					{
						label: "Sync Cloud Now",
						click: () => {
							let e = h.request({
								hostname: "127.0.0.1",
								port: 5e3,
								path: "/api/sync/trigger",
								method: "POST",
								headers: { "Content-Type": "application/json" }
							}, () => {});
							e.on("error", () => {}), e.write(JSON.stringify({ source: "tray_manual_sync" })), e.end();
						}
					},
					{ type: "separator" },
					{
						label: "Quit Completely (Stops Sync)",
						click: () => {
							w = !0, i.quit();
						}
					}
				]);
				C.setContextMenu(o), C.on("click", a), C.on("double-click", a);
			}
		} catch (e) {
			console.warn("[Electron Tray Warning]:", e.message);
		}
		if (i.isPackaged) try {
			i.setLoginItemSettings({
				openAtLogin: !0,
				args: ["--background"]
			});
		} catch (e) {
			console.warn("[Electron LoginItem Warning]:", e.message);
		}
		try {
			let e = "CommandOrControl+Shift+X";
			a.register(e, () => {
				console.log(`[Electron Hotkey] ${e} triggered`), !S || S.isDestroyed() ? O() : S.isMinimized() ? (S.restore(), S.focus()) : S.isFocused() ? S.minimize() : O();
			}) || console.log(`[Electron Hotkey] ${e} already claimed by OS shortcut; skipping duplicate global hook.`);
		} catch (e) {
			console.warn("[Electron Hotkey Error]", e.message);
		}
	}
});
//#endregion
export { v as MAIN_DIST, y as RENDERER_DIST, _ as VITE_DEV_SERVER_URL };
