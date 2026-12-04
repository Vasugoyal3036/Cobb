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
process.env.VITE_PUBLIC = _ ? d.join(process.env.APP_ROOT, "public") : y, i.requestSingleInstanceLock() || (console.log("[Electron] Another instance is already running. Quitting duplicate."), i.quit()), i.commandLine.appendSwitch("js-flags", "--max-old-space-size=256"), i.commandLine.appendSwitch("disable-site-isolation-trials"), i.commandLine.appendSwitch("renderer-process-limit", "2"), i.commandLine.appendSwitch("disable-speech-api"), l.registerSchemesAsPrivileged([{
	scheme: "app",
	privileges: {
		secure: !0,
		standard: !0,
		supportFetchAPI: !0,
		corsEnabled: !0,
		bypassCSP: !0
	}
}]);
var b, x = null, S = !1, C = null;
function w() {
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
			console.log("[Electron] Starting backend server from:", e), C = m("node", [e], {
				cwd: t,
				stdio: "pipe",
				shell: !1,
				windowsHide: !0
			}), C.stdout.on("data", (e) => {
				console.log(`[Backend] ${e.toString().trim()}`);
			}), C.stderr.on("data", (e) => {
				console.error(`[Backend ERR] ${e.toString().trim()}`);
			}), C.on("close", (e) => {
				console.log(`[Backend] Process exited with code ${e}`), C = null;
			});
		});
	} catch (e) {
		console.error("[Electron] Error checking backend status:", e);
	}
}
function T() {
	C &&= (console.log("[Electron] Stopping backend server..."), C.kill(), null);
}
function E() {
	let t = d.join(process.env.VITE_PUBLIC, "app.ico"), n = d.join(process.env.VITE_PUBLIC, "cobb-icon-512.png"), r = d.join(process.env.VITE_PUBLIC, "cobb-logo.png"), i = p.existsSync(t) ? t : p.existsSync(n) ? n : r;
	b = new e({
		title: "COBB ITALY | Showroom POS & Intelligence Command Center",
		width: 1280,
		height: 800,
		minWidth: 1024,
		minHeight: 768,
		icon: p.existsSync(i) ? i : void 0,
		webPreferences: {
			preload: d.join(g, "preload.js"),
			nodeIntegration: !0,
			contextIsolation: !0,
			webSecurity: !1,
			backgroundThrottling: !0,
			spellcheck: !1
		}
	}), b.on("minimize", () => {
		b && b.webContents && b.webContents.session.clearCache().catch(() => {});
	}), b.on("close", (e) => {
		S || (e.preventDefault(), b.hide());
	}), b.setMenuBarVisibility(!1), b.setAutoHideMenuBar(!0), b.webContents.on("console-message", (e, t, n, r, i) => {
		let a = typeof e == "object" && e?.message !== void 0 ? e.message : n;
		console.log(`[Renderer Console] ${a}`);
	}), b.webContents.on("before-input-event", (e, t) => {
		t.key === "F11" && t.type === "keyDown" ? (b.setFullScreen(!b.isFullScreen()), e.preventDefault()) : t.key === "F5" && t.type === "keyDown" ? (b.reload(), e.preventDefault()) : t.control && t.shift && t.key.toLowerCase() === "i" && t.type === "keyDown" && (b.webContents.toggleDevTools(), e.preventDefault());
	}), b.webContents.setWindowOpenHandler(({ url: e }) => ((e.startsWith("https://") || e.startsWith("http://wa") || e.startsWith("whatsapp://")) && u.openExternal(e), { action: "deny" })), _ ? (console.log("[Electron] Loading dev server URL:", _), b.loadURL(_)) : (console.log("[Electron] Loading app://index.html"), b.loadURL("app://-/index.html")), b.webContents.on("did-fail-load", (e, t, n) => {
		console.error("[Electron] Failed to load:", t, n);
	});
}
i.on("window-all-closed", () => {
	S && (T(), process.platform !== "darwin" && (i.quit(), b = null));
}), i.on("activate", () => {
	if (e.getAllWindows().length === 0) {
		E(), process.argv.includes("--background") && b && b.hide();
		try {
			let e = d.join(process.env.VITE_PUBLIC, "app.ico"), n = d.join(process.env.VITE_PUBLIC, "cobb-icon-512.png"), a = d.join(process.env.VITE_PUBLIC, "cobb-logo.png"), o = p.existsSync(e) ? e : p.existsSync(n) ? n : a, c = p.existsSync(o) ? s.createFromPath(o) : s.createEmpty();
			c && !c.isEmpty() && (c = c.resize({
				width: 16,
				height: 16
			})), x = new r(c);
			let l = process.env.STORE_NAME || "Cobb POS";
			try {
				let e = [d.join(process.env.APP_ROOT, "..", "CobbDashboard", "store_config.json"), "D:\\cobbbb\\CobbDashboard\\store_config.json"].find((e) => p.existsSync(e));
				if (e) {
					let t = JSON.parse(p.readFileSync(e, "utf8"));
					t?.storeProfile?.storeName && (l = t.storeProfile.storeName);
				}
			} catch {}
			x.setToolTip(`${l} — Background Cloud Sync Active`);
			let u = () => {
				b ? (b.isMinimized() && b.restore(), b.isVisible() || b.show(), b.focus()) : E();
			}, f = t.buildFromTemplate([
				{
					label: "Open Cobb POS Dashboard",
					click: u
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
						S = !0, i.quit();
					}
				}
			]);
			x.setContextMenu(f), x.on("click", u), x.on("double-click", u);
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
	}
}), i.on("second-instance", () => {
	b ? (b.isMinimized() && b.restore(), b.isVisible() || b.show(), b.focus()) : E();
}), i.on("before-quit", () => {
	S = !0, T();
}), i.on("will-quit", () => {
	a.unregisterAll();
}), o.handle("open-external", async (e, t) => typeof t == "string" && (t.startsWith("https://") || t.startsWith("http://") || t.startsWith("whatsapp://")) ? (await u.openExternal(t), !0) : !1), o.handle("kick-cash-drawer", async () => (console.log("[Electron POS] Hardware Cash Drawer Kick Triggered (ESC p 0 25 250)"), {
	success: !0,
	timestamp: Date.now()
})), o.handle("print-silent-thermal", async (e, t = {}) => {
	if (!b) return {
		success: !1,
		error: "No active window"
	};
	try {
		let e = (await b.webContents.getPrintersAsync()).find((e) => e.name.toLowerCase().includes("pos") || e.name.toLowerCase().includes("thermal") || e.name.toLowerCase().includes("receipt") || e.isDefault);
		return b.webContents.print({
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
				b && (b.isMinimized() && b.restore(), b.focus());
			}), o.show(), { success: !0 };
		}
	} catch (e) {
		console.warn("[Electron Notification Warning]:", e.message);
	}
	return { success: !1 };
}), i.whenReady().then(() => {
	w(), l.handle("app", (e) => {
		let t = e.url.substring(8);
		t ||= "index.html", t = t.split("?")[0].split("#")[0];
		let n = d.join(y, t);
		return p.existsSync(n) || (n = d.join(y, "index.html")), c.fetch("file://" + n);
	}), E(), process.argv.includes("--background") && b && b.hide();
	try {
		let e = d.join(process.env.VITE_PUBLIC, "app.ico"), n = d.join(process.env.VITE_PUBLIC, "cobb-icon-512.png"), a = d.join(process.env.VITE_PUBLIC, "cobb-logo.png"), o = p.existsSync(e) ? e : p.existsSync(n) ? n : a, c = p.existsSync(o) ? s.createFromPath(o) : s.createEmpty();
		c && !c.isEmpty() && (c = c.resize({
			width: 16,
			height: 16
		})), x = new r(c);
		let l = process.env.STORE_NAME || "Cobb POS";
		try {
			let e = [d.join(process.env.APP_ROOT, "..", "CobbDashboard", "store_config.json"), "D:\\cobbbb\\CobbDashboard\\store_config.json"].find((e) => p.existsSync(e));
			if (e) {
				let t = JSON.parse(p.readFileSync(e, "utf8"));
				t?.storeProfile?.storeName && (l = t.storeProfile.storeName);
			}
		} catch {}
		x.setToolTip(`${l} — Background Cloud Sync Active`);
		let u = () => {
			b ? (b.isMinimized() && b.restore(), b.isVisible() || b.show(), b.focus()) : E();
		}, f = t.buildFromTemplate([
			{
				label: "Open Cobb POS Dashboard",
				click: u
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
					S = !0, i.quit();
				}
			}
		]);
		x.setContextMenu(f), x.on("click", u), x.on("double-click", u);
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
		let e = "CommandOrControl+Shift+X", t = a.register(e, () => {
			console.log(`[Electron Hotkey] ${e} triggered`), b && (b.isMinimized() ? (b.restore(), b.focus()) : b.isFocused() ? b.minimize() : (b.isVisible() || b.show(), b.restore(), b.focus()));
		});
		console.log(`[Electron Hotkey] ${e} registration: ${t ? "SUCCESS" : "FAILED"}`);
	} catch (e) {
		console.warn("[Electron Hotkey Error]", e.message);
	}
});
//#endregion
export { v as MAIN_DIST, y as RENDERER_DIST, _ as VITE_DEV_SERVER_URL };
