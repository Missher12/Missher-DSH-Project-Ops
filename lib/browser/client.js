window.__ModuleLoader__.load({
	id: "@missher/dsh-project-ops",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_dom = require("react-dom");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let react_jsx_runtime = require("react/jsx-runtime");
		//#region node_modules/.pnpm/@deepseek-ai+dsh-util-workspace-path@0.2.1-alpha.2_@deepseek-ai+cordis@4.0.5-alpha.1/node_modules/@deepseek-ai/dsh-util-workspace-path/lib/index.js
		/**
		* The `dsh-resource://file/…` address grammar: how a file is named across the
		* Sidebar and the resource model, built and parsed without touching a
		* filesystem.
		* @module
		*/
		/** The scheme and type every file address opens with. */
		const FILE_ADDRESS_PREFIX = "dsh-resource://file/";
		/** Component-encode one id or path segment, keeping `:` literal for drive letters. */
		function encodeSegment(segment) {
			return encodeURIComponent(segment).replace(/%3A/gi, ":");
		}
		/** Encode a `/`-separated path segment by segment. */
		function encodePath(path) {
			return path.split("/").map(encodeSegment).join("/");
		}
		/**
		* Build the address of a file read through one Session.
		* @param sessionId - the Session whose Host workspace resolves the path.
		* @param path - absolute or workspace-relative path; backslashes are normalized to `/`, and leading `./` prefixes are dropped.
		* @returns the `dsh-resource://file/session/<sessionId>/<path>` address.
		*/
		function sessionFileAddress(sessionId, path) {
			const normalized = path.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
			return `${FILE_ADDRESS_PREFIX}session/${encodeSegment(sessionId)}/${encodePath(normalized)}`;
		}
		//#endregion
		//#region src/client/file-errors.ts
		/** A file-action refusal carrying the outcome the panel maps to one short sentence. */
		var FileError = class extends Error {
			outcome;
			constructor(outcome, message) {
				super(message);
				this.outcome = outcome;
				this.name = "FileError";
			}
		};
		/** The Host's own code for an entry that is no longer at the recorded path. */
		const MISSING_CODE = "workspace-file/not-found";
		/** The Host's structured permission code, and the errno marker that starts a metadata fault. */
		const PERMISSION_CODE = "FS_PERMISSION_DENIED";
		const PERMISSION_ERRNO = /^(?:EACCES|EPERM):/u;
		/**
		* Classify one Host file failure from its real code or errno signature.
		* @param error - a failed stat/reveal result's `{ code, message }`.
		* @returns `missing` or `denied` when the failure is recognized, otherwise `undefined`.
		*/
		function classifyHostFileFailure(error) {
			if (error.code === MISSING_CODE) return "missing";
			if (error.code === PERMISSION_CODE) return "denied";
			if (error.code === "gateway/internal" && PERMISSION_ERRNO.test(error.message ?? "")) return "denied";
		}
		//#endregion
		//#region src/client/document-status.ts
		async function documentStatus(id, plan, ready) {
			const hash = async (value) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), (b) => b.toString(16).padStart(2, "0")).join("");
			try {
				if (!plan || new TextEncoder().encode(plan).length > 131072) return { delivery: "inspect" };
				const match = /^\[project-ops-v1\]: <data:application\/json;base64,([A-Za-z0-9+/=]+)>\n\n/u.exec(plan);
				if (!match) return { delivery: "inspect" };
				const metadata = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(match[1]), (c) => c.charCodeAt(0))));
				const record = metadata.record;
				if (record?.format !== 1 || record.taskId !== id || typeof record.plan?.title !== "string" || record.plan.title.length > 16e3 || metadata.bodyHash !== await hash(plan.slice(match[0].length))) return { delivery: "inspect" };
				const title = record.plan.title;
				if (ready === void 0) return {
					title,
					delivery: record.delivery ? "inspect" : "missing"
				};
				if (new TextEncoder().encode(ready).length > 131072) return {
					title,
					delivery: "inspect"
				};
				const readyHash = await hash(ready);
				return {
					title,
					delivery: record.delivery?.readyHash === readyHash ? "current" : !record.delivery && record.previousReadyHash === readyHash ? "historical" : "inspect"
				};
			} catch {
				return { delivery: "inspect" };
			}
		}
		//#endregion
		//#region src/client/locales.ts
		/**
		* `projectOps` namespace dictionaries for the session-header task browser.
		*
		* Wording rule: a delivery record that is linked to the current plan revision
		* is reported as a link, never as an acceptance, a release or an install. The
		* in-row status stays short; the boundary lives in the element's tooltip.
		*/
		/** Dictionary namespace owned by this plugin. */
		const NS = "projectOps";
		/** Simplified Chinese dictionary (the key-set source of truth). */
		const zh = {
			"categories": "分类",
			"list.back": "返回",
			"list.all": "查看全部",
			"list.hits": "查看结果",
			"list.filter": "筛选当前列表",
			"list.none": "没有匹配项",
			"list.previous": "上一页",
			"list.next": "下一页",
			"list.expired": "此搜索已不在记录中",
			"category.all": "全部",
			"category.plans": "方案",
			"category.word": "Word",
			"category.excel": "Excel",
			"category.slides": "PPT",
			"category.pdf": "PDF",
			"category.image": "图片",
			"category.media": "音视频",
			"category.other": "其他",
			"category.search": "搜索",
			"search.empty": "暂无搜索记录",
			"search.unavailable": "此宿主无搜索记录",
			"search.error": "读取失败：{error}",
			"search.failed": "搜索失败：{error}",
			"search.section": "搜索",
			"search.openedSection": "已打开网页",
			"search.zero": "无命中",
			"search.incomplete": "结果不完整（共 {total} 条）",
			"search.historyTruncated": "仅显示最近 50 次搜索",
			"search.mode.glob": "文件名",
			"search.mode.grep": "内容",
			"search.mode.web_search": "网页",
			"search.mode.web_fetch": "网页",
			"search.mode.session_search": "会话",
			"search.mode.session_event_search": "会话",
			"search.inSession": "结果见会话",
			"files.loading": "加载中…",
			"files.empty": "暂无文件",
			"files.unavailable": "此宿主无文件索引，仍可在聊天查看",
			"files.error": "读取失败：{error}",
			"files.openError": "无法打开：{error}",
			"files.denied": "没有访问该文件的权限",
			"files.reveal": "打开位置",
			"files.revealAria": "打开文件位置：{name}",
			"files.revealMissing": "文件已移动或删除",
			"files.revealUnsupported": "此宿主不支持显示文件位置",
			"files.revealError": "无法显示位置：{error}",
			"files.truncated": "仅显示最近 1000 个文件",
			"title": "Project Ops",
			"trigger.label": "Project Ops",
			"trigger.aria": "项目方案与文件：{count} 项",
			"trigger.ariaEmpty": "项目方案与文件",
			"refresh": "刷新",
			"close": "关闭",
			"count": "{count} 项",
			"loading": "加载中…",
			"empty": "暂无开发任务",
			"error": "无法读取项目任务",
			"errorDetail": "读取失败：{error}",
			"retry": "重试",
			"truncated": "仅显示最近 100 项",
			"status.current": "交付关联当前方案",
			"status.currentHint": "交付记录与当前方案修订一致；不代表验收通过、发布或安装。",
			"status.historical": "方案已更新",
			"status.historicalHint": "交付记录对应更早的方案修订，保留为历史事实。",
			"status.inspect": "记录待核对",
			"status.inspectHint": "记录无法校验完整关联，请自行核对内容。",
			"status.missing": "方案进行中",
			"status.missingHint": "方案已保存，尚无交付记录；方案存在不代表完成、验收或发布。",
			"footer": "会话文件 · 项目方案",
			"unavailable.list": "此宿主无工作区文件读取能力",
			"unavailable.listDetail": "缺少 remote.workspaceFiles 的 list / readBytes",
			"unavailable.preview": "此宿主无原生文件预览",
			"unavailable.previewDetail": "缺少 sidebarRight.openResource",
			"view.plan": "方案",
			"view.ready": "交付记录",
			"view.missingPlan": "尚未生成方案",
			"view.missingReady": "尚未生成交付记录"
		};
		/** English dictionary; the key set must match {@link zh}. */
		const en = {
			"categories": "Categories",
			"list.back": "Back",
			"list.all": "View all",
			"list.hits": "View results",
			"list.filter": "Filter this list",
			"list.none": "No matches",
			"list.previous": "Previous page",
			"list.next": "Next page",
			"list.expired": "This search is no longer available",
			"category.all": "All",
			"category.plans": "Plans",
			"category.word": "Word",
			"category.excel": "Excel",
			"category.slides": "PPT",
			"category.pdf": "PDF",
			"category.image": "Images",
			"category.media": "Media",
			"category.other": "Other",
			"category.search": "Search",
			"search.empty": "No searches yet",
			"search.unavailable": "Search history unavailable on this Host",
			"search.error": "Could not load: {error}",
			"search.failed": "Search failed: {error}",
			"search.section": "Searches",
			"search.openedSection": "Opened pages",
			"search.zero": "No results",
			"search.incomplete": "Partial results ({total} found)",
			"search.historyTruncated": "Showing the 50 most recent searches",
			"search.mode.glob": "Files",
			"search.mode.grep": "Contents",
			"search.mode.web_search": "Web",
			"search.mode.web_fetch": "Web",
			"search.mode.session_search": "Session",
			"search.mode.session_event_search": "Session",
			"search.inSession": "Results in the session",
			"files.loading": "Loading…",
			"files.empty": "No files",
			"files.unavailable": "File index unavailable on this Host; files remain in the chat",
			"files.error": "Could not load: {error}",
			"files.openError": "Cannot open: {error}",
			"files.denied": "You do not have permission to access this file",
			"files.reveal": "Show in folder",
			"files.revealAria": "Show in folder: {name}",
			"files.revealMissing": "The file has moved or been removed",
			"files.revealUnsupported": "This Host cannot show file locations",
			"files.revealError": "Cannot show location: {error}",
			"files.truncated": "Showing the 1000 most recent files",
			"title": "Project Ops",
			"trigger.label": "Project Ops",
			"trigger.aria": "Project plans and files: {count}",
			"trigger.ariaEmpty": "Project plans and files",
			"refresh": "Refresh",
			"close": "Close",
			"count": "{count}",
			"loading": "Loading…",
			"empty": "No development tasks",
			"error": "Could not read project tasks",
			"errorDetail": "Read failed: {error}",
			"retry": "Retry",
			"truncated": "Showing the 100 most recent tasks",
			"status.current": "Delivery linked to current plan",
			"status.currentHint": "The delivery record matches the current plan revision; that is not an acceptance, a release or an install.",
			"status.historical": "Plan updated",
			"status.historicalHint": "The delivery record belongs to an earlier plan revision and stays as history.",
			"status.inspect": "Record needs review",
			"status.inspectHint": "The record cannot be fully linked; check its contents yourself.",
			"status.missing": "Plan in progress",
			"status.missingHint": "A plan exists with no delivery record yet; a plan is not completion, acceptance or a release.",
			"footer": "Session files · project plans",
			"unavailable.list": "This Host cannot read workspace files",
			"unavailable.listDetail": "remote.workspaceFiles list / readBytes is unavailable",
			"unavailable.preview": "This Host has no native file preview",
			"unavailable.previewDetail": "sidebarRight.openResource is unavailable",
			"view.plan": "Plan",
			"view.ready": "Delivery record",
			"view.missingPlan": "No plan yet",
			"view.missingReady": "No delivery record yet"
		};
		//#endregion
		//#region src/client/reveal.ts
		/** A reveal refusal carrying the outcome the panel maps to one short sentence. */
		var RevealError = class extends Error {
			outcome;
			constructor(outcome, message) {
				super(message);
				this.outcome = outcome;
				this.name = "RevealError";
			}
		};
		/**
		* Ask the Host desktop to reveal the file in Finder (or its platform file
		* manager). The file is probed first so a moved, removed or unreadable file
		* gets an accurate sentence; a Host without the reveal Remote throws
		* `unsupported` rather than silently doing nothing.
		* @param remotes - optional session/files services observed on this Host.
		* @param sessionId - viewed session, for the filesystem probe.
		* @param path - absolute Host path from the delivered-files projection.
		* @param signal - caller lifetime; abort cancels the probe and the native opener.
		*/
		async function revealFileLocation(remotes, sessionId, path, signal) {
			const stat = remotes.files?.stat;
			if (typeof stat === "function") {
				const probe = await stat(sessionId, path, signal);
				if (!probe.ok) {
					const failure = probe.error ?? {};
					throw new RevealError(classifyHostFileFailure(failure) ?? "failed", failure.message ?? "File unavailable");
				}
				signal.throwIfAborted();
			}
			const open = remotes.session?.openWorkspacePath;
			if (typeof open !== "function") throw new RevealError("unsupported", "session.openWorkspacePath is unavailable");
			const response = await open({
				path,
				action: "reveal"
			}, signal);
			if (!response.ok) {
				const failure = response.error ?? {};
				throw new RevealError(classifyHostFileFailure(failure) ?? "failed", failure.message ?? "openWorkspacePath failed");
			}
		}
		//#endregion
		//#region src/client/panel-pages.ts
		const PAGE_SIZE = 5;
		function usePanelNavigation(panel, open, session, category) {
			const [stack, setStack] = (0, react.useState)([]);
			const [limit, setLimit] = (0, react.useState)(PAGE_SIZE);
			const focus = (0, react.useRef)();
			const page = stack.at(-1);
			(0, react.useLayoutEffect)(() => {
				focus.current = void 0;
				setStack([]);
				setLimit(PAGE_SIZE);
			}, [
				open,
				session,
				category
			]);
			(0, react.useLayoutEffect)(() => {
				const el = panel.current;
				if (!el || !open) return;
				const fit = () => {
					const rect = el.getBoundingClientRect();
					if (limit > 1 && (rect.bottom > window.innerHeight - 8 || rect.top < 0)) setLimit(limit - 1);
				};
				const resize = () => {
					setLimit(PAGE_SIZE);
				};
				const observer = new ResizeObserver(fit);
				observer.observe(el);
				window.addEventListener("resize", resize);
				fit();
				return () => {
					observer.disconnect();
					window.removeEventListener("resize", resize);
				};
			}, [
				panel,
				open,
				limit,
				stack,
				category
			]);
			(0, react.useLayoutEffect)(() => {
				const el = panel.current;
				if (!el || focus.current === void 0) return;
				const buttons = [...el.querySelectorAll("[data-po-focus]:not(:disabled)")];
				const next = buttons.find((node) => node.dataset.poFocus === focus.current);
				const fallback = focus.current === "next" || focus.current === "previous" ? buttons.find((node) => node.dataset.poFocus === "next" || node.dataset.poFocus === "previous") : el.querySelector("[aria-pressed=true]");
				focus.current = void 0;
				(next ?? fallback ?? el).focus({ preventScroll: true });
			}, [panel, stack]);
			const update = (next) => {
				setStack([...stack.slice(0, -1), next]);
			};
			return {
				page,
				limit,
				enter(callId) {
					focus.current = "back";
					setStack([...stack, {
						...callId === void 0 ? {} : { callId },
						query: "",
						index: 0
					}]);
				},
				back() {
					focus.current = page?.callId === void 0 ? "all" : "hit-" + page.callId;
					setStack(stack.slice(0, -1));
				},
				filter(query) {
					if (page) update({
						...page,
						query,
						index: 0
					});
				},
				select(index, button) {
					if (!page) return;
					focus.current = button;
					update({
						...page,
						index
					});
				}
			};
		}
		/** A slice remains valid after filtering, receiving a shorter list, or resizing. */
		function pageBounds(count, nav) {
			const size = nav?.limit ?? Math.max(count, 1);
			const page = nav?.page;
			const pages = Math.max(1, Math.ceil(count / size));
			const index = Math.min(Math.max(0, page?.index ?? 0), pages - 1);
			const start = index * size;
			const more = !page && pages > 1;
			return {
				start,
				end: start + (more ? Math.min(3, size) : size),
				index,
				pages,
				more
			};
		}
		//#endregion
		//#region \0project-ops-css:project-ops.css.1.mjs
		var _project_ops_css_project_ops_css_1_default = "/* The header and its portaled dialog inherit from different host nodes. */\n.po-root,\n.po-menu {\n  --sz-16: 16px;\n  --sz-24: 24px;\n  --sz-32: 32px;\n  --sz-40: 40px;\n  --sp-0: 0px;\n  --sp-4: 4px;\n  --sp-8: 8px;\n  --sp-12: 12px;\n  --sp-16: 16px;\n  --sp-24: 24px;\n  --sp-32: 32px;\n  --r-dialog: 24px;\n  --r-ctl: 8px;\n  --r-pill: 999px;\n  --r-group: 16px;\n  --r-group-row: max(0px, calc(var(--r-group) - var(--sp-4)));\n  --lh-label: 24px;\n  --ico-first-label: calc((var(--lh-label) - var(--sz-16)) / 2);\n  font-family: var(--dsw-font-family);\n  font-size: 13px;\n  line-height: 20px;\n  color: var(--dsw-alias-label-primary);\n}\n\n.po-root { display: inline-flex; min-width: 0; }\n.po-trigger,\n.po-menu :is(button, a, input) {\n  box-sizing: border-box;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: var(--sp-4);\n  min-width: 0;\n  min-height: var(--sz-32);\n  padding: 0 var(--sp-8);\n  border: 0;\n  border-radius: var(--r-ctl);\n  background: transparent;\n  color: var(--dsw-alias-label-secondary);\n  font: inherit;\n  cursor: pointer;\n  text-decoration: none;\n}\n\n.po-trigger {\n  anchor-name: var(--po-anchor-name);\n  flex: none;\n  width: var(--sz-32);\n  height: var(--sz-32);\n}\n.po-trigger-icon { flex: none; }\n.po-trigger-label { display: none; white-space: nowrap; }\n@container (width > 640px) {\n  .po-trigger { width: auto; }\n  .po-trigger-icon { display: none; }\n  .po-trigger-label { display: inline; }\n}\n\n.po-trigger:hover,\n.po-trigger[aria-expanded='true'],\n.po-menu :is(button:enabled, a):hover {\n  background: var(--dsw-alias-interactive-bg-hover);\n  color: var(--dsw-alias-label-primary);\n}\n.po-trigger:focus-visible,\n.po-menu :is(button, a, input):focus-visible {\n  outline: 2px solid var(--dsw-alias-label-primary);\n  outline-offset: -2px;\n}\n.po-menu button:disabled { color: var(--dsw-alias-label-tertiary); cursor: default; }\n\n.po-menu {\n  position: fixed;\n  position-anchor: var(--po-anchor-name);\n  top: calc(anchor(bottom) + var(--sp-8));\n  left: anchor(left);\n  right: auto;\n  position-try-fallbacks: flip-inline, flip-block, --po-fit-viewport-right, --po-fit-screen;\n  z-index: 100;\n  box-sizing: border-box;\n  width: 496px;\n  max-width: calc(100vw - var(--sp-24));\n  padding: var(--sp-16);\n  border: 1px solid var(--dsw-alias-border-l1);\n  border-radius: var(--r-dialog);\n  background: var(--dsw-alias-bg-layer-1);\n}\n@position-try --po-fit-viewport-right {\n  left: auto;\n  right: 12px;\n}\n@position-try --po-fit-screen {\n  left: auto;\n  right: 12px;\n  top: 8px;\n}\n\n.po-body,\n.po-group,\n.po-row-main,\n.po-skeleton {\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n}\n.po-body { gap: var(--sp-16); }\n.po-header,\n.po-categories,\n.po-file-head,\n.po-row-meta,\n.po-row-actions,\n.po-pager {\n  display: flex;\n  align-items: center;\n  gap: var(--sp-8);\n}\n.po-header-title {\n  margin: 0;\n  font-size: 20px;\n  line-height: var(--sz-32);\n  font-weight: 600;\n}\n.po-header-count,\n.po-file-path,\n.po-row-status,\n.po-notice {\n  font-size: 12px;\n  line-height: 16px;\n  color: var(--dsw-alias-label-tertiary);\n  overflow-wrap: anywhere;\n}\n.po-header-count { margin-right: auto; white-space: nowrap; font-variant-numeric: tabular-nums; }\n.po-icon-button { width: var(--sz-32); height: var(--sz-32); flex: none; }\n.po-spin { animation: po-rotate 1s linear infinite; }\n@keyframes po-rotate { to { transform: rotate(360deg); } }\n@media (prefers-reduced-motion: reduce) {\n  .po-spin { animation: none; }\n}\n\n.po-categories { flex-wrap: wrap; }\n.po-menu .po-chip {\n  padding-inline: var(--sp-12);\n  height: var(--sz-32);\n  border-radius: var(--r-pill);\n  corner-shape: round;\n  white-space: nowrap;\n}\n.po-menu .po-chip[aria-pressed='true'] {\n  color: var(--dsw-alias-label-primary);\n  background: var(--dsw-alias-bg-module-platform);\n  font-weight: 500;\n}\n.po-group + .po-group { margin-top: var(--sp-8); }\n.po-group-title {\n  margin: 0 0 var(--sp-8);\n  font-size: 13px;\n  line-height: 20px;\n  font-weight: 600;\n  color: var(--dsw-alias-label-secondary);\n}\n.po-list { list-style: none; margin: 0; padding: 0; }\n.po-row { padding-block: var(--sp-12); }\n.po-row:first-child { padding-top: 0; }\n.po-row:last-child { padding-bottom: 0; }\n.po-row + .po-row { border-top: 1px solid var(--dsw-alias-border-l1); }\n.po-row-main { gap: var(--sp-4); }\n.po-row-title,\n.po-hit-title {\n  display: -webkit-box;\n  -webkit-line-clamp: 2;\n  -webkit-box-orient: vertical;\n  overflow: hidden;\n  overflow-wrap: anywhere;\n  text-align: left;\n  font-size: 14px;\n  line-height: var(--lh-label);\n  font-weight: 500;\n  min-width: 0;\n}\n.po-row-id { font-variant-numeric: tabular-nums; }\n.po-row-meta { flex-wrap: wrap; gap: var(--sp-4); }\n.po-row-dot { flex: none; }\n.po-menu .po-row-dot::after { corner-shape: round; }\n.po-row-status { color: var(--dsw-alias-label-secondary); }\n.po-row-actions { margin-left: auto; flex-wrap: wrap; }\n.po-menu .po-action,\n.po-menu .po-file-reveal {\n  flex: none;\n  height: var(--sz-32);\n  white-space: nowrap;\n  background: var(--dsw-alias-bg-module-platform);\n}\n.po-file-head { justify-content: space-between; align-items: flex-start; }\n.po-menu .po-file-button {\n  align-items: flex-start;\n  justify-content: flex-start;\n  gap: var(--sp-8);\n  padding: var(--sp-4) 0;\n  text-align: left;\n  color: var(--dsw-alias-label-primary);\n}\n.po-menu .po-file-button:is(button:enabled, a):hover {\n  background: transparent;\n  text-decoration: underline;\n  text-underline-offset: var(--sp-4);\n}\n.po-action-icon,\n.po-arrow { flex: none; width: var(--sz-16); height: var(--sz-16); }\n.po-file-button .po-action-icon,\n.po-drill .po-arrow,\n.po-back .po-arrow { margin-top: var(--ico-first-label); }\n.po-file-path {\n  display: block;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  overflow: hidden;\n  min-width: 0;\n}\n\n.po-drill-box {\n  background: color-mix(in srgb, var(--dsw-alias-bg-module-platform) 45%, var(--dsw-alias-bg-layer-1));\n  border: 1px solid var(--dsw-alias-border-l1);\n  border-radius: var(--r-group);\n  padding: var(--sp-4);\n}\n.po-row-main .po-drill-box { margin-top: var(--sp-4); }\n.po-menu .po-drill,\n.po-menu .po-back {\n  display: flex;\n  justify-content: flex-start;\n  align-items: flex-start;\n  color: var(--dsw-alias-label-primary);\n  font-weight: 500;\n  line-height: var(--lh-label);\n}\n.po-menu .po-drill {\n  width: 100%;\n  min-height: var(--sz-40);\n  padding: var(--sp-8) var(--sp-12);\n  gap: var(--sp-16);\n  border-radius: var(--r-group-row);\n  font-size: 14px;\n}\n.po-drill span,\n.po-arrow,\n.po-pager { color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }\n.po-drill span { margin-left: auto; }\n.po-menu .po-back { padding: var(--sp-4) var(--sp-8) var(--sp-4) 0; align-self: flex-start; }\n.po-menu .po-filter {\n  display: block;\n  width: 100%;\n  height: var(--sz-32);\n  border: 1px solid var(--dsw-alias-border-l1);\n  background: var(--dsw-alias-bg-module-platform);\n  color: var(--dsw-alias-label-primary);\n  cursor: text;\n  text-align: center;\n}\n.po-filter::placeholder { color: var(--dsw-alias-label-tertiary); }\n.po-pager { justify-content: space-between; flex-wrap: wrap; }\n.po-notice { display: flex; align-items: center; gap: var(--sp-8); }\n.po-notice svg { flex: none; }\n.po-notice-error { color: var(--dsw-alias-label-secondary); }\n.po-menu .po-notice-action { margin-left: auto; font-size: 13px; line-height: 20px; }\n.po-skeleton { gap: var(--sp-8); }\n.po-skeleton-line {\n  height: var(--sz-16);\n  background: var(--dsw-alias-bg-module-platform);\n  border-radius: var(--r-ctl);\n}\n.po-skeleton-line-short { width: 60%; }\n";
		//#endregion
		//#region src/client/styles.ts
		/** Package id stamped on the injected tag and on the registry row. */
		const PLUGIN_ID = "@missher/dsh-project-ops";
		/** Compiled sheet text inlined into the client bundle by the build. */
		const PROJECT_OPS_CSS = _project_ops_css_project_ops_css_1_default;
		/**
		* Class names of the sheet. Declared once here so a component reference and
		* the stylesheet cannot drift apart unnoticed: `tests/client-styles.spec.ts`
		* reads the stylesheet and fails on any name that the sheet does not define.
		*/
		const styles = {
			root: "po-root",
			trigger: "po-trigger",
			triggerLabel: "po-trigger-label",
			triggerIcon: "po-trigger-icon",
			menu: "po-menu",
			header: "po-header",
			headerTitle: "po-header-title",
			headerCount: "po-header-count",
			iconButton: "po-icon-button",
			spin: "po-spin",
			notice: "po-notice",
			noticeError: "po-notice-error",
			noticeAction: "po-notice-action",
			skeleton: "po-skeleton",
			skeletonLine: "po-skeleton-line",
			skeletonLineShort: "po-skeleton-line-short",
			list: "po-list",
			row: "po-row",
			rowDot: "po-row-dot",
			rowMain: "po-row-main",
			rowTitle: "po-row-title",
			rowId: "po-row-id",
			rowMeta: "po-row-meta",
			rowStatus: "po-row-status",
			rowActions: "po-row-actions",
			action: "po-action",
			actionIcon: "po-action-icon",
			body: "po-body",
			group: "po-group",
			back: "po-back",
			drill: "po-drill",
			drillBox: "po-drill-box",
			arrow: "po-arrow",
			pager: "po-pager",
			filter: "po-filter",
			chip: "po-chip",
			hitTitle: "po-hit-title",
			categories: "po-categories",
			groupTitle: "po-group-title",
			fileHead: "po-file-head",
			fileButton: "po-file-button",
			fileReveal: "po-file-reveal",
			filePath: "po-file-path"
		};
		Object.values(styles);
		/** Join conditional class names without pulling a `clsx`-style dependency. */
		function classNames(...values) {
			return values.filter((value) => typeof value === "string" && value.length > 0).join(" ");
		}
		/**
		* Mount the panel stylesheet for the owning plugin lifetime.
		* @param ctx - client root context.
		*/
		function installStyles(ctx) {
			if (typeof document === "undefined") return;
			ctx.effect(() => {
				const tag = document.createElement("style");
				tag.dataset.plugin = PLUGIN_ID;
				tag.dataset.pluginCss = `${PLUGIN_ID}/project-ops.css`;
				tag.textContent = PROJECT_OPS_CSS;
				document.head.appendChild(tag);
				return () => {
					tag.remove();
				};
			}, "project-ops: stylesheet");
		}
		//#endregion
		//#region src/client/task-view.ts
		/**
		* Dot state of every delivery freshness: neutral for the three states that are
		* plain metadata (linked, historical, not generated) and attention-amber for
		* the one state that asks the human to look. `done` is deliberately unused —
		* a linked delivery record is not an accepted, released or installed task.
		*/
		const DELIVERY_DOTS = {
			current: "idle",
			historical: "idle",
			inspect: "warning",
			missing: "idle"
		};
		/**
		* Map delivery freshness to the panel's label, hint and dot.
		*
		* `current` means only "this delivery record matches the current plan revision".
		* It is neither named nor colored as a success: the panel never upgrades a file
		* link into an acceptance, so the dot stays neutral and the amber attention
		* color is reserved for a record the human has to check.
		* @param state - freshness computed from the plan metadata and the ready hash.
		* @returns the row's copy keys and dot state.
		*/
		function deliveryView(state) {
			const dot = DELIVERY_DOTS[state];
			switch (state) {
				case "current": return {
					statusKey: "status.current",
					hintKey: "status.currentHint",
					dot,
					attention: false
				};
				case "historical": return {
					statusKey: "status.historical",
					hintKey: "status.historicalHint",
					dot,
					attention: false
				};
				case "inspect": return {
					statusKey: "status.inspect",
					hintKey: "status.inspectHint",
					dot,
					attention: true
				};
				case "missing": return {
					statusKey: "status.missing",
					hintKey: "status.missingHint",
					dot,
					attention: false
				};
			}
		}
		/**
		* Resolve one task row.
		* @param task - discovered task with document presence.
		* @returns the row's text, dot and action availability.
		*/
		function taskView(task) {
			const view = deliveryView(task.delivery);
			const hasTitle = task.title !== void 0 && task.title.trim().length > 0;
			return {
				id: task.id,
				title: hasTitle ? task.title.trim() : task.id,
				hasTitle,
				status: view.statusKey,
				hint: view.hintKey,
				dot: view.dot,
				attention: view.attention,
				planDisabled: !task.plan,
				readyDisabled: !task.ready
			};
		}
		//#endregion
		//#region src/delivered-files.ts
		/** Browser-safe view of the Host's durable file-delivery history. */
		const FILES_PROJECTION = "missherProjectOpsFiles";
		const FILE_CATEGORIES = [
			"word",
			"excel",
			"slides",
			"pdf",
			"image",
			"media",
			"other"
		];
		/** Classify the actual format, never words such as “方案” in a filename. */
		function fileCategory(path) {
			const dot = path.lastIndexOf(".");
			if (dot < 0) return "other";
			const extension = path.slice(dot + 1).toLowerCase();
			if (extension && [
				"doc",
				"docx",
				"docm",
				"odt",
				"rtf"
			].includes(extension)) return "word";
			if (extension && [
				"xls",
				"xlsx",
				"xlsm",
				"xlsb",
				"ods",
				"csv",
				"tsv"
			].includes(extension)) return "excel";
			if (extension && [
				"ppt",
				"pptx",
				"pptm",
				"odp"
			].includes(extension)) return "slides";
			if (extension === "pdf") return "pdf";
			if (extension && [
				"png",
				"jpg",
				"jpeg",
				"gif",
				"webp",
				"svg",
				"avif",
				"bmp",
				"tif",
				"tiff"
			].includes(extension)) return "image";
			if (extension && [
				"mp3",
				"wav",
				"m4a",
				"flac",
				"ogg",
				"mp4",
				"mov",
				"webm",
				"mkv",
				"avi"
			].includes(extension)) return "media";
			return "other";
		}
		/** One classification per file, stable within each category even across pages. */
		function groupFiles(files, category) {
			if (category === "search" || category === "plans") return [];
			if (category !== "all") {
				const rows = files.filter((file) => fileCategory(file.path) === category);
				return rows.length ? [{
					kind: category,
					rows
				}] : [];
			}
			const byKind = {};
			for (const file of files) (byKind[fileCategory(file.path)] ??= []).push(file);
			return FILE_CATEGORIES.flatMap((kind) => {
				const rows = byKind[kind];
				return rows ? [{
					kind,
					rows
				}] : [];
			});
		}
		/** Missing or incompatible projections are an unavailable capability, not an empty list. */
		function isDeliveredFiles(value) {
			if (typeof value !== "object" || value === null) return false;
			const row = value;
			return typeof row.truncated === "boolean" && Array.isArray(row.files) && row.files.length <= 1e3 && row.files.every((file) => typeof file?.path === "string" && file.path.trim() !== "" && file.path.length <= 4096 && !/[\u0000-\u001f]/u.test(file.path) && typeof file.updatedAt === "number" && Number.isFinite(file.updatedAt) && (file.description === void 0 || typeof file.description === "string"));
		}
		//#endregion
		//#region src/client/ProjectOpsPanel.tsx
		/**
		* Keep one focusable anchor when the session header changes width.
		* @param props - locale, open state, optional count, anchor ref and toggle.
		* @returns the trigger button.
		*/
		function ProjectOpsTrigger({ t, open, count, triggerRef, onToggle }) {
			const label = count === void 0 ? t("trigger.ariaEmpty") : t("trigger.aria", { count });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				ref: triggerRef,
				type: "button",
				className: styles.trigger,
				"aria-expanded": open,
				"aria-haspopup": "dialog",
				"aria-label": label,
				title: t("trigger.label"),
				onClick: onToggle,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: styles.triggerLabel,
					"aria-hidden": "true",
					children: "Project"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
					className: styles.triggerIcon,
					width: "16",
					height: "16",
					viewBox: "0 0 16 16",
					"aria-hidden": "true",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
						d: "M2.5 4h11M2.5 8h11M2.5 12h11",
						stroke: "currentColor",
						strokeWidth: "1.3",
						strokeLinecap: "round"
					})
				})]
			});
		}
		/**
		* One task: Chinese title first, delivery state beside it, the directory id in
		* the row's `title` (and as the primary line only when no title was readable),
		* and the two document actions on the trailing edge.
		* @param props - locale, discovered task and the preview opener.
		* @returns the list item.
		*/
		function ProjectOpsRow({ t, task, preview, onOpen }) {
			const view = taskView(task);
			const statusHint = t(view.hint);
			const planDisabled = view.planDisabled || !preview.available;
			const readyDisabled = view.readyDisabled || !preview.available;
			const planTitle = !preview.available ? preview.reason : view.planDisabled ? t("view.missingPlan") : `${t("view.plan")} · ${task.id}/PLAN.md`;
			const readyTitle = !preview.available ? preview.reason : view.readyDisabled ? t("view.missingReady") : `${t("view.ready")} · ${task.id}/READY.md`;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", {
				className: styles.row,
				title: `${task.id} · ${statusHint}`,
				"data-task": task.id,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: styles.rowMain,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: styles.rowTitle,
						title: view.hasTitle ? view.title : void 0,
						children: view.hasTitle ? view.title : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: styles.rowId,
							children: view.id
						})
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: styles.rowMeta,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
								state: view.dot,
								className: styles.rowDot
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: styles.rowStatus,
								title: statusHint,
								children: t(view.status)
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: styles.rowActions,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: styles.action,
									disabled: planDisabled,
									title: planTitle,
									onClick: () => {
										onOpen(task.id, "PLAN.md");
									},
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChecklistOutlineRegular, {
										size: 16,
										className: styles.actionIcon
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("view.plan") })]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: styles.action,
									disabled: readyDisabled,
									title: readyTitle,
									onClick: () => {
										onOpen(task.id, "READY.md");
									},
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconDeliverDocRegular, {
										size: 16,
										className: styles.actionIcon
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("view.ready") })]
								})]
							})
						]
					})]
				})
			});
		}
		/** Last path segment of one delivered file, in either separator style. */
		function baseName(path) {
			return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
		}
		/** Parent directory of one delivered file, kept verbatim apart from the basename. */
		function parentPath(path) {
			const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
			return cut <= 0 ? path : path.slice(0, cut);
		}
		/** One short sentence for a preview refusal, in the panel's dictionary. */
		function openFailureMessage(openError, t) {
			if (openError.outcome === "missing") return t("files.revealMissing");
			if (openError.outcome === "denied") return t("files.denied");
			return t("files.openError", { error: openError.message });
		}
		/** One short sentence for a reveal refusal, in the panel's dictionary. */
		function revealMessage(revealError, t) {
			if (revealError.outcome === "missing") return t("files.revealMissing");
			if (revealError.outcome === "denied") return t("files.denied");
			if (revealError.outcome === "unsupported") return t("files.revealUnsupported");
			return t("files.revealError", { error: revealError.message });
		}
		function DeliveredFileGroups({ t, files, allFiles, fileError, fileBusy, openingFile, openError, onOpenFile, revealing, revealError, onRevealFile, category = "all", availability, navigation }) {
			if (category === "plans" || category === "search") return null;
			if (files?.unavailable) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: styles.notice,
				children: t("files.unavailable")
			});
			if (!files) {
				if (fileError) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: classNames(styles.notice, styles.noticeError),
					role: "alert",
					children: t("files.error", { error: fileError })
				});
				if (fileBusy) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: styles.notice,
					role: "status",
					children: t("files.loading")
				});
				return null;
			}
			const occurrences = /* @__PURE__ */ new Map();
			for (const file of allFiles?.files ?? files.files) {
				const name = baseName(file.path);
				occurrences.set(name, (occurrences.get(name) ?? 0) + 1);
			}
			const groups = groupFiles(files.files, category);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				fileError ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: classNames(styles.notice, styles.noticeError),
					role: "alert",
					children: t("files.error", { error: fileError })
				}) : null,
				groups.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: styles.notice,
					children: t("files.empty")
				}) : null,
				groups.map((group) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
					className: styles.group,
					"aria-label": t(`category.${group.kind}`),
					children: [category === "all" || !navigation?.page ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
						className: styles.groupTitle,
						children: t(`category.${group.kind}`)
					}) : null, /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
						className: styles.list,
						children: group.rows.map((file) => {
							const name = baseName(file.path);
							const title = [
								availability.preview ? void 0 : availability.previewReason ?? t("unavailable.preview"),
								file.path,
								file.description
							].filter((line) => typeof line === "string" && line.length > 0).join("\n");
							return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", {
								className: styles.row,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: styles.rowMain,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: styles.fileHead,
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
												type: "button",
												className: styles.fileButton,
												title,
												disabled: !availability.preview || openingFile === file.path || !onOpenFile,
												onClick: () => {
													onOpenFile?.(file.path);
												},
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconDeliverDocRegular, {
													size: 16,
													className: styles.actionIcon
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: styles.rowTitle,
													children: name
												})]
											}), onRevealFile ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: styles.fileReveal,
												title: t("files.reveal"),
												"aria-label": t("files.revealAria", { name }),
												disabled: revealing === file.path,
												onClick: () => {
													onRevealFile(file.path);
												},
												children: t("files.reveal")
											}) : null]
										}),
										(occurrences.get(name) ?? 0) > 1 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: styles.filePath,
											title: file.path,
											children: parentPath(file.path)
										}) : null,
										openError?.path === file.path ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: classNames(styles.notice, styles.noticeError),
											role: "alert",
											children: openFailureMessage(openError, t)
										}) : null,
										revealError?.path === file.path ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: classNames(styles.notice, styles.noticeError),
											role: "alert",
											children: revealMessage(revealError, t)
										}) : null
									]
								})
							}, file.path);
						})
					})]
				}, group.kind)),
				files.truncated ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: styles.notice,
					children: t("files.truncated")
				}) : null
			] });
		}
		/** One notice line for a capability this Host does not expose; the service name stays in the tooltip. */
		function UnavailableNotice({ text, detail }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: styles.notice,
				role: "status",
				title: detail,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconInspectOutlineRegular, { size: 16 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: text })]
			});
		}
		/**
		* The search tab: one row per native glob/grep/web_search call and a separate
		* "opened pages" group for successful web_fetch calls. Local hits reuse the
		* delivered-file preview and reveal actions; web sources are plain http(s)
		* links, and a failed call is shown as a failure without any invented hits.
		*/
		function SearchHistoryView(props) {
			const { t, searches, searchError, searchBusy, category, availability, openingFile, openError, onOpenFile, revealing, revealError, onRevealFile } = props;
			if (category !== "search") return null;
			if (!searches) {
				if (searchError) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: classNames(styles.notice, styles.noticeError),
					role: "alert",
					children: t("search.error", { error: searchError })
				});
				if (searchBusy) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: styles.notice,
					role: "status",
					children: t("files.loading")
				});
				return null;
			}
			if (searches.unavailable) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: styles.notice,
				children: t("search.unavailable")
			});
			const entries = searches.searches;
			const queries = entries.filter((entry) => entry.mode !== "web_fetch" || entry.error !== void 0 || entry.opened === void 0);
			const opened = entries.filter((entry) => entry.mode === "web_fetch" && entry.error === void 0 && entry.opened !== void 0);
			const fileHits = (entry) => {
				const occurrences = /* @__PURE__ */ new Map();
				for (const path of props.original?.files ?? entry.files) occurrences.set(baseName(path), (occurrences.get(baseName(path)) ?? 0) + 1);
				return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					entry.files.map((path) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: styles.fileHead,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: styles.fileButton,
							title: path,
							disabled: !availability.preview || openingFile === path || !onOpenFile,
							onClick: () => {
								onOpenFile?.(path);
							},
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconDeliverDocRegular, {
								size: 16,
								className: styles.actionIcon
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: styles.rowTitle,
								children: baseName(path)
							})]
						}), onRevealFile ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: styles.fileReveal,
							title: t("files.reveal"),
							"aria-label": t("files.revealAria", { name: baseName(path) }),
							disabled: revealing === path,
							onClick: () => {
								onRevealFile(path);
							},
							children: t("files.reveal")
						}) : null]
					}), (occurrences.get(baseName(path)) ?? 0) > 1 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: styles.filePath,
						title: path,
						children: parentPath(path)
					}) : null] }, path)),
					openError !== void 0 && entry.files.includes(openError.path) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: classNames(styles.notice, styles.noticeError),
						role: "alert",
						children: openFailureMessage(openError, t)
					}) : null,
					revealError !== void 0 && entry.files.includes(revealError.path) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: classNames(styles.notice, styles.noticeError),
						role: "alert",
						children: revealMessage(revealError, t)
					}) : null
				] });
			};
			const sourceHits = (entry) => {
				if (entry.sources.length === 0) return null;
				return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react_jsx_runtime.Fragment, { children: entry.sources.map((source) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: styles.fileHead,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
						className: styles.fileButton,
						href: source.url,
						target: "_blank",
						rel: "noreferrer noopener",
						title: source.url,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: styles.rowTitle,
							children: source.title
						})
					})
				}, source.url)) });
			};
			const row = (entry) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", {
				className: styles.row,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: styles.rowMain,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: styles.fileHead,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: styles.hitTitle,
								title: entry.query,
								children: entry.query
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: styles.filePath,
							children: t(`search.mode.${entry.mode}`)
						}),
						entry.error !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: classNames(styles.notice, styles.noticeError),
							role: "alert",
							children: t("search.failed", { error: entry.error })
						}) : null,
						entry.opened !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: styles.fileHead,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
								className: styles.fileButton,
								href: entry.opened,
								target: "_blank",
								rel: "noreferrer noopener",
								title: entry.opened,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: styles.rowTitle,
									children: entry.opened
								})
							})
						}) : null,
						props.navigation && !props.original && entry.files.length + entry.sources.length > 1 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Drill, {
							label: t("list.hits"),
							count: entry.files.length + entry.sources.length,
							focusKey: "hit-" + entry.callId,
							onClick: () => props.navigation?.enter(entry.callId)
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [fileHits(entry), sourceHits(entry)] }),
						entry.truncated && entry.mode !== "web_fetch" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: styles.notice,
							children: t("search.incomplete", { total: entry.total })
						}) : null,
						(entry.mode === "session_search" || entry.mode === "session_event_search") && entry.error === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: styles.notice,
							children: t("search.inSession")
						}) : null,
						entry.error === void 0 && entry.total === 0 && !entry.truncated && entry.files.length === 0 && entry.sources.length === 0 && entry.opened === void 0 && entry.mode !== "session_search" && entry.mode !== "session_event_search" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: styles.notice,
							children: t("search.zero")
						}) : null
					]
				})
			}, entry.callId);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				searchError !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: classNames(styles.notice, styles.noticeError),
					role: "alert",
					children: t("search.error", { error: searchError })
				}) : null,
				searches.truncated ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: styles.notice,
					children: t("search.historyTruncated")
				}) : null,
				entries.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: styles.notice,
					children: t("search.empty")
				}) : null,
				queries.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
					className: styles.group,
					"aria-label": t("search.section"),
					children: [opened.length > 0 || !props.navigation?.page ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
						className: styles.groupTitle,
						children: t("search.section")
					}) : null, /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
						className: styles.list,
						children: queries.map(row)
					})]
				}) : null,
				opened.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
					className: styles.group,
					"aria-label": t("search.openedSection"),
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
						className: styles.groupTitle,
						children: t("search.openedSection")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
						className: styles.list,
						children: opened.map(row)
					})]
				}) : null
			] });
		}
		function Arrow({ back = false }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				className: styles.arrow,
				width: "16",
				height: "16",
				viewBox: "0 0 16 16",
				"aria-hidden": "true",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: back ? "M10 3.5L5.5 8 10 12.5" : "M6 3.5L10.5 8 6 12.5",
					fill: "none",
					stroke: "currentColor",
					strokeWidth: "1.5",
					strokeLinecap: "round",
					strokeLinejoin: "round"
				})
			});
		}
		function Drill({ label, count, focusKey, onClick }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: styles.drillBox,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					className: styles.drill,
					"data-po-focus": focusKey,
					onClick,
					children: [
						label,
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: count }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Arrow, {})
					]
				})
			});
		}
		/** Keep the order of the rendered groups when a page crosses group boundaries. */
		function panelView(props) {
			const { navigation, category = "all" } = props;
			const { callId, query = "" } = navigation?.page ?? {};
			const term = query.trim().toLowerCase();
			const matches = (value) => !term || Boolean(value?.toLowerCase().includes(term));
			const plans = category === "all" || category === "plans";
			const tasks = plans && props.availability.list && props.error === void 0 ? props.result?.tasks ?? [] : [];
			const grouped = groupFiles(!props.files?.unavailable ? props.files?.files ?? [] : [], category).flatMap((group) => group.rows);
			const history = category === "search" && !props.searches?.unavailable ? props.searches?.searches ?? [] : [];
			const hit = callId === void 0 ? void 0 : history.find((entry) => entry.callId === callId);
			const opened = (entry) => entry.mode === "web_fetch" && entry.error === void 0 && entry.opened !== void 0;
			const queries = callId === void 0 ? [...history.filter((entry) => !opened(entry)), ...history.filter(opened)] : [];
			const items = !term ? grouped : grouped.filter((file) => matches(file.path) || matches(file.description));
			const links = tasks.filter((task) => matches(task.title) || matches(task.id));
			const searches = queries.filter((entry) => matches(entry.query) || matches(entry.opened) || entry.files.some(matches) || entry.sources.some((source) => matches(source.title) || matches(source.url)));
			const paths = hit?.files.filter(matches) ?? [];
			const sources = hit?.sources.filter((source) => matches(source.title) || matches(source.url)) ?? [];
			const total = hit ? hit.files.length + hit.sources.length : grouped.length + tasks.length + history.length;
			const count = hit ? paths.length + sources.length : items.length + links.length + searches.length;
			const bounds = pageBounds(count, navigation);
			const slice = (rows, offset = 0) => rows.slice(Math.max(0, bounds.start - offset), Math.max(0, bounds.end - offset));
			const pageFiles = slice(items);
			const pageTasks = slice(links, items.length);
			const pageHistory = hit ? [{
				...hit,
				files: slice(paths),
				sources: slice(sources, paths.length)
			}] : slice(searches);
			return {
				...bounds,
				count,
				total,
				hit,
				expired: callId !== void 0 && !hit,
				noMatch: Boolean(term) && count === 0,
				showPlans: plans && (pageTasks.length > 0 || !term && tasks.length === 0),
				showFiles: pageFiles.length > 0 || !term && grouped.length === 0,
				files: props.files && {
					...props.files,
					files: pageFiles
				},
				searches: props.searches && {
					...props.searches,
					searches: pageHistory
				},
				result: props.result && {
					...props.result,
					tasks: pageTasks
				}
			};
		}
		/** Flat category overview, with secondary pages for longer lists and search results. */
		function ProjectOpsPanel(props) {
			const { t, open, anchorName, panelRef, navigation, error, busy, availability, onRefresh, onClose, onOpen } = props;
			if (!open) return null;
			const preview = {
				available: availability.preview,
				reason: availability.previewReason ?? t("unavailable.preview")
			};
			const category = props.category ?? "all";
			const view = panelView(props);
			const { result, count } = view;
			const page = navigation?.page;
			const hasFiles = props.files && !props.files.unavailable;
			const hasCount = category === "search" ? props.searches && !props.searches.unavailable : category === "plans" ? props.result : category === "all" ? props.result || hasFiles : hasFiles;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("section", {
				ref: panelRef,
				className: styles.menu,
				style: anchorName === void 0 ? void 0 : { "--po-anchor-name": anchorName },
				role: "dialog",
				"aria-label": t("title"),
				tabIndex: -1,
				"aria-busy": busy || Boolean(props.fileBusy) || category === "search" && Boolean(props.searchBusy),
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: styles.body,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
							className: styles.header,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
									className: styles.headerTitle,
									children: page ? t(`category.${category}`) : t("title")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: styles.headerCount,
									"aria-live": "polite",
									children: hasCount && !view.expired ? t("count", { count }) : ""
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: styles.iconButton,
									"aria-label": t("refresh"),
									title: t("refresh"),
									onClick: onRefresh,
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRefreshOutlineRegular, {
										size: 16,
										className: busy || props.fileBusy ? styles.spin : void 0
									})
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: styles.iconButton,
									"aria-label": t("close"),
									title: t("close"),
									onClick: onClose,
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCloseOutlineRegular, { size: 16 })
								})
							]
						}),
						page && navigation ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: styles.back,
							"data-po-focus": "back",
							onClick: navigation.back,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Arrow, { back: true }), t("list.back")]
						}), !view.expired && (view.total > 12 || page.query) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							className: styles.filter,
							"aria-label": t("list.filter"),
							placeholder: t("list.filter"),
							value: page.query,
							onChange: (event) => navigation.filter(event.currentTarget.value)
						}) : null] }) : props.onCategory ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("nav", {
							className: styles.categories,
							"aria-label": t("categories"),
							onKeyDown: (event) => {
								const offset = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
								if (!offset) return;
								const buttons = [...event.currentTarget.querySelectorAll("button")];
								const next = buttons[(buttons.indexOf(event.target) + offset + buttons.length) % buttons.length];
								event.preventDefault();
								next?.focus();
								next?.click();
							},
							children: [
								"all",
								"plans",
								"search",
								...FILE_CATEGORIES
							].map((kind) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: styles.chip,
								"aria-pressed": category === kind,
								onClick: () => {
									props.onCategory?.(kind);
								},
								children: t(`category.${kind}`)
							}, kind))
						}) : null,
						view.expired || view.noMatch ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: styles.notice,
							role: "status",
							children: t(view.expired ? "list.expired" : "list.none")
						}) : category === "search" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SearchHistoryView, {
							...props,
							searches: view.searches,
							original: view.hit
						}) : null,
						view.showFiles ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(DeliveredFileGroups, {
							...props,
							files: view.files,
							allFiles: props.files
						}) : null,
						view.showPlans ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
							className: styles.group,
							children: [
								props.files && (!page || category === "all") ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
									className: styles.groupTitle,
									children: t("category.plans")
								}) : null,
								!availability.list ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(UnavailableNotice, {
									text: availability.listReason ?? t("unavailable.list"),
									detail: t("unavailable.listDetail")
								}) : null,
								availability.list && error !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: classNames(styles.notice, styles.noticeError),
									role: "alert",
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconInspectOutlineRegular, { size: 16 }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("errorDetail", { error }) }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: classNames(styles.action, styles.noticeAction),
											onClick: onRefresh,
											children: t("retry")
										})
									]
								}) : null,
								availability.list && error === void 0 && result === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: styles.skeleton,
									role: "status",
									"aria-label": t("loading"),
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: classNames(styles.skeletonLine, styles.skeletonLineShort) }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: styles.skeletonLine }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: classNames(styles.skeletonLine, styles.skeletonLineShort) })
									]
								}) : null,
								availability.list && error === void 0 && result !== void 0 && result.tasks.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: styles.notice,
									role: "status",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconArchiveOutlineRegular, { size: 16 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("empty") })]
								}) : null,
								availability.list && error === void 0 && result !== void 0 && result.tasks.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
									className: styles.list,
									children: result.tasks.map((task) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ProjectOpsRow, {
										t,
										task,
										preview,
										onOpen
									}, task.id))
								}) : null,
								availability.list && error === void 0 && result?.truncated === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: styles.notice,
									children: t("truncated")
								}) : null
							]
						}) : null,
						view.more && navigation ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Drill, {
							label: t("list.all"),
							count,
							focusKey: "all",
							onClick: () => navigation.enter()
						}) : null,
						page && navigation && view.pages > 1 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: styles.pager,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: styles.action,
									"data-po-focus": "previous",
									disabled: view.index === 0,
									onClick: () => navigation.select(view.index - 1, "previous"),
									children: t("list.previous")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									"aria-live": "polite",
									children: [
										view.index + 1,
										" / ",
										view.pages
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: styles.action,
									"data-po-focus": "next",
									disabled: view.index + 1 === view.pages,
									onClick: () => navigation.select(view.index + 1, "next"),
									children: t("list.next")
								})
							]
						}) : null
					]
				})
			});
		}
		//#endregion
		//#region src/client/session-read.ts
		/**
		* The read that belongs to this session, if any.
		* @param read - the last read of any session.
		* @param sessionId - the session the panel is showing now.
		* @returns the read, or `undefined` when it belongs to another session.
		*/
		function readFor(read, sessionId) {
			return read?.sessionId === sessionId ? read : void 0;
		}
		/**
		* The state at the start of a read: keep this session's last successful result
		* so its rows stay mounted, and drop an error or another session's data.
		* @param previous - the last read of any session.
		* @param sessionId - the session being read.
		* @returns the state while the read is in flight.
		*/
		function beginRead(previous, sessionId) {
			return previous?.sessionId === sessionId && previous.result !== void 0 ? {
				sessionId,
				result: previous.result
			} : { sessionId };
		}
		/**
		* The state after a failed read: this session keeps its last successful rows
		* next to the error; another session starts with the error only.
		* @param previous - the last read of any session.
		* @param sessionId - the session that failed.
		* @param error - the failure detail.
		* @returns the state with the error and, on the same session, the old rows.
		*/
		function failRead(previous, sessionId, error) {
			return previous?.sessionId === sessionId && previous.result !== void 0 ? {
				sessionId,
				result: previous.result,
				error
			} : {
				sessionId,
				error
			};
		}
		//#endregion
		//#region src/client/ProjectOpsAction.tsx
		/**
		* Stateful half of the Project Ops header action.
		*
		* Owns what the presentational tree must not: the bounded read of the session
		* workspace, opening and dismissal, and keyboard traversal between the trigger
		* and the panel. The panel is portaled to the document body because the session
		* header is a clipping column that the right sidebar borders or overlaps, so an
		* in-place popover is cut off or covered there; CSS anchor positioning follows
		* the trigger without a JavaScript geometry hook.
		*/
		/** Keyboard-reachable controls inside the panel, in document order. */
		const FOCUSABLE = "button:not(:disabled):not([tabindex=\"-1\"]), input:not(:disabled), a[href], [tabindex]:not([tabindex=\"-1\"])";
		/**
		* Render the header action.
		* @param props - locale seat, session id, and the injected read/preview face.
		* @returns the trigger plus, while open, the portaled panel.
		*/
		function ProjectOpsAction({ t, surface, list, open, files, search, watchFiles, openFile, revealFile, sessionId }) {
			const [expanded, setExpanded] = (0, react.useState)(false);
			const [reload, setReload] = (0, react.useState)(0);
			const [taskData, setTaskData] = (0, react.useState)();
			const [busy, setBusy] = (0, react.useState)(false);
			const [category, setCategory] = (0, react.useState)("all");
			const [fileData, setFileData] = (0, react.useState)();
			const [fileBusy, setFileBusy] = (0, react.useState)(false);
			const [searchData, setSearchData] = (0, react.useState)();
			const [searchBusy, setSearchBusy] = (0, react.useState)(false);
			const [fileReload, setFileReload] = (0, react.useState)(0);
			const [openingFile, setOpeningFile] = (0, react.useState)();
			const [openError, setOpenError] = (0, react.useState)();
			const [revealing, setRevealing] = (0, react.useState)();
			const [revealError, setRevealError] = (0, react.useState)();
			const fileOpenController = (0, react.useRef)();
			const revealController = (0, react.useRef)();
			const taskRead = readFor(taskData, sessionId);
			const fileRead = readFor(fileData, sessionId);
			const result = taskRead?.result;
			const error = taskRead?.error;
			const fileResult = fileRead?.result;
			const fileError = fileRead?.error;
			const searchRead = readFor(searchData, sessionId);
			const searchResult = searchRead?.result;
			const searchError = searchRead?.error;
			const availability = surface();
			const canList = availability.list;
			const rootRef = (0, react.useRef)(null);
			const triggerRef = (0, react.useRef)(null);
			const panelRef = (0, react.useRef)(null);
			const navigation = usePanelNavigation(panelRef, expanded, sessionId, category);
			const anchorName = `--po-anchor-${(0, react.useId)().replace(/[^A-Za-z0-9_-]/gu, "")}`;
			const anchorStyle = { "--po-anchor-name": anchorName };
			(0, react.useEffect)(() => {
				if (!expanded) return;
				if (!canList) {
					setTaskData({ sessionId });
					setBusy(false);
					return;
				}
				const controller = new AbortController();
				setBusy(true);
				setTaskData((previous) => beginRead(previous, sessionId));
				list(controller.signal).then((value) => {
					if (!controller.signal.aborted) {
						setTaskData({
							sessionId,
							result: value
						});
						setBusy(false);
					}
				}, (reason) => {
					if (controller.signal.aborted) return;
					setTaskData((previous) => failRead(previous, sessionId, reason instanceof Error ? reason.message : String(reason)));
					setBusy(false);
				});
				return () => {
					controller.abort();
				};
			}, [
				expanded,
				reload,
				canList,
				sessionId,
				list
			]);
			(0, react.useEffect)(() => {
				if (!expanded) return;
				return watchFiles(() => {
					setFileReload((value) => value + 1);
				});
			}, [
				expanded,
				sessionId,
				watchFiles
			]);
			(0, react.useEffect)(() => {
				if (!expanded || category === "search") return;
				const controller = new AbortController();
				setFileBusy(true);
				setFileData((previous) => beginRead(previous, sessionId));
				files(controller.signal).then((value) => {
					if (!controller.signal.aborted) {
						setFileData({
							sessionId,
							result: value
						});
						setFileBusy(false);
					}
				}, (reason) => {
					if (!controller.signal.aborted) {
						setFileData((previous) => failRead(previous, sessionId, reason instanceof Error ? reason.message : String(reason)));
						setFileBusy(false);
					}
				});
				return () => {
					controller.abort();
				};
			}, [
				expanded,
				category,
				reload,
				fileReload,
				files,
				sessionId
			]);
			(0, react.useEffect)(() => {
				if (!expanded || category !== "search") return;
				const controller = new AbortController();
				setSearchBusy(true);
				setSearchData((previous) => beginRead(previous, sessionId));
				search(controller.signal).then((value) => {
					if (!controller.signal.aborted) {
						setSearchData({
							sessionId,
							result: value
						});
						setSearchBusy(false);
					}
				}, (reason) => {
					if (!controller.signal.aborted) {
						setSearchData((previous) => failRead(previous, sessionId, reason instanceof Error ? reason.message : String(reason)));
						setSearchBusy(false);
					}
				});
				return () => {
					controller.abort();
				};
			}, [
				expanded,
				category,
				reload,
				fileReload,
				search,
				sessionId
			]);
			(0, react.useEffect)(() => {
				setOpeningFile(void 0);
				setOpenError(void 0);
				setRevealing(void 0);
				setRevealError(void 0);
				return () => {
					fileOpenController.current?.abort();
					revealController.current?.abort();
				};
			}, [expanded, sessionId]);
			(0, _deepseek_ai_dsh_client_ui_primitives.useDismissOnOutsidePointer)(rootRef, expanded, setExpanded, panelRef);
			const close = (0, react.useCallback)(() => {
				setExpanded(false);
				triggerRef.current?.focus();
			}, []);
			const openDocument = (0, react.useCallback)((task, file) => {
				open(task, file);
				setExpanded(false);
				triggerRef.current?.focus();
			}, [open]);
			const openDeliveredFile = (0, react.useCallback)((path) => {
				fileOpenController.current?.abort();
				const controller = new AbortController();
				fileOpenController.current = controller;
				setOpeningFile(path);
				setOpenError(void 0);
				openFile(path, controller.signal).then(() => {
					if (!controller.signal.aborted) close();
				}, (reason) => {
					if (controller.signal.aborted) return;
					setOpenError({
						path,
						outcome: reason instanceof FileError ? reason.outcome : "failed",
						message: reason instanceof Error ? reason.message : String(reason)
					});
				}).finally(() => {
					if (!controller.signal.aborted) setOpeningFile(void 0);
				});
			}, [openFile, close]);
			const revealDeliveredFile = (0, react.useCallback)((path) => {
				revealController.current?.abort();
				const controller = new AbortController();
				revealController.current = controller;
				setRevealing(path);
				setRevealError(void 0);
				revealFile(path, controller.signal).then(() => {
					if (!controller.signal.aborted) setRevealing(void 0);
				}, (reason) => {
					if (controller.signal.aborted) return;
					setRevealing(void 0);
					setRevealError({
						path,
						outcome: reason instanceof RevealError ? reason.outcome : "failed",
						message: reason instanceof Error ? reason.message : String(reason)
					});
				});
			}, [revealFile]);
			const onKeyDown = (event) => {
				if (!expanded) return;
				const trigger = triggerRef.current;
				if (event.key === "Escape") {
					event.preventDefault();
					event.stopPropagation();
					if (navigation.page) navigation.back();
					else close();
					return;
				}
				const panel = panelRef.current;
				/* v8 ignore next -- both refs are attached while the open panel renders. */
				if (event.key !== "Tab" || trigger === null || panel === null) return;
				const focusable = [...panel.querySelectorAll(FOCUSABLE)];
				if (event.target === trigger) {
					if (event.shiftKey) return;
					event.preventDefault();
					focusable[0]?.focus();
				} else if (event.shiftKey ? event.target === focusable[0] : event.target === focusable.at(-1)) {
					event.preventDefault();
					trigger.focus();
				}
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				ref: rootRef,
				onKeyDown,
				className: styles.root,
				style: anchorStyle,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ProjectOpsTrigger, {
					t,
					open: expanded,
					count: result === void 0 && fileResult === void 0 ? void 0 : (result?.tasks.length ?? 0) + (fileResult?.files.length ?? 0),
					triggerRef,
					onToggle: () => {
						setExpanded((value) => !value);
					}
				}), expanded ? (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ProjectOpsPanel, {
					t,
					open: true,
					anchorName,
					panelRef,
					navigation,
					result,
					error,
					busy,
					availability,
					onRefresh: () => {
						setReload((value) => value + 1);
					},
					onClose: close,
					onOpen: openDocument,
					category,
					onCategory: setCategory,
					files: fileResult,
					fileError,
					fileBusy,
					openingFile,
					openError,
					onOpenFile: openDeliveredFile,
					revealing,
					revealError,
					onRevealFile: revealDeliveredFile,
					searches: searchResult,
					searchError,
					searchBusy
				}), document.body) : null]
			});
		}
		//#endregion
		//#region src/search-history.ts
		/**
		* Browser-safe view of the native search results Project Ops records.
		*
		* Only structured tool metadata is stored: glob `meta.paths`, grep
		* `meta.files[].path`, web_search `meta.sources[]` (title/url) and a successful
		* web_fetch `meta.url`. Hit lines, snippets and page bodies never leave the
		* event log, and free text is never parsed back into files.
		*/
		/** Projection key registered beside the delivered-files projection. */
		const SEARCH_PROJECTION = "missherProjectOpsSearch";
		/** The native tools whose structured result metadata is recorded. */
		const SEARCH_MODES = [
			"glob",
			"grep",
			"web_search",
			"web_fetch",
			"session_search",
			"session_event_search"
		];
		/** Bounded retention: search history never crowds out delivered files. */
		const SEARCH_LIMITS = {
			searches: 50,
			files: 100,
			sources: 50,
			error: 300
		};
		/** Whether a value names one of the recorded search modes. */
		function isSearchMode(value) {
			return typeof value === "string" && SEARCH_MODES.includes(value);
		}
		/** An http(s) URL, or undefined for every other scheme and malformed value. */
		function safeHttpUrl(value) {
			if (typeof value !== "string" || value.length === 0 || value.length > 4096) return void 0;
			try {
				const url = new URL(value);
				return url.protocol === "http:" || url.protocol === "https:" ? url.href : void 0;
			} catch {
				return;
			}
		}
		const validText = (value, max) => typeof value === "string" && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value);
		function isSource(value) {
			if (typeof value !== "object" || value === null) return false;
			const source = value;
			return validText(source.title, 1e3) && safeHttpUrl(source.url) !== void 0;
		}
		function isEntry(value) {
			if (typeof value !== "object" || value === null) return false;
			const entry = value;
			return typeof entry.callId === "string" && entry.callId.length <= 200 && isSearchMode(entry.mode) && validText(entry.query, 4e3) && Array.isArray(entry.files) && entry.files.length <= SEARCH_LIMITS.files && entry.files.every((path) => validText(path, 4096)) && Array.isArray(entry.sources) && entry.sources.length <= SEARCH_LIMITS.sources && entry.sources.every(isSource) && (entry.opened === void 0 || safeHttpUrl(entry.opened) !== void 0) && typeof entry.total === "number" && Number.isFinite(entry.total) && typeof entry.truncated === "boolean" && (entry.error === void 0 || validText(entry.error, SEARCH_LIMITS.error)) && typeof entry.time === "number" && Number.isFinite(entry.time);
		}
		/** Missing or incompatible search projections are unavailable, not an empty history. */
		function isSearchHistory(value) {
			if (typeof value !== "object" || value === null) return false;
			const history = value;
			return typeof history.truncated === "boolean" && Array.isArray(history.searches) && history.searches.length <= SEARCH_LIMITS.searches && history.searches.every(isEntry);
		}
		//#endregion
		//#region src/client/index.tsx
		/**
		* Required client services: only the slot registry and the dictionaries.
		*
		* The file remotes and the native preview stay optional: a cordis 4.x plugin
		* `inject` entry is a hard activation requirement, so listing them here would
		* remove the whole Project Ops entry from a Host that lacks one of them.
		*/
		const inject = ["slots", "locale"];
		/** Optional native services, named exactly as the kernel names them. */
		const OPTIONAL_SERVICES = [
			"remote.workspaceFiles",
			"sidebarRight",
			"remote.session",
			"sessions"
		];
		/** Whether a live service actually exposes every method this panel calls. */
		function hasMethods(service, members) {
			if (typeof service !== "object" || service === null) return false;
			const face = service;
			return members.every((member) => typeof face[member] === "function");
		}
		/**
		* Optional-service accessor of one plugin activation.
		*
		* `ctx.get(name)` is the kernel's documented accessor **without the inject
		* requirement**: it looks the service up by its full name in the isolate store
		* (so the nested service's own name, `remote.workspaceFiles`, is the key), and
		* its strict default returns `undefined` while the providing fiber is inactive.
		* Reading the nested property off `ctx.remote` instead goes through the
		* namespace accessor, which requires that exact name to be injected and throws
		* `cannot get property "remote.workspaceFiles" without inject` otherwise — the
		* failure that removed the whole Project Ops entry from the official alpha.5
		* Web build.
		*
		* Nothing is cached here: a deactivated provider must not keep reporting as
		* available, and the kernel already answers that question per call.
		*/
		function optionalServices(ctx) {
			return { 
			/** The service, or `undefined` when this Host does not currently provide it. */
get(name) {
				return ctx.get(name);
			} };
		}
		/** One bounded read at a time, four requests in flight at most. */
		const READ_CONCURRENCY = 4;
		/** More task directories than this are not read; the panel reports the truncation. */
		const TASK_LIMIT = 100;
		/** Task directories carry a dated slug and a 16-hex revision suffix. */
		const TASK_DIRECTORY = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]{1,48}-[a-f0-9]{16}$/u;
		/**
		* Register the dictionaries, the stylesheet and the session-header action.
		* @param ctx - client root context.
		*/
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en
			}));
			installStyles(ctx);
			const optional = optionalServices(ctx);
			const workspaceFiles = () => {
				const service = optional.get("remote.workspaceFiles");
				return hasMethods(service, ["list", "readBytes"]) ? service : void 0;
			};
			const preview = () => {
				const service = optional.get("sidebarRight");
				return hasMethods(service, ["openResource"]) ? service : void 0;
			};
			ctx.effect(() => ctx.slots.inject("conversation.session.header.actions", () => ctx.slots.register({
				name: "conversation.session.header.actions",
				id: "@missher/dsh-project-ops",
				locale: NS,
				order: 140,
				inject: (sessionId) => ({
					surface: () => ({
						list: workspaceFiles() !== void 0,
						preview: preview() !== void 0
					}),
					async files(signal) {
						const remote = optional.get("remote.session");
						if (typeof remote?.projections !== "function") return {
							files: [],
							truncated: false,
							unavailable: true
						};
						const response = await remote.projections({ sessionId }, signal);
						if (!response.ok) throw new Error(response.error?.message ?? "File history unavailable");
						const value = response.value?.kind === "sequenced" ? response.value.values[FILES_PROJECTION] : void 0;
						return isDeliveredFiles(value) ? value : {
							files: [],
							truncated: false,
							unavailable: true
						};
					},
					async search(signal) {
						const remote = optional.get("remote.session");
						if (typeof remote?.projections !== "function") return {
							searches: [],
							truncated: false,
							unavailable: true
						};
						const response = await remote.projections({ sessionId }, signal);
						if (!response.ok) throw new Error(response.error?.message ?? "Search history unavailable");
						const value = response.value?.kind === "sequenced" ? response.value.values[SEARCH_PROJECTION] : void 0;
						return isSearchHistory(value) ? value : {
							searches: [],
							truncated: false,
							unavailable: true
						};
					},
					watchFiles(changed) {
						const projections = optional.get("sessions")?.binding?.(sessionId)?.session.projections;
						const subscriptions = [FILES_PROJECTION, SEARCH_PROJECTION].map((key) => {
							try {
								return projections?.faceOf(key).subscribe(changed);
							} catch {
								return;
							}
						}).filter((off) => typeof off === "function");
						return () => {
							for (const off of subscriptions) off();
						};
					},
					async openFile(path, signal) {
						const sidebar = preview();
						if (!sidebar) throw new Error("Native file preview unavailable");
						const files = optional.get("remote.workspaceFiles");
						if (typeof files?.stat !== "function") throw new Error("File availability check unavailable");
						const response = await files.stat(sessionId, path, signal);
						if (!response.ok) {
							const failure = classifyHostFileFailure(response.error);
							throw failure === void 0 ? new Error(response.error.message) : new FileError(failure, response.error.message);
						}
						signal.throwIfAborted();
						sidebar.openResource(sessionFileAddress(sessionId, path));
					},
					async revealFile(path, signal) {
						const session = optional.get("remote.session");
						const files = optional.get("remote.workspaceFiles");
						await revealFileLocation({
							...session === void 0 ? {} : { session },
							...files === void 0 ? {} : { files }
						}, sessionId, path, signal);
					},
					async list(signal) {
						const files = workspaceFiles();
						if (files === void 0) throw new Error("the workspace-files remote (remote.workspaceFiles.list/readBytes) is unavailable on this Host");
						const root = await files.list(sessionId, "docs/tasks", signal);
						if (!root.ok) {
							if (root.error.code === "workspace-file/not-found") return {
								tasks: [],
								truncated: false
							};
							throw new Error(root.error.message);
						}
						const dirs = root.value.entries.filter((row) => row.type === "directory" && TASK_DIRECTORY.test(row.name)).reverse();
						const tasks = [];
						const selected = dirs.slice(0, TASK_LIMIT);
						let cursor = 0;
						await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, selected.length) }, async () => {
							while (cursor < selected.length) {
								const index = cursor++;
								const dir = selected[index];
								signal.throwIfAborted();
								const path = `docs/tasks/${dir.name}`;
								let plan = false;
								let ready = false;
								try {
									const children = await files.list(sessionId, path, signal);
									if (!children.ok) throw new Error(children.error.message);
									plan = children.value.entries.some((row) => row.type === "file" && row.name === "PLAN.md");
									ready = children.value.entries.some((row) => row.type === "file" && row.name === "READY.md");
									const read = async (file, exists) => {
										if (!exists) return void 0;
										const response = await files.readBytes(sessionId, `${path}/${file}`, { range: {
											offset: 0,
											length: 131072
										} }, signal);
										if (!response.ok || !response.value.eof) throw new Error("Document unavailable or too large");
										return new TextDecoder("utf-8", { fatal: true }).decode(response.value.data);
									};
									const planText = await read("PLAN.md", plan);
									const readyText = await read("READY.md", ready);
									const status = await documentStatus(dir.name, planText, readyText);
									tasks[index] = {
										id: dir.name,
										plan,
										ready,
										...status
									};
								} catch {
									signal.throwIfAborted();
									tasks[index] = {
										id: dir.name,
										plan,
										ready,
										delivery: "inspect"
									};
								}
							}
						}));
						return {
							tasks,
							truncated: root.value.truncated || dirs.length > TASK_LIMIT
						};
					},
					open: (task, file) => {
						preview()?.openResource(sessionFileAddress(sessionId, `docs/tasks/${task}/${file}`));
					}
				})
			}, ProjectOpsAction)));
		}
		//#endregion
		exports.OPTIONAL_SERVICES = OPTIONAL_SERVICES;
		exports.apply = apply;
		exports.inject = inject;
		exports.optionalServices = optionalServices;
		return module.exports;
	}
});
