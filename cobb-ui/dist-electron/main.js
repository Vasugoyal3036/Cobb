import { BrowserWindow as e, Menu as t, Notification as n, Tray as r, app as i, globalShortcut as a, ipcMain as o, nativeImage as s, net as c, protocol as l, shell as u } from "electron";
import d from "node:path";
import { fileURLToPath as f } from "node:url";
import p from "node:fs";
import { spawn as m } from "node:child_process";
import h from "node:http";
import g from "node:os";
//#region electron/main.js
var _ = d.dirname(f(import.meta.url)), v = d.join(g.tmpdir(), "cobb_electron.log");
function y(e) {
	let t = `[${(/* @__PURE__ */ new Date()).toISOString()}] ${e}`;
	console.log(t);
	try {
		p.appendFileSync(v, t + "\n", "utf8");
	} catch {}
}
process.env.APP_ROOT = d.join(_, "..");
var b = process.env.VITE_DEV_SERVER_URL, x = d.join(process.env.APP_ROOT, "dist-electron"), S = d.join(process.env.APP_ROOT, "dist");
process.env.VITE_PUBLIC = b ? d.join(process.env.APP_ROOT, "public") : S;
var C = 47999;
function w() {
	let e = [
		process.env.COBB_REPO_DIR,
		d.join(g.homedir(), ".gemini", "antigravity", "scratch", "Cobb"),
		d.join(process.env.APP_ROOT || "", ".."),
		"D:\\cobbbb",
		d.join(process.cwd(), ".."),
		process.cwd()
	].filter(Boolean);
	for (let t of e) try {
		let e = d.join(t, "CobbDashboard", ".env");
		if (p.existsSync(e)) {
			let t = p.readFileSync(e, "utf8").match(/^\s*STORE_ID\s*=\s*([^\r\n#]+)/m), n = t ? t[1].trim().replace(/^["']|["']$/g, "") : "";
			if (n === "DEMO_STORE_001" || n === "STORE_01") return "https://cobb-store.web.app";
			if (n === "STORE_NIGDHU_002") return "https://cobb-nigdhu.web.app";
			if (n === "ALL") return "https://cobb-hq.web.app";
		}
		let n = d.join(t, "CobbDashboard", "store_config.json");
		if (p.existsSync(n)) {
			let e = JSON.parse(p.readFileSync(n, "utf8")), t = String(e?.storeProfile?.storeId || "").trim();
			if (t === "DEMO_STORE_001" || t === "STORE_01") return "https://cobb-store.web.app";
			if (t === "STORE_NIGDHU_002") return "https://cobb-nigdhu.web.app";
			if (t === "ALL") return "https://cobb-hq.web.app";
		}
	} catch {}
	return "https://cobb-nigdhu.web.app";
}
var T = w(), E = !1;
function D(e, { bypassCache: t = !1 } = {}) {
	if (!e || e.isDestroyed()) return;
	if (b) {
		console.log("[Electron] Loading dev server URL:", b), e.loadURL(b);
		return;
	}
	let n = () => {
		!e || e.isDestroyed() || (console.log("[Electron] Loading live app URL:", T), e.loadURL(T, { extraHeaders: "pragma: no-cache\n" }));
	};
	t && e.webContents?.session ? e.webContents.session.clearCache().catch(() => {}).finally(n) : n();
}
function O() {
	if (!M || M.isDestroyed()) return { exists: !1 };
	let e = 0;
	try {
		e = M.getNativeWindowHandle().readUInt32LE(0);
	} catch {}
	return {
		exists: !0,
		hwnd: e,
		isVisible: M.isVisible(),
		isMinimized: M.isMinimized(),
		title: M.getTitle(),
		bounds: M.getBounds()
	};
}
function k() {
	if (!M || M.isDestroyed()) {
		R();
		return;
	}
	E && (E = !1, D(M, { bypassCache: !0 })), M.isMinimized() && M.restore(), typeof M.setSkipTaskbar == "function" && M.setSkipTaskbar(!1), typeof M.setAlwaysOnTop == "function" && M.setAlwaysOnTop(!0), M.show(), typeof M.moveTop == "function" && M.moveTop(), M.focus(), typeof i.focus == "function" && i.focus({ steal: !0 }), typeof M.setAlwaysOnTop == "function" && setTimeout(() => {
		try {
			M && !M.isDestroyed() && M.setAlwaysOnTop(!1);
		} catch {}
	}, 150);
}
function A() {
	return new Promise((e) => {
		let t = h.get(`http://127.0.0.1:${C}/focus`, { timeout: 450 }, (t) => {
			let n = "";
			t.on("data", (e) => {
				n += e;
			}), t.on("end", () => {
				try {
					let t = JSON.parse(n);
					e(!!(t && t.focused));
				} catch {
					e(!1);
				}
			});
		});
		t.on("error", () => e(!1)), t.on("timeout", () => {
			t.destroy(), e(!1);
		});
	});
}
function j() {
	try {
		let e = h.createServer((e, t) => {
			if (e.url === "/status") {
				t.writeHead(200, { "Content-Type": "application/json" }), t.end(JSON.stringify(O()));
				return;
			}
			if (e.url === "/focus") {
				try {
					k(), t.writeHead(200, { "Content-Type": "application/json" }), t.end(JSON.stringify({
						focused: !!(M && !M.isDestroyed()),
						...O()
					}));
				} catch {
					t.writeHead(500, { "Content-Type": "application/json" }), t.end(JSON.stringify({ focused: !1 }));
				}
				return;
			}
			t.writeHead(404), t.end();
		});
		e.on("error", () => {}), e.listen(C, "127.0.0.1");
	} catch {}
}
i.commandLine.appendSwitch("js-flags", "--max-old-space-size=256"), i.commandLine.appendSwitch("disable-site-isolation-trials"), i.commandLine.appendSwitch("renderer-process-limit", "2"), i.commandLine.appendSwitch("disable-speech-api"), l.registerSchemesAsPrivileged([{
	scheme: "app",
	privileges: {
		secure: !0,
		standard: !0,
		supportFetchAPI: !0,
		corsEnabled: !0,
		bypassCSP: !0
	}
}]);
var M, N = null, P = !1, F = null;
function I() {
	let e = [
		...process.env.COBB_REPO_DIR ? [d.join(process.env.COBB_REPO_DIR, "CobbDashboard", "server.js")] : [],
		d.join(g.homedir(), ".gemini", "antigravity", "scratch", "Cobb", "CobbDashboard", "server.js"),
		d.join(process.env.APP_ROOT, "..", "CobbDashboard", "server.js"),
		"D:\\cobbbb\\CobbDashboard\\server.js",
		d.join(process.cwd(), "..", "CobbDashboard", "server.js"),
		d.join(process.cwd(), "CobbDashboard", "server.js")
	].filter(Boolean).find((e) => p.existsSync(e));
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
			console.log("[Electron] Starting backend server from:", e), F = m("node", [e], {
				cwd: t,
				stdio: "pipe",
				shell: !1,
				windowsHide: !0
			}), F.stdout.on("data", (e) => {
				console.log(`[Backend] ${e.toString().trim()}`);
			}), F.stderr.on("data", (e) => {
				console.error(`[Backend ERR] ${e.toString().trim()}`);
			}), F.on("close", (e) => {
				console.log(`[Backend] Process exited with code ${e}`), F = null;
			});
		});
	} catch (e) {
		console.error("[Electron] Error checking backend status:", e);
	}
}
function L() {
	F &&= (console.log("[Electron] Stopping backend server..."), F.kill(), null);
}
function R() {
	let t = [
		d.join(d.dirname(process.execPath), "app.ico"),
		d.join(process.env.VITE_PUBLIC, "app.ico"),
		d.join(process.env.VITE_PUBLIC, "cobb-icon-512.png"),
		d.join(process.env.VITE_PUBLIC, "cobb-logo.png")
	].find((e) => p.existsSync(e)), n = process.argv.includes("--background");
	y(`createWindow startHidden=${n} argv=${JSON.stringify(process.argv)}`), M = new e({
		title: "COBB ITALY | Showroom POS & Intelligence Command Center",
		show: !n,
		width: 1280,
		height: 800,
		minWidth: 1024,
		minHeight: 768,
		icon: t,
		webPreferences: {
			preload: d.join(_, "preload.js"),
			nodeIntegration: !0,
			contextIsolation: !0,
			webSecurity: !1,
			backgroundThrottling: !0,
			spellcheck: !1
		}
	}), M.once("ready-to-show", () => {
		y(`ready-to-show startHidden=${n} isVisible=${M?.isVisible()} bounds=${JSON.stringify(M?.getBounds())}`), !n && M && !M.isDestroyed() && (M.show(), M.focus());
	}), M.on("show", () => y(`win event: show bounds=${JSON.stringify(M?.getBounds())}`)), M.on("hide", () => y("win event: hide")), M.on("closed", () => {
		y("win event: closed"), M = null;
	}), M.webContents.on("render-process-gone", (e, t) => {
		y(`render-process-gone: ${JSON.stringify(t)}`);
	}), M.on("minimize", () => {
		M && M.webContents && M.webContents.session.clearCache().catch(() => {});
	}), M.on("close", (e) => {
		y(`win event: close isQuitting=${P}`), P || (e.preventDefault(), E = !0, M.hide(), M.loadURL("about:blank").catch(() => {}));
	}), M.setMenuBarVisibility(!1), M.setAutoHideMenuBar(!0), M.webContents.on("console-message", (e, t, n, r, i) => {
		let a = typeof e == "object" && e?.message !== void 0 ? e.message : n;
		console.log(`[Renderer Console] ${a}`);
	}), M.webContents.on("before-input-event", (e, t) => {
		t.key === "F11" && t.type === "keyDown" ? (M.setFullScreen(!M.isFullScreen()), e.preventDefault()) : t.key === "F5" && t.type === "keyDown" ? (M.webContents.reloadIgnoringCache(), e.preventDefault()) : t.control && t.shift && t.key.toLowerCase() === "i" && t.type === "keyDown" && (M.webContents.toggleDevTools(), e.preventDefault());
	}), M.webContents.setWindowOpenHandler(({ url: e }) => ((e.startsWith("https://") || e.startsWith("http://wa") || e.startsWith("whatsapp://")) && u.openExternal(e), { action: "deny" })), D(M), M.webContents.on("did-finish-load", () => {
		y(`did-finish-load visible=${M?.isVisible()} title=${M?.getTitle()}`);
	}), M.webContents.on("did-fail-load", (e, t, n, r) => {
		y(`did-fail-load code=${t} desc=${n} url=${r || ""}`), console.error("[Electron] Failed to load:", t, n, r), t !== -3 && String(r || "").startsWith(T) && M && !M.isDestroyed() && (console.log("[Electron] Falling back to offline local bundle app://-/index.html"), M.loadURL("app://-/index.html"));
	});
}
i.on("window-all-closed", () => {
	y(`window-all-closed isQuitting=${P}`), P && (L(), process.platform !== "darwin" && (i.quit(), M = null));
}), i.on("activate", () => {
	e.getAllWindows().length === 0 && R();
}), i.on("before-quit", () => {
	P = !0, L();
}), i.on("will-quit", () => {
	a.unregisterAll();
}), o.handle("open-external", async (e, t) => typeof t == "string" && (t.startsWith("https://") || t.startsWith("http://") || t.startsWith("whatsapp://")) ? (await u.openExternal(t), !0) : !1), o.handle("kick-cash-drawer", async () => (console.log("[Electron POS] Hardware Cash Drawer Kick Triggered (ESC p 0 25 250)"), {
	success: !0,
	timestamp: Date.now()
})), o.handle("print-silent-thermal", async (e, t = {}) => {
	if (!M) return {
		success: !1,
		error: "No active window"
	};
	try {
		let e = (await M.webContents.getPrintersAsync()).find((e) => e.name.toLowerCase().includes("pos") || e.name.toLowerCase().includes("thermal") || e.name.toLowerCase().includes("receipt") || e.isDefault);
		return M.webContents.print({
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
				M && (M.isMinimized() && M.restore(), M.focus());
			}), o.show(), { success: !0 };
		}
	} catch (e) {
		console.warn("[Electron Notification Warning]:", e.message);
	}
	return { success: !1 };
}), i.whenReady().then(async () => {
	if (await A()) {
		y("Existing live window focused via local wakeup port; exiting duplicate launch."), i.exit(0);
		return;
	}
	j(), I(), l.handle("app", (e) => {
		let t = e.url.substring(8);
		t ||= "index.html", t = t.split("?")[0].split("#")[0];
		let n = d.join(S, t);
		return p.existsSync(n) || (n = d.join(S, "index.html")), c.fetch("file://" + n);
	}), R(), process.argv.includes("--background") && M && M.hide();
	try {
		let e = d.join(d.dirname(process.execPath), "app.ico"), n = [
			d.join(process.env.VITE_PUBLIC, "cobb-icon-192.png"),
			d.join(process.env.VITE_PUBLIC, "cobb-icon-512.png"),
			e,
			d.join(process.env.VITE_PUBLIC, "app.ico")
		].find((e) => p.existsSync(e)), a = s.createEmpty();
		n && (a = n.endsWith(".png") ? s.createFromBuffer(p.readFileSync(n)) : s.createFromPath(n)), a && !a.isEmpty() && (a = a.resize({
			width: 16,
			height: 16
		})), N = new r(a), N.setToolTip("Cobb Nigdhu POS — Background Cloud Sync Active");
		let o = () => {
			k();
		}, c = t.buildFromTemplate([
			{
				label: "Open Cobb POS Dashboard",
				click: o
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
					P = !0, i.quit();
				}
			}
		]);
		N.setContextMenu(c), N.on("click", o), N.on("double-click", o);
	} catch (e) {
		console.warn("[Electron Tray Warning]:", e.message);
	}
	if (i.isPackaged) try {
		i.setLoginItemSettings({ openAtLogin: !1 });
	} catch {}
	try {
		let e = "CommandOrControl+Shift+X", t = a.register(e, () => {
			console.log(`[Electron Hotkey] ${e} triggered`), M && (M.isVisible() ? M.isMinimized() ? (M.restore(), M.focus()) : M.isFocused() ? M.minimize() : (M.restore(), M.focus()) : k());
		});
		console.log(`[Electron Hotkey] ${e} registration: ${t ? "SUCCESS" : "FAILED"}`);
	} catch (e) {
		console.warn("[Electron Hotkey Error]", e.message);
	}
});
//#endregion
export { x as MAIN_DIST, S as RENDERER_DIST, b as VITE_DEV_SERVER_URL };
