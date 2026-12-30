import { a as ProjectOpsService, i as sourceSnapshot, n as PROJECT_OPS_AGENT_GUIDANCE_SECTION, o as MAX_MANIFEST_BYTES, r as SNAPSHOT_LIMITS, s as rust, t as PROJECT_OPS_AGENT_GUIDANCE } from "./agent-guidance-Cp4-k-bC.js";
import { a as isSearchMode, n as SEARCH_MODES, o as safeHttpUrl, r as SEARCH_PROJECTION, s as FILES_PROJECTION, t as SEARCH_LIMITS } from "./search-history-C2O3jWLn.js";
import { defineTool } from "@deepseek-ai/dsh-tools";
import * as hostFs from "@deepseek-ai/dsh-fs";
import { createHash, randomUUID } from "node:crypto";
import { posix, win32 } from "node:path";
import { z } from "zod";
//#region src/receipt-schema.ts
const RECEIPT_SCHEMA = {
	type: "object",
	additionalProperties: false,
	properties: {
		receiptVersion: {
			type: "integer",
			enum: [2, 3],
			required: true
		},
		executionId: { type: "string" },
		sourceDigest: { type: "string" },
		freshness: {
			type: "string",
			enum: [
				"stable",
				"changed",
				"unavailable"
			]
		},
		taskId: {
			type: "string",
			required: true
		},
		source: {
			type: "string",
			enum: [
				"package",
				"make",
				"just"
			],
			required: true
		},
		workspace: {
			type: "string",
			required: true
		},
		purpose: {
			type: "string",
			enum: [
				"test",
				"lint",
				"typecheck",
				"build",
				"format",
				"other"
			],
			required: true
		},
		manifestDigest: {
			type: "string",
			required: true
		},
		executionMode: {
			type: "string",
			enum: ["foreground", "background"],
			required: true
		},
		executorTool: { type: "string" },
		nestedCallId: {
			type: "string",
			required: true
		},
		jobId: { type: "string" },
		startedAt: {
			type: "string",
			required: true
		},
		durationMs: {
			type: "integer",
			required: true
		},
		outcome: {
			type: "string",
			enum: [
				"running",
				"succeeded",
				"failed",
				"blocked",
				"aborted",
				"unavailable"
			],
			required: true
		},
		exitCode: { type: "integer" }
	}
};
//#endregion
//#region src/task-documents.ts
const DOCUMENT_LIMIT = 131072;
const TASK_DIRECTORY = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]{1,48}-[a-f0-9]{16}$/u;
function digest(text) {
	return createHash("sha256").update(text).digest("hex");
}
function object(value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a document object");
	return value;
}
function text(value, label) {
	if (typeof value !== "string" || !value.trim() || value.length > 16e3 || value.includes("\0")) throw new Error(`Invalid ${label}: provide 1–16000 characters`);
	return value;
}
function texts(value, label, empty = false) {
	if (!Array.isArray(value) || value.length > 80 || !empty && value.length === 0) throw new Error(`Invalid ${label}: provide ${empty ? 0 : 1}–80 items`);
	return value.map((item) => text(item, label));
}
function parsePlan(value) {
	const row = object(value);
	const result = {
		title: text(row.title, "title"),
		requirements: text(row.requirements, "requirements"),
		design: text(row.design, "design"),
		steps: texts(row.steps, "steps"),
		acceptance: texts(row.acceptance, "acceptance"),
		progress: text(row.progress, "progress")
	};
	if (new Set(result.acceptance).size !== result.acceptance.length) throw new Error("Acceptance criteria must be unique");
	return result;
}
function parseReport(value, plan) {
	const row = object(value);
	if (!Array.isArray(row.checks) || row.checks.length !== plan.acceptance.length) throw new Error("Report every PLAN acceptance criterion exactly once");
	const checks = row.checks.map((item) => {
		const check = object(item);
		const criterion = text(check.criterion, "criterion");
		const status = check.status;
		if (status !== "reported-pass" && status !== "failed" && status !== "unverified") throw new Error("Check status must distinguish reported-pass, failed, and unverified");
		return {
			criterion,
			status,
			evidence: text(check.evidence, "evidence")
		};
	});
	if (new Set(checks.map((c) => c.criterion)).size !== checks.length || checks.some((c) => !plan.acceptance.includes(c.criterion))) throw new Error("Report criteria differ from PLAN");
	return {
		implementation: text(row.implementation, "implementation"),
		checks,
		artifacts: texts(row.artifacts, "artifacts", true),
		git: text(row.git, "git"),
		release: text(row.release, "release"),
		installation: text(row.installation, "installation"),
		limitations: texts(row.limitations, "limitations", true),
		rollback: text(row.rollback, "rollback")
	};
}
const bullets = (values) => values.length ? values.map((v) => `- ${v}`).join("\n") : "- 无";
function planBody(record) {
	const p = record.plan;
	return `# Project Ops · ${p.title}\n\n任务：${record.taskId}\n会话：${record.sessionId}\n创建调用：${record.originCallId}\n状态：${record.status}；修订：${record.revision}\n\n## 需求\n\n${p.requirements}\n\n## 方案\n\n${p.design}\n\n## 步骤\n\n${bullets(p.steps)}\n\n## 验收标准\n\n${bullets(p.acceptance)}\n\n## 实际进展与下一步\n\n${p.progress}\n\n${record.delivery ? `交付记录： [查看交付](./READY.md)；${record.delivery.verification}` : "尚未生成交付记录。生成方案后继续已授权开发，不增加审批步骤。"}\n`;
}
/** One atomic PLAN contains its complete restart state; the checksum detects manual edits. */
function encodePlan(record) {
	const body = planBody(record);
	const encoded = `[project-ops-v1]: <data:application/json;base64,${Buffer.from(JSON.stringify({
		record,
		bodyHash: digest(body)
	})).toString("base64")}>\n\n${body}`;
	if (Buffer.byteLength(encoded) > 131072) throw new Error("Task document exceeds 128 KiB");
	return encoded;
}
function decodePlan(content) {
	if (Buffer.byteLength(content) > 131072) throw new Error("Task document exceeds 128 KiB");
	const match = /^\[project-ops-v1\]: <data:application\/json;base64,([A-Za-z0-9+/=]+)>\n\n/u.exec(content);
	if (!match) throw new Error("Unmanaged PLAN: preserve manual content");
	const data = object(JSON.parse(Buffer.from(match[1], "base64").toString("utf8")));
	const raw = object(data.record);
	if (raw.format !== 1 || typeof raw.taskId !== "string" || !TASK_DIRECTORY.test(raw.taskId) || !Number.isSafeInteger(raw.revision) || Number(raw.revision) < 1 || ![
		"active",
		"failed",
		"cancelled",
		"reviewed"
	].includes(String(raw.status))) throw new Error("Invalid managed PLAN state");
	const record = {
		format: 1,
		taskId: raw.taskId,
		sessionId: text(raw.sessionId, "sessionId"),
		originCallId: text(raw.originCallId, "originCallId"),
		created: text(raw.created, "created"),
		revision: Number(raw.revision),
		status: raw.status,
		plan: parsePlan(raw.plan)
	};
	if (raw.previousReadyHash !== void 0) record.previousReadyHash = text(raw.previousReadyHash, "previousReadyHash");
	if (raw.delivery !== void 0) {
		const delivery = object(raw.delivery);
		record.delivery = {
			report: parseReport(delivery.report, record.plan),
			verification: text(delivery.verification, "verification"),
			readyHash: text(delivery.readyHash, "readyHash")
		};
	}
	const body = content.slice(match[0].length);
	if (data.bodyHash !== digest(body) || body !== planBody(record)) throw new Error("PLAN manually edited or inconsistent: preserve it and reconcile before retrying");
	return record;
}
function readyBody(record, report, verification) {
	return `# Project Ops · ${record.plan.title} · 交付记录\n\n任务：${record.taskId}\n会话：${record.sessionId}\n关联方案修订：${record.revision}\n[查看方案](./PLAN.md)\n\n本记录由当前开发会话显式提交；不是回复结束或命令退出自动判定。验收文字为会话报告，原生回执验证另列。文档生成不代表已发布、已安装或所有平台已通过。\n\n## 实现\n\n${report.implementation}\n\n## 验收报告\n\n${report.checks.map((c) => `- ${c.criterion}：${c.status}\n  证据：${c.evidence}`).join("\n")}\n\n## 原生回执验证\n\n${verification}\n\n## 产物\n\n${bullets(report.artifacts)}\n\n## Git\n\n${report.git}\n\n## 发布\n\n${report.release}\n\n## 安装\n\n${report.installation}\n\n## 未完成项与限制\n\n${bullets(report.limitations)}\n\n## 使用与回退\n\n${report.rollback}\n`;
}
/** READY carries enough checked metadata to recover a READY-first interrupted commit. */
function encodeReady(record, report, verification) {
	const body = readyBody(record, report, verification);
	const metadata = {
		planHash: digest(encodePlan(record)),
		reportHash: digest(JSON.stringify(report)),
		verification,
		bodyHash: digest(body)
	};
	return `[project-ops-ready-v1]: <data:application/json;base64,${Buffer.from(JSON.stringify(metadata)).toString("base64")}>\n\n${body}`;
}
/** Reuse only the exact generated record for this unchanged PLAN and delivery input. */
function recoverReady(content, record, report) {
	const match = /^\[project-ops-ready-v1\]: <data:application\/json;base64,([A-Za-z0-9+/=]+)>\n\n/u.exec(content);
	if (!match) return void 0;
	let data;
	try {
		data = object(JSON.parse(Buffer.from(match[1], "base64").toString("utf8")));
	} catch {
		return;
	}
	if (data.planHash !== digest(encodePlan(record)) || data.reportHash !== digest(JSON.stringify(report)) || typeof data.verification !== "string") return void 0;
	return content === encodeReady(record, report, data.verification) ? data.verification : void 0;
}
//#endregion
//#region src/document-input.ts
function fields(value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("请在 data 中提供方案或交付记录对象");
	return value;
}
function nonBlank(value, field) {
	if (typeof value !== "string" || !value.trim()) throw new Error(`data.${field} 需要非空文字`);
	return value;
}
function notes(value, field) {
	if (typeof value === "string") return value;
	if (Array.isArray(value) && value.length <= 80) return value.map((item) => nonBlank(item, field)).join("\n");
	if (value && typeof value === "object" && !Array.isArray(value)) {
		const entries = Object.entries(value);
		if (entries.length <= 80) return entries.map(([key, item]) => {
			return `${nonBlank(key, field)}: ${typeof item === "boolean" || typeof item === "number" ? String(item) : nonBlank(item, field)}`;
		}).join("\n");
	}
	throw new Error(`data.${field} 需要文字、文字列表或简短的分项说明`);
}
function stepText(value) {
	if (typeof value === "string") return value;
	const step = fields(value);
	if (Object.keys(step).some((key) => key !== "title" && key !== "state")) throw new Error("请将 data.steps 的每一步写成一条文字");
	const title = nonBlank(step.title, "steps");
	return step.state === void 0 ? title : `${title} (${nonBlank(step.state, "steps")})`;
}
function planInput(value, source) {
	const data = fields(value);
	if ("previous" in source) {
		const keys = Object.keys(data);
		if (!keys.length || keys.some((key) => !Object.hasOwn(source.previous, key))) throw new Error("请在 data 中只提供要更新的方案字段，例如 progress");
	}
	const row = {
		..."previous" in source ? source.previous : {
			title: source.slug,
			progress: "尚未记录进度"
		},
		...data
	};
	const steps = typeof row.steps === "string" ? [row.steps] : row.steps;
	return parsePlan({
		title: row.title,
		requirements: notes(row.requirements, "requirements"),
		design: notes(row.design, "design"),
		steps: Array.isArray(steps) && steps.length <= 80 ? steps.map(stepText) : steps,
		acceptance: typeof row.acceptance === "string" ? [row.acceptance] : row.acceptance,
		progress: notes(row.progress, "progress")
	});
}
function numberedCriteria(plan) {
	return plan.acceptance.map((criterion, i) => ({
		criterionIndex: i + 1,
		criterion
	}));
}
/** A recoverable request for missing evidence. Never infer a match by position. */
var CheckCoverageError = class extends Error {
	plan;
	constructor(plan) {
		super("Report every PLAN acceptance criterion exactly once");
		this.plan = plan;
	}
};
function reportInput(value, plan) {
	const row = fields(value);
	if (!Array.isArray(row.checks) || row.checks.length !== plan.acceptance.length) throw new CheckCoverageError(plan);
	const items = row.checks.map(fields);
	const refs = items.map(({ criterionIndex: index, criterion }) => {
		if (index !== void 0 && (typeof index !== "number" || !Number.isInteger(index) || index < 1 || index > plan.acceptance.length)) throw new CheckCoverageError(plan);
		if (criterion !== void 0 && typeof criterion !== "string") throw new CheckCoverageError(plan);
		return [index, criterion];
	});
	const order = rust("coverage", [plan.acceptance, refs]);
	if (order === null) throw new CheckCoverageError(plan);
	const remaining = new Set(plan.acceptance);
	const checks = items.map((check, i) => {
		const [index, text] = refs[i];
		const criterion = order ? plan.acceptance[order[i]] : index === void 0 ? text : plan.acceptance[index - 1];
		if (criterion === void 0 || text !== void 0 && text !== criterion || !remaining.delete(criterion)) throw new CheckCoverageError(plan);
		return {
			...check,
			criterion
		};
	});
	return parseReport({
		...row,
		checks,
		git: notes(row.git, "git"),
		release: notes(row.release, "release"),
		installation: notes(row.installation, "installation")
	}, plan);
}
//#endregion
//#region src/document-store.ts
/** Filesystem operations use the Host provider, policy, observation guard, and atomic writes. */
var DocumentStore = class {
	ctx;
	busy = /* @__PURE__ */ new Set();
	constructor(ctx) {
		this.ctx = ctx;
	}
	owner(exec) {
		const session = exec.agent?.session;
		if (!session?.id || !session.header.cwd) throw new Error("Task documents require an owning Host Session and workspace");
		return {
			sessionId: session.id,
			cwd: session.header.cwd
		};
	}
	async target(path, exec) {
		const { cwd } = this.owner(exec);
		const parts = path.split("/");
		for (let i = 1; i <= parts.length; i++) if ((await this.ctx.fs.lstat(parts.slice(0, i).join("/"), { cwd }, exec.signal))?.type === "symlink") throw new Error("Task document paths must not contain symlinks");
		const root = await this.ctx.fs.resolve(".", {
			cwd,
			signal: exec.signal
		});
		const target = await this.ctx.fs.resolve(path, {
			cwd,
			signal: exec.signal
		});
		if (!this.ctx.fs.contains(root, target)) throw new Error("Task document escaped Session workspace");
		return target;
	}
	path(taskId, file) {
		if (!TASK_DIRECTORY.test(taskId)) throw new Error("Invalid task directory identifier");
		return `docs/tasks/${taskId}/${file}`;
	}
	async read(path, exec) {
		const target = await this.target(path, exec);
		const before = await this.ctx.fs.stat(target, exec.signal);
		if (before === void 0) {
			this.ctx.emit("fs/observed", target, { kind: "absent" }, exec);
			return {
				target,
				content: void 0,
				version: void 0
			};
		}
		if (before.type !== "file" || (before.size ?? 0) > 131072) throw new Error("Task document must be a regular file under 128 KiB");
		const content = new TextDecoder("utf-8", { fatal: true }).decode(await this.ctx.fs.readBytes(target, exec.signal, DOCUMENT_LIMIT));
		if ((await this.ctx.fs.stat(target, exec.signal))?.version !== before.version) throw new Error("Task document changed during read; retry");
		this.ctx.emit("fs/observed", target, {
			kind: "present",
			version: before.version
		}, exec);
		return {
			target,
			content,
			version: before.version
		};
	}
	async write(path, content, before, exec) {
		exec.signal.throwIfAborted();
		if (Buffer.byteLength(content) > 131072) throw new Error("Task document exceeds 128 KiB");
		const target = await this.target(path, exec);
		if (target.targetKey !== before.target.targetKey) throw new Error("Task path changed before write");
		if (before.content === content) return;
		const expected = before.version === void 0 ? { kind: "createIfAbsent" } : {
			kind: "replaceIfVersion",
			version: before.version
		};
		const policyIntent = await this.ctx.waterfall("fs/write-intent", target, exec, () => void 0);
		if (policyIntent !== void 0 && JSON.stringify(policyIntent) !== JSON.stringify(expected)) throw new Error("Host file observation conflicts with document revision");
		const policy = this.ctx.get("sandboxPolicy");
		if (this.ctx.fs.sandboxMode !== void 0 && policy === void 0) throw new Error("Confining filesystem requires Host sandboxPolicy");
		const request = "isFsCreateMode" in hostFs ? {
			createMode: 420,
			expected
		} : expected;
		const outcome = await this.ctx.fs.writeText(target, content, request, exec.signal, policy?.resolve({ session: exec.agent.session }));
		this.ctx.emit("fs/observed", target, {
			kind: "present",
			version: outcome.version
		}, exec);
	}
	async list(exec) {
		exec.signal.throwIfAborted();
		const root = await this.target("docs/tasks", exec);
		const info = await this.ctx.fs.stat(root, exec.signal);
		exec.signal.throwIfAborted();
		if (info === void 0) return [];
		const rows = await this.ctx.fs.listDir(root, exec.signal);
		exec.signal.throwIfAborted();
		if (rows.length > 1e3) throw new Error("Task directory exceeds 1000 entries");
		const tasks = [];
		for (const row of rows) {
			if (row.type !== "directory" || !TASK_DIRECTORY.test(row.name)) continue;
			try {
				const task = await this.get(row.name, exec);
				if (task.record.sessionId === this.owner(exec).sessionId) tasks.push(this.summary(task.record, task.readyValid));
			} catch (error) {
				exec.signal.throwIfAborted();
				tasks.push({
					taskId: row.name,
					status: "unavailable",
					error: error instanceof Error ? error.message : String(error)
				});
			}
			exec.signal.throwIfAborted();
		}
		return tasks;
	}
	async get(taskId, exec) {
		const plan = await this.read(this.path(taskId, "PLAN.md"), exec);
		if (plan.content === void 0) throw new Error("Task PLAN not found");
		const record = decodePlan(plan.content);
		if (record.taskId !== taskId) throw new Error("PLAN directory identity mismatch");
		if (record.sessionId !== this.owner(exec).sessionId) throw new Error("Task belongs to another Host Session");
		const ready = await this.read(this.path(taskId, "READY.md"), exec);
		return {
			record,
			plan,
			ready,
			readyValid: record.delivery !== void 0 && ready.content !== void 0 && digest(ready.content) === record.delivery.readyHash
		};
	}
	summary(record, readyValid = false) {
		return {
			taskId: record.taskId,
			title: record.plan.title,
			revision: record.revision,
			status: record.status,
			planPath: this.path(record.taskId, "PLAN.md"),
			readyPath: readyValid ? this.path(record.taskId, "READY.md") : null,
			verification: record.delivery?.verification ?? "未验证",
			readyValid
		};
	}
	planSummary(record, readyValid = false) {
		return {
			...this.summary(record, readyValid),
			criteria: numberedCriteria(record.plan)
		};
	}
	async mutate(key, exec, fn) {
		const id = `${this.owner(exec).cwd}\0${key}`;
		if (this.busy.has(id)) throw new Error("Task write already in progress; inspect and retry");
		this.busy.add(id);
		try {
			return await fn();
		} finally {
			this.busy.delete(id);
		}
	}
	async begin(slug, value, exec) {
		slug = slug.replaceAll("_", "-").toLowerCase();
		if (!/^[a-z0-9][a-z0-9-]{0,47}$/u.test(slug)) throw new Error("slug must contain 1–48 lowercase letters, numbers, or hyphens");
		const owner = this.owner(exec);
		const plan = planInput(value, { slug });
		const suffix = digest(`${owner.sessionId}\0${exec.callId}`).slice(0, 16);
		const existing = (await this.list(exec)).find((row) => row.taskId.endsWith(`-${suffix}`));
		if (existing) {
			const saved = await this.get(existing.taskId, exec);
			if (JSON.stringify(saved.record.plan) !== JSON.stringify(plan)) throw new Error("Creation call already exists with different content; use update");
			return this.planSummary(saved.record, saved.readyValid);
		}
		const created = (/* @__PURE__ */ new Date()).toISOString();
		const taskId = `${created.slice(0, 10)}-${slug}-${suffix}`;
		return this.mutate(taskId, exec, async () => {
			const record = {
				format: 1,
				taskId,
				sessionId: owner.sessionId,
				originCallId: exec.callId,
				created,
				revision: 1,
				status: "active",
				plan
			};
			const path = this.path(taskId, "PLAN.md");
			const before = await this.read(path, exec);
			if (before.content !== void 0) throw new Error("Task directory already exists; inspect before retrying");
			await this.write(path, encodePlan(record), before, exec);
			return this.planSummary(record);
		});
	}
	async update(taskId, revision, value, status, exec) {
		return this.mutate(taskId, exec, async () => {
			const saved = await this.get(taskId, exec);
			const plan = planInput(value, { previous: saved.record.plan });
			const nextStatus = status ?? (saved.record.status === "reviewed" ? "active" : saved.record.status);
			if (saved.record.status === nextStatus && JSON.stringify(saved.record.plan) === JSON.stringify(plan) && !saved.record.delivery) return this.planSummary(saved.record);
			if (saved.record.revision !== revision) throw new Error("Stale task revision; read current PLAN before updating");
			if (saved.record.delivery && !saved.readyValid) throw new Error("READY manually edited or missing; preserve and reconcile it");
			const record = {
				...saved.record,
				plan,
				status: nextStatus,
				revision: revision + 1
			};
			if (record.delivery) record.previousReadyHash = record.delivery.readyHash;
			delete record.delivery;
			await this.write(this.path(taskId, "PLAN.md"), encodePlan(record), saved.plan, exec);
			return this.planSummary(record);
		});
	}
	async finish(taskId, revision, value, verification, exec) {
		return this.mutate(taskId, exec, async () => {
			const saved = await this.get(taskId, exec);
			if (saved.record.status === "cancelled" || saved.record.status === "failed") throw new Error("Failed or cancelled task must explicitly resume before delivery review");
			if (saved.record.delivery && !saved.readyValid) throw new Error("READY manually edited or missing; preserve and reconcile it");
			const stale = saved.record.revision !== revision;
			const retry = saved.record.delivery && revision === saved.record.revision - 1;
			if (stale && !retry) throw new Error("Stale task revision; read current PLAN before finishing");
			const report = reportInput(value, saved.record.plan);
			const prior = saved.record.delivery;
			if (prior && (retry || verification === prior.verification) && JSON.stringify(prior.report) === JSON.stringify(report)) return this.summary(saved.record, true);
			if (stale) throw new Error("Stale task revision; read current PLAN before finishing");
			verification = (saved.ready.content === void 0 ? void 0 : recoverReady(saved.ready.content, saved.record, report)) ?? verification;
			const ready = encodeReady(saved.record, report, verification);
			if (saved.ready.content !== void 0 && saved.ready.content !== ready && !saved.readyValid && digest(saved.ready.content) !== saved.record.previousReadyHash) throw new Error("Existing READY differs: preserve it and reconcile before delivery");
			const record = {
				...saved.record,
				status: "reviewed",
				revision: revision + 1,
				delivery: {
					report,
					verification,
					readyHash: digest(ready)
				}
			};
			await this.write(this.path(taskId, "READY.md"), ready, saved.ready, exec);
			await this.write(this.path(taskId, "PLAN.md"), encodePlan(record), saved.plan, exec);
			return this.summary(record, true);
		});
	}
};
//#endregion
//#region src/document-tools.ts
/** Explicit development-task lifecycle; no turn-end or shell-exit completion hook. */
function registerDocumentTools(ctx, service) {
	const store = new DocumentStore(ctx);
	ctx.tools.register(defineTool({
		name: "missher_project_ops_document_read",
		description: "Project Ops: list current Session development tasks, or read one PLAN and its checked READY. Read before resuming or retrying. Ordinary questions need no task documents.",
		parameters: { taskId: { type: "string" } },
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render: (_args, value) => [{
				type: "text",
				text: JSON.stringify(value, null, 2)
			}]
		},
		async execute(args, exec) {
			if (args.taskId === void 0) return { tasks: await store.list(exec) };
			const saved = await store.get(args.taskId, exec);
			return {
				...store.planSummary(saved.record, saved.readyValid),
				plan: { ...saved.record.plan },
				planMarkdown: saved.plan.content,
				readyMarkdown: saved.readyValid ? saved.ready.content : null
			};
		},
		presentCall: () => ({
			card: "generic",
			title: "项目文件 · 查看方案 / 查看交付"
		})
	}));
	ctx.tools.register(defineTool({
		name: "missher_project_ops_document_write",
		description: "Maintain a development PLAN or record a delivery review. Continue authorized work after begin. Update only changed fields. Explicitly resume failed/cancelled tasks with status active. For finish use each returned criterionIndex once. needs_checks means nothing was saved. Correct checks and resubmit. Evidence is a report only. Never pushes Git or calls a model.",
		parameters: {
			action: {
				type: "string",
				enum: [
					"begin",
					"update",
					"finish"
				],
				required: true
			},
			slug: {
				type: "string",
				description: "Begin only, 1-48 ASCII letters, digits or hyphens. Start with a letter or digit."
			},
			taskId: {
				type: "string",
				description: "Exact taskId returned by begin/read; required for update/finish."
			},
			expectedRevision: {
				type: "integer",
				description: "Revision read from PLAN, required for update/finish."
			},
			status: {
				type: "string",
				enum: [
					"active",
					"failed",
					"cancelled"
				],
				description: "Update only; cancellation/failure never means complete."
			},
			data: {
				type: "object",
				required: true,
				additionalProperties: true,
				description: "Begin with title, requirements, design, steps[], acceptance[] and progress. Update accepts a patch such as {\"progress\":\"Tests running\"}. Finish with implementation, checks[{criterionIndex (1-based) or exact criterion, status:reported-pass|failed|unverified, evidence}], artifacts[], git, release, installation, limitations[] and rollback. Use text unless marked []. No secrets."
			},
			verification: {
				type: "object",
				additionalProperties: false,
				properties: {
					changedFiles: {
						type: "array",
						items: { type: "string" },
						required: true
					},
					goal: {
						type: "string",
						enum: [
							"verify",
							"build",
							"all"
						],
						required: true
					},
					planDigest: {
						type: "string",
						required: true
					},
					receipts: {
						type: "array",
						items: RECEIPT_SCHEMA,
						required: true
					}
				},
				description: "Finish only: existing verification_gate arguments; missing evidence remains unverified."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render: (_args, value) => [{
				type: "text",
				text: JSON.stringify(value, null, 2)
			}],
			presentationMeta: (_args, value) => value.status === "needs_checks" ? "needs_checks" : null
		},
		async execute(args, exec) {
			if (args.action === "begin") {
				if (!args.slug && !args.data.title) throw new Error("请提供方案标题 data.title 或任务简称 slug");
				return store.begin(args.slug ?? "task", args.data, exec);
			}
			if (!args.taskId || !Number.isSafeInteger(args.expectedRevision) || args.expectedRevision < 1) throw new Error("taskId and expectedRevision from document_read are required");
			if (args.action === "update") return store.update(args.taskId, args.expectedRevision, args.data, args.status, exec);
			let verification = "未验证：未提供可核验的原生 Project Ops 回执；验收文字仅为会话报告。";
			if (args.verification !== void 0) {
				const gate = await service.gate(exec, {
					...args.verification,
					goal: args.verification.goal,
					receipts: args.verification.receipts
				});
				verification = `原生回执门：${gate.verdict}；planDigest=${gate.planDigest}；原因=${gate.reasonCodes.join(",") || "无"}。此结果核验文档写入前的源码快照，不代表发布、安装或其他平台通过。`;
			}
			try {
				return {
					...await store.finish(args.taskId, args.expectedRevision, args.data, verification, exec),
					recorded: true
				};
			} catch (error) {
				if (!(error instanceof CheckCoverageError)) throw error;
				return {
					status: "needs_checks",
					recorded: false,
					taskId: args.taskId,
					expectedRevision: args.expectedRevision,
					message: "未写入交付记录。请按下面的 criterionIndex 逐项填写 checks，每项一次。未验证的项目用 unverified 并说明原因，然后重新提交完整的 finish。",
					criteria: numberedCriteria(error.plan)
				};
			}
		},
		presentCall: (args) => ({
			card: "generic",
			title: `项目文件 · ${args.action === "finish" ? "记录交付" : "维护方案"}`
		}),
		presentResult: (_args, result) => !result.isError && result.meta === "needs_checks" ? {
			card: "generic",
			title: "项目文件 · 待补验收项",
			content: [{
				type: "text",
				text: "交付记录尚未保存，需按方案逐项核对。"
			}]
		} : void 0
	}));
}
//#endregion
//#region src/file-projection.ts
const MAX_FILES = 1e3;
const viewSchema$1 = z.object({
	files: z.array(z.object({
		path: z.string().min(1).max(4096),
		description: z.string().max(4e3).optional(),
		updatedAt: z.number().finite()
	})).max(MAX_FILES),
	truncated: z.boolean()
});
const record$3 = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
const validPath$1 = (path) => typeof path === "string" && path.trim() !== "" && path.length <= 4096 && !/[\u0000-\u001f]/u.test(path);
function deliveredFile(state, value, updatedAt) {
	const file = record$3(value);
	if (!validPath$1(file.path)) return;
	const paths = /^[a-z]:[\\/]|^\\\\/iu.test(file.path) || /^[a-z]:[\\/]|^\\\\/iu.test(state.cwd) ? win32 : posix;
	const path = paths.isAbsolute(file.path) || !state.cwd ? paths.normalize(file.path) : paths.resolve(state.cwd, file.path);
	if (!validPath$1(path)) return;
	return {
		path,
		updatedAt,
		...typeof file.description === "string" ? { description: file.description.slice(0, 4e3) } : {}
	};
}
const live = /* @__PURE__ */ new WeakMap();
const managed = /(?:^|[\\/])docs[\\/]tasks[\\/]\d{4}-\d{2}-\d{2}-[a-z0-9-]{1,48}-[a-f0-9]{16}[\\/](?:PLAN|READY)\.md$/u;
function merge(state, incoming) {
	let ordered = live.get(state.view);
	if (!ordered && state.view.files.length > 64 && incoming.length <= 2) {
		let files;
		let truncated = state.view.truncated;
		for (const file of incoming) {
			if (managed.test(file.path)) continue;
			files ??= state.view.files.slice();
			const at = files.findIndex((row) => row.path === file.path);
			if (at >= 0) {
				const old = files[at];
				if (file.description === void 0 && old.description !== void 0) file.description = old.description;
				files.splice(at, 1);
			} else if (files.length === MAX_FILES) {
				files.pop();
				truncated = true;
			}
			files.unshift(file);
		}
		return files ? {
			...state,
			view: {
				files,
				truncated
			}
		} : state;
	}
	if (!ordered) {
		ordered = /* @__PURE__ */ new Map();
		const previous = state.view.files;
		for (let i = previous.length - 1; i >= 0; i--) ordered.set(previous[i].path, previous[i]);
	}
	let truncated = state.view.truncated;
	let changed = false;
	for (const file of incoming) {
		if (managed.test(file.path)) continue;
		changed = true;
		const old = ordered.get(file.path);
		if (old) {
			ordered.delete(file.path);
			if (file.description === void 0 && old.description !== void 0) file.description = old.description;
		} else if (ordered.size === MAX_FILES) {
			ordered.delete(ordered.keys().next().value);
			truncated = true;
		}
		ordered.set(file.path, file);
	}
	if (!changed) return state;
	live.delete(state.view);
	const files = new Array(ordered.size);
	let end = files.length;
	for (const row of ordered.values()) files[--end] = row;
	const view = {
		files,
		truncated
	};
	live.set(view, ordered);
	return {
		...state,
		view
	};
}
/** Keep the Rust batch path for imports, without serializing incremental events. */
function addFiles(state, values, updatedAt) {
	if (!Number.isFinite(updatedAt)) return state;
	const incoming = [];
	for (const value of values) {
		const file = deliveredFile(state, value, updatedAt);
		if (file) incoming.push(file);
	}
	if (!incoming.length) return state;
	if (incoming.length <= 32) return merge(state, incoming);
	const previous = state.view.files;
	const index = rust("deliveries", {
		previous: previous.map((file) => file.path),
		incoming: incoming.map((file) => [file.path, file.description !== void 0]),
		limit: MAX_FILES
	});
	if (!index) return merge(state, incoming);
	live.delete(state.view);
	const rows = previous.concat(incoming);
	const files = index.rows.map(([i, d]) => {
		const current = rows[i];
		return d === i || rows[d].description === void 0 ? current : {
			...current,
			description: rows[d].description
		};
	});
	return {
		...state,
		view: {
			files,
			truncated: state.view.truncated || index.truncated
		}
	};
}
/** Reuses the Host's replay, checkpoint and live notification machinery. */
const definition = {
	key: FILES_PROJECTION,
	stateVersion: 1,
	stateSchema: z.object({
		cwd: z.string(),
		pending: z.record(z.string(), z.string()),
		view: viewSchema$1
	}),
	init: (header) => ({
		cwd: header.cwd ?? "",
		pending: {},
		view: {
			files: [],
			truncated: false
		}
	}),
	apply(state, event) {
		const data = record$3(event.data);
		if (String(event.type) === "workspace-root/change" && typeof data.cwd === "string") {
			const pending = { ...state.pending };
			for (const id of Object.keys(pending)) {
				const resolved = deliveredFile(state, { path: pending[id] }, event.time);
				if (resolved) pending[id] = resolved.path;
				else delete pending[id];
			}
			return {
				...state,
				cwd: data.cwd,
				pending
			};
		}
		if (String(event.type) === "deliverables/presented" && Array.isArray(data.files)) return addFiles(state, data.files, event.time);
		if (event.type === "tool/call" && (data.name === "write" || data.name === "edit" || data.name === "str_replace_editor") && typeof data.callId === "string" && typeof data.arguments === "string") {
			let args;
			try {
				args = record$3(JSON.parse(data.arguments));
			} catch {
				return state;
			}
			const path = data.name !== "str_replace_editor" ? args.file_path : [
				"create",
				"str_replace",
				"insert"
			].includes(String(args.command)) ? args.path : void 0;
			if (!validPath$1(path)) return state;
			return {
				...state,
				pending: {
					...state.pending,
					[data.callId]: path
				}
			};
		}
		if (event.type === "tool/result" && event.surfaceOp === "append") {
			const message = record$3(data.message);
			const callId = record$3(message.source).callId;
			if (typeof callId !== "string" || !Object.hasOwn(state.pending, callId)) return state;
			const pending = { ...state.pending };
			const path = record$3(data.meta).path ?? pending[callId];
			delete pending[callId];
			const next = {
				...state,
				pending
			};
			return message.isError === true ? next : addFiles(next, [{ path }], event.time);
		}
		if (event.type === "turn/end" && Object.keys(state.pending).length) return {
			...state,
			pending: {}
		};
		return state;
	},
	wire: {
		viewSchema: viewSchema$1,
		view: (state) => state.view
	}
};
function registerFileProjection(ctx) {
	ctx.inject(["sessionProjections"], async (inner) => {
		if (typeof inner.sessionProjections.register === "function") await inner.sessionProjections.register(definition);
	});
}
//#endregion
//#region src/search-projection.ts
const entrySchema = z.object({
	callId: z.string().min(1).max(200),
	mode: z.enum(SEARCH_MODES),
	query: z.string().max(4e3),
	files: z.array(z.string().min(1).max(4096)).max(SEARCH_LIMITS.files),
	sources: z.array(z.object({
		title: z.string().max(1e3),
		url: z.string().max(4096)
	})).max(SEARCH_LIMITS.sources),
	opened: z.string().max(4096).optional(),
	total: z.number().finite(),
	truncated: z.boolean(),
	error: z.string().max(SEARCH_LIMITS.error).optional(),
	time: z.number().finite()
});
const viewSchema = z.object({
	searches: z.array(entrySchema).max(SEARCH_LIMITS.searches),
	truncated: z.boolean()
});
const record$2 = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
const validPath = (value) => typeof value === "string" && value.trim() !== "" && value.length <= 4096 && !/[\u0000-\u001f]/u.test(value);
const absolutePath = (value) => /^[a-z]:[\\/]/iu.test(value) || value.startsWith("\\\\") || value.startsWith("/");
/** Resolve one Host result path: absolute stays, a workdir-relative hit uses the call-time cwd. */
function resolveHit(cwd, value) {
	if (!validPath(value)) return void 0;
	const paths = (absolutePath(value) ? /^[a-z]:[\\/]|^\\\\/iu.test(value) : /^[a-z]:[\\/]|^\\\\/iu.test(cwd)) ? win32 : posix;
	if (paths.isAbsolute(value)) return paths.normalize(value);
	if (cwd.length === 0 || !paths.isAbsolute(cwd)) return void 0;
	return paths.resolve(cwd, value);
}
/** Preserve Host order while carrying only keys across the Wasm boundary. */
function uniqueKeys(keys, limit) {
	const result = rust("unique", [keys, limit]);
	if (result) return result;
	const seen = /* @__PURE__ */ new Set();
	const keep = [];
	keys.forEach((key, i) => {
		if (seen.has(key)) return;
		seen.add(key);
		if (keep.length < limit) keep.push(i);
	});
	return [keep, seen.size];
}
function uniquePaths(cwd, values, grep) {
	const keys = [];
	let unresolved = false;
	for (const hit of values) {
		const value = grep ? record$2(hit).path : hit;
		const path = resolveHit(cwd, value);
		if (path !== void 0 && validPath(path)) keys.push(path);
		else if (validPath(value)) unresolved = true;
	}
	const [keep, total] = uniqueKeys(keys, SEARCH_LIMITS.files);
	return {
		paths: keep.map((i) => keys[i]),
		truncated: total > keep.length || unresolved
	};
}
function uniqueSources(values) {
	const candidates = [];
	for (const value of values) {
		const source = record$2(value);
		const url = safeHttpUrl(source.url);
		if (url === void 0 || url.length > 4096) continue;
		const title = typeof source.title === "string" && source.title.trim() !== "" ? source.title.slice(0, 1e3) : url;
		candidates.push({
			title,
			url
		});
	}
	const [keep, total] = uniqueKeys(candidates.map((source) => source.url), SEARCH_LIMITS.sources);
	return {
		sources: keep.map((i) => candidates[i]),
		total,
		truncated: total > keep.length
	};
}
/** The query text one native call carries. */
function queryOf(mode, args) {
	if (mode === "web_search") {
		const queries = Array.isArray(args.queries) ? args.queries.filter((query) => typeof query === "string" && query.trim() !== "") : [];
		return queries.length > 0 ? queries.join(", ").slice(0, 4e3) : void 0;
	}
	const query = mode === "glob" || mode === "grep" ? args.pattern : mode === "session_search" || mode === "session_event_search" ? args.query : args.url;
	return typeof query === "string" && query.trim() !== "" ? query.slice(0, 4e3) : void 0;
}
/** The failure detail carried by one tool result, bounded and never parsed as data. */
function errorOf(message) {
	return ((Array.isArray(message.content) ? message.content : []).map((part) => {
		const item = record$2(part);
		return typeof item.text === "string" ? item.text : "";
	}).join("\n").trim() || "search failed").slice(0, SEARCH_LIMITS.error);
}
/**
* Project one finished call into an entry. Unknown or malformed metadata is
* skipped instead of being guessed from text, a failed call never carries
* files or sources, and a non-2xx fetch is not an opened page.
*/
function entryOf(pending, callId, message, meta, time) {
	const base = {
		callId,
		mode: pending.mode,
		query: pending.query,
		files: [],
		sources: [],
		total: 0,
		truncated: false,
		time
	};
	if (message.isError === true) return {
		...base,
		error: errorOf(message)
	};
	if (pending.mode === "session_search" || pending.mode === "session_event_search") return base;
	const total = typeof meta.total === "number" && Number.isFinite(meta.total) ? meta.total : void 0;
	if (pending.mode === "glob" || pending.mode === "grep") {
		const grep = pending.mode === "grep";
		const hits = grep ? meta.files : meta.paths;
		if (!Array.isArray(hits) || grep && meta.shape !== "matches") return void 0;
		const { paths, truncated } = uniquePaths(pending.cwd, hits, grep);
		return {
			...base,
			files: paths,
			total: total ?? paths.length,
			truncated: meta.truncated === true || truncated
		};
	}
	if (pending.mode === "web_search") {
		if (!Array.isArray(meta.sources)) return void 0;
		const { sources, total: sourceTotal, truncated } = uniqueSources(meta.sources);
		return {
			...base,
			sources,
			total: sourceTotal,
			truncated: meta.truncated === true || truncated
		};
	}
	const opened = safeHttpUrl(meta.url);
	const status = meta.statusCode;
	if (opened === void 0 || typeof status !== "number" || !Number.isFinite(status) || status < 200 || status > 299) return void 0;
	return {
		...base,
		opened,
		total: 1,
		truncated: false
	};
}
/** Reuses the Host's replay, checkpoint and live notification machinery. */
const searchProjection = {
	key: SEARCH_PROJECTION,
	stateVersion: 1,
	stateSchema: z.object({
		cwd: z.string(),
		pending: z.record(z.string(), z.object({
			mode: z.enum(SEARCH_MODES),
			query: z.string().max(4e3),
			cwd: z.string()
		})),
		view: viewSchema
	}),
	init: (header) => ({
		cwd: header.cwd ?? "",
		pending: {},
		view: {
			searches: [],
			truncated: false
		}
	}),
	apply(state, event) {
		const data = record$2(event.data);
		if ((String(event.type) === "workspace-root/change" || String(event.type) === "working-directory/change") && typeof data.cwd === "string") return {
			...state,
			cwd: data.cwd
		};
		if (event.type === "tool/call" && isSearchMode(data.name) && typeof data.callId === "string" && typeof data.arguments === "string") {
			let args;
			try {
				args = record$2(JSON.parse(data.arguments));
			} catch {
				return state;
			}
			const query = queryOf(data.name, args);
			if (query === void 0) return state;
			return {
				...state,
				pending: {
					...state.pending,
					[data.callId]: {
						mode: data.name,
						query,
						cwd: state.cwd
					}
				}
			};
		}
		if (event.type === "tool/result" && event.surfaceOp === "append") {
			const message = record$2(data.message);
			const callId = record$2(message.source).callId;
			if (typeof callId !== "string" || !Object.hasOwn(state.pending, callId)) return state;
			const pending = state.pending[callId];
			const pendingNext = { ...state.pending };
			delete pendingNext[callId];
			const time = typeof event.time === "number" && Number.isFinite(event.time) ? event.time : 0;
			const entry = entryOf(pending, callId, message, record$2(data.meta), time);
			if (entry === void 0) return {
				...state,
				pending: pendingNext
			};
			const searches = [entry, ...state.view.searches].slice(0, SEARCH_LIMITS.searches);
			return {
				...state,
				pending: pendingNext,
				view: {
					searches,
					truncated: state.view.truncated || state.view.searches.length >= SEARCH_LIMITS.searches
				}
			};
		}
		if (event.type === "turn/end" && Object.keys(state.pending).length > 0) return {
			...state,
			pending: {}
		};
		return state;
	},
	wire: {
		viewSchema,
		view: (state) => state.view
	}
};
function registerSearchProjection(ctx) {
	ctx.inject(["sessionProjections"], async (inner) => {
		if (typeof inner.sessionProjections.register === "function") await inner.sessionProjections.register(searchProjection);
	});
}
//#endregion
//#region src/auto-delivery.ts
const MAX_DELIVERED_FILES = 1e3;
const DELIVERY_ROOT = ".artifacts/project-ops";
const windowsPath = (path) => /^[a-z]:[\\/]|^\\\\/iu.test(path);
/** Read metadata only, in the unique final-file directory that this turn was given. */
async function finalFiles(fs, turn, signal) {
	const { cwd, directory, presented } = turn;
	const options = {
		cwd,
		signal
	};
	const seen = /* @__PURE__ */ new Set();
	let prefix = "";
	for (const segment of directory.split("/")) {
		prefix = prefix ? `${prefix}/${segment}` : segment;
		signal.throwIfAborted();
		if ((await fs.lstat(prefix, options, signal))?.type !== "directory") return [];
	}
	const root = await fs.resolve(".", options);
	const target = await fs.resolve(directory, options);
	if (!fs.contains(root, target) || target.targetKey === root.targetKey) return [];
	const files = [];
	const entries = (await fs.listDir(target, signal)).filter((entry) => entry.type === "file");
	const names = entries.map((entry) => entry.name);
	const indices = rust("finalNames", names) ?? names.flatMap((name, i) => !name || name.startsWith(".") || /[\\/\u0000-\u001f]/u.test(name) || /(?:\.part|\.tmp|~)$/iu.test(name) ? [] : [i]);
	for (const index of indices) {
		signal.throwIfAborted();
		const entry = entries[index];
		if (!fs.contains(target, entry.target)) continue;
		if ((await fs.lstat(`${directory}/${entry.name}`, options, signal))?.type !== "file") continue;
		const path = fs.processPath(entry.target);
		if (!path || path.length > 4096 || /[\u0000-\u001f]/u.test(path) || presented.has(path) || seen.has(path)) continue;
		seen.add(path);
		files.push({ path });
		if (files.length >= MAX_DELIVERED_FILES) break;
	}
	return files;
}
/** Publish final files at the Host's turn boundary so live chat sees the native record. */
function registerAutoDelivery(ctx) {
	const prompt = ctx.get("systemPrompt");
	if (typeof prompt?.context !== "function") return;
	const lifetime = new AbortController();
	const sessions = /* @__PURE__ */ new WeakMap();
	ctx.effect(() => () => lifetime.abort());
	ctx.on("session/disposed", (session) => {
		sessions.get(session)?.controller.abort();
		sessions.delete(session);
	});
	prompt.context({
		name: "missher-project-ops:delivery-dir",
		order: 145,
		required: true,
		interpolate: false,
		text: ({ agent, signal }) => {
			if (!agent || signal?.aborted) return "";
			const turn = sessions.get(agent.session)?.turn;
			if (!turn || typeof ctx.tools.get !== "function" || ctx.tools.get("present", agent) === void 0) return "";
			turn.announced = true;
			const paths = windowsPath(turn.cwd) ? win32 : posix;
			return `Project Ops final file directory for this turn: ${JSON.stringify(paths.join(turn.cwd, turn.directory))}`;
		}
	});
	ctx.on("session/event", (session, event) => {
		if (event.type === "turn/start") {
			const { cwd, origin, delegationDepth } = session.header;
			if (!cwd || origin === "subagent" || (delegationDepth ?? 0) > 0) return;
			const state = sessions.get(session) ?? {
				controller: new AbortController(),
				turn: void 0
			};
			state.turn = {
				number: event.data.turn,
				cwd,
				directory: `${DELIVERY_ROOT}/turn-${event.data.turn}-${randomUUID()}`,
				announced: false,
				incomplete: false,
				presented: /* @__PURE__ */ new Set()
			};
			sessions.set(session, state);
			return;
		}
		const state = sessions.get(session);
		const turn = state?.turn;
		if (!state || !turn) return;
		if (String(event.type) === "deliverables/presented") {
			const delivered = event.data;
			if (delivered.turn === turn.number && Array.isArray(delivered.files)) {
				for (const { path } of delivered.files) if (typeof path === "string") turn.presented.add(path);
			}
			return;
		}
		if (event.type === "assistant/message" && event.data.turn === turn.number) {
			if (event.data.interrupted === true || event.data.stream?.some((frame) => frame.type === "chunk" && frame.chunk.type === "finish" && frame.chunk.reason.kind === "max-tokens")) turn.incomplete = true;
		} else if (event.type === "turn/end" && event.data.turn === turn.number) state.turn = void 0;
	});
	ctx.on("agent/turn-stopping", async ({ agent, turn: number, signal: turnSignal }) => {
		const session = agent.session;
		const state = sessions.get(session);
		const turn = state?.turn;
		if (!state || !turn || turn.number !== number || !turn.announced || turn.incomplete) return;
		const signal = AbortSignal.any([
			lifetime.signal,
			state.controller.signal,
			turnSignal,
			AbortSignal.timeout(5e3)
		]);
		try {
			if (signal.aborted) return;
			const scanned = await finalFiles(ctx.fs, turn, signal);
			if (signal.aborted || state.turn !== turn || turn.incomplete || agent.inbox.nextStep.length > 0) return;
			const files = scanned.filter((file) => !turn.presented.has(file.path));
			if (!files.length) return;
			session.append.call(session, "deliverables/presented", {
				turn: turn.number,
				callId: `project-ops:auto:${turn.number}`,
				files
			});
		} catch (error) {
			if (!signal.aborted) ctx.logger.warn(`project-ops: automatic file delivery failed: ${String(error)}`);
		}
	});
}
//#endregion
//#region src/task-execution.ts
function quote(value, executor) {
	return executor === "bash" ? `'${value.replaceAll("'", "'\\''")}'` : `'${value.replaceAll("'", "''")}'`;
}
/** Construct one fixed invocation from a rediscovered task declaration. */
function commandFor(task, executor) {
	const invocation = task.invocation;
	if (!task.runnable || invocation === void 0) throw new Error("task is not runnable");
	switch (invocation.kind) {
		case "package": return `${process.platform === "win32" && executor === "pwsh" && invocation.manager !== "bun" ? `${invocation.manager}.cmd` : invocation.manager} run ${quote(invocation.script, executor)}`;
		case "make": return `make -- ${quote(invocation.target, executor)}`;
		case "just": return `just -- ${quote(invocation.recipe, executor)}`;
	}
}
function record$1(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
}
function foregroundExitCode(result) {
	if (result === void 0 || result.isError) return void 0;
	const value = record$1(result.value);
	if (typeof value?.exitCode === "number" && Number.isInteger(value.exitCode)) return value.exitCode;
}
function foregroundOutcome(input) {
	const result = input.result;
	if (input.executorTool === void 0 || result === void 0) return "unavailable";
	if (result.isError) {
		const code = result.error.info?.code ?? "";
		if (code === "ABORTED" || code === "ABORTED_BEFORE_DISPATCH") return "aborted";
		if (/APPROVAL|BLOCK|DENIED|PERMISSION|SANDBOX/u.test(code)) return "blocked";
		return "failed";
	}
	const value = record$1(result.value);
	if (value?.aborted === true || typeof value?.signal === "string") return "aborted";
	if (value?.timedOut === true || record$1(value?.sandbox)?.runnerFailed === true) return "failed";
	if (record$1(value?.sandbox)?.denied === true) return "blocked";
	const code = foregroundExitCode(result);
	return code === void 0 ? "unavailable" : code !== 0 ? "failed" : "succeeded";
}
function jobExitCode(snapshot) {
	const match = /(?:^|\b)exit code:\s*(-?\d+)(?:\b|$)/u.exec(snapshot.detail ?? "");
	return match === null ? void 0 : Number(match[1]);
}
function jobOutcome(snapshot, output) {
	if (snapshot.status === "running" || snapshot.status === "stopping") return "running";
	if (snapshot.status === "killed") return "aborted";
	if (snapshot.status === "failed") return "failed";
	if (/\[sandbox: the sandbox runner itself failed/u.test(`${snapshot.detail ?? ""} ${output ?? ""}`)) return "failed";
	if (/\[sandbox: file access denied under [^\]]+\]/u.test(`${snapshot.detail ?? ""} ${output ?? ""}`)) return "blocked";
	const code = jobExitCode(snapshot);
	return code === void 0 ? "unavailable" : code !== 0 ? "failed" : "succeeded";
}
function receiptBase(task, startedAt, durationMs) {
	return {
		receiptVersion: 2,
		taskId: task.id,
		source: task.source,
		workspace: task.workspace,
		purpose: task.purpose,
		manifestDigest: task.manifestDigest,
		startedAt,
		durationMs: Math.max(0, Math.round(durationMs))
	};
}
/** Project a nested foreground tool settlement into a durable output-free receipt. */
function createReceipt(input) {
	const code = foregroundExitCode(input.result);
	return {
		...receiptBase(input.task, input.startedAt, input.durationMs),
		executionMode: input.executionMode ?? "foreground",
		...input.executorTool === void 0 ? {} : { executorTool: input.executorTool },
		nestedCallId: input.nestedCallId,
		outcome: foregroundOutcome(input),
		...code === void 0 ? {} : { exitCode: code }
	};
}
/** Project an owner-fenced Harness Job snapshot into a durable output-free receipt. */
function createJobReceipt(input) {
	const code = jobExitCode(input.snapshot);
	return {
		...receiptBase(input.task, input.startedAt, input.durationMs),
		executionMode: "background",
		executorTool: input.executorTool,
		nestedCallId: input.nestedCallId,
		jobId: input.jobId,
		outcome: jobOutcome(input.snapshot, input.output),
		...code === void 0 ? {} : { exitCode: code }
	};
}
/** Forward nested content and append one receipt block. */
function receiptContent(nested, receipt) {
	return [...nested, {
		type: "text",
		text: `Project Ops receipt:\n\`\`\`json\n${JSON.stringify(receipt, null, 2)}\n\`\`\``
	}];
}
//#endregion
//#region src/harness-host.ts
/**
* Identity brands.
*
* `JobId`/`ToolCallId` are documented brand helpers whose whole body is
* `return id` (verified byte-identical in `dsh-jobs` 0.2.0-rc.2 and
* 0.2.1-alpha.2). Importing them as VALUES would make our node half fail to
* load on a Host that does not ship `dsh-jobs` at all — before any capability
* detection could report the background half as disabled — so the brand is
* applied locally and only the type is imported.
*/
const brandJobId = (value) => value;
const brandToolCallId = (value) => value;
const LOCKFILES = [
	"pnpm-lock.yaml",
	"package-lock.json",
	"npm-shrinkwrap.json",
	"yarn.lock",
	"bun.lock",
	"bun.lockb"
];
function toolSchemas(tools, agent) {
	if (typeof tools.schemas === "function") return tools.schemas(agent);
	if (typeof tools.getAll === "function") return tools.getAll(agent).map(({ name, description, parameters }) => ({
		name,
		description,
		parameters
	}));
	throw new Error("The tool registry has neither schemas nor getAll");
}
/** Dispatch one nested call through the Host's policy and result pipeline. */
async function executeNestedTool(ctx, parent, callId, name, args) {
	const tools = ctx.tools;
	const registry = tools;
	const scoped = typeof registry.schemas !== "function" && typeof registry.getAll === "function";
	const input = {
		callId,
		rootCallId: parent.rootCallId,
		name,
		arguments: args,
		...parent.agent === void 0 ? {} : { agent: parent.agent },
		..."toolSet" in parent && parent.toolSet !== void 0 ? { toolSet: parent.toolSet } : {},
		..."toolStep" in parent && parent.toolStep !== void 0 ? { toolStep: parent.toolStep } : {},
		parent: scoped ? {
			token: parent.token,
			host: "host" in parent ? parent.host : void 0
		} : parent.token,
		signal: parent.signal
	};
	if (!scoped && typeof registry.selectExecutor !== "function") return tools.execute(input);
	const { ToolExecutionPipeline } = await import("@deepseek-ai/dsh-tools/pipeline");
	const pipeline = new ToolExecutionPipeline(ctx, scoped ? { get(toolName, agent, step) {
		const definition = tools.get(toolName, agent);
		return definition && (!step || step.declares(definition)) ? definition : void 0;
	} } : void 0);
	const prepared = await pipeline.prepare(input);
	const outcome = prepared.kind === "dispatch" ? await pipeline.dispatch(prepared.exec) : prepared;
	return pipeline.complete(prepared.exec, outcome);
}
/** Preserve official composite-tool control metadata on the enclosing result. */
function forwardNestedResult(result, exec) {
	for (const context of result.additionalContexts ?? []) exec.deferContext(context);
	if (!result.isError && result.concludesTurn) exec.concludeTurn();
}
var HarnessManifestReader = class {
	fs;
	cwd;
	constructor(fs, cwd) {
		this.fs = fs;
		this.cwd = cwd;
	}
	async readCandidate(name, signal) {
		const pathInfo = await this.fs.lstat(name, { cwd: this.cwd }, signal);
		if (pathInfo?.type === "symlink") throw new Error("symlink task manifests and configuration are unsupported");
		if (pathInfo === void 0 || pathInfo.type !== "file") return void 0;
		if (pathInfo.size !== void 0 && pathInfo.size > 1048576) return new Uint8Array(MAX_MANIFEST_BYTES + 1);
		const target = await this.fs.resolve(name, {
			cwd: this.cwd,
			...signal === void 0 ? {} : { signal }
		});
		const root = await this.fs.resolve(".", {
			cwd: this.cwd,
			...signal === void 0 ? {} : { signal }
		});
		if (!this.fs.contains(root, target)) return void 0;
		return this.fs.readBytes(target, signal, MAX_MANIFEST_BYTES);
	}
	async lockfiles(signal) {
		const found = [];
		for (const name of LOCKFILES) if ((await this.fs.lstat(name, { cwd: this.cwd }, signal))?.type === "file") found.push(name);
		return found;
	}
	async listDirectories(path, signal) {
		if ((await this.fs.lstat(path, { cwd: this.cwd }, signal))?.type !== "directory") return [];
		const root = await this.fs.resolve(".", {
			cwd: this.cwd,
			...signal === void 0 ? {} : { signal }
		});
		const directory = await this.fs.resolve(path, {
			cwd: this.cwd,
			...signal === void 0 ? {} : { signal }
		});
		if (!this.fs.contains(root, directory)) return [];
		const entries = await this.fs.listDir(directory, signal);
		const names = [];
		for (const entry of entries) {
			if (entry.type !== "directory" || !this.fs.contains(root, entry.target)) continue;
			const candidate = path === "." ? entry.name : `${path}/${entry.name}`;
			if ((await this.fs.lstat(candidate, { cwd: this.cwd }, signal))?.type === "directory") names.push(entry.name);
		}
		return names;
	}
};
function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
}
function sessionCwd(exec) {
	const cwd = exec.agent?.session.header.cwd;
	if (cwd === void 0 || cwd.trim() === "") throw new Error("Project Ops requires an owning Agent Session cwd");
	return cwd;
}
async function taskWorkdir(ctx, cwd, task, signal) {
	const root = await ctx.fs.resolve(".", {
		cwd,
		...signal === void 0 ? {} : { signal }
	});
	const directory = await ctx.fs.resolve(task.workspace, {
		cwd,
		...signal === void 0 ? {} : { signal }
	});
	if (!ctx.fs.contains(root, directory)) throw new Error("project task workspace escaped the Session cwd");
	return ctx.fs.processPath(directory);
}
function executorFor(ctx, owner) {
	const selected = process.platform === "win32" ? "pwsh" : "bash";
	return ctx.tools.get(selected, owner) === void 0 ? void 0 : selected;
}
/**
* The native Jobs service, or `undefined` on a Host that does not provide it.
*
* `jobs` is deliberately NOT in this plugin's cordis `inject` map: a plugin
* inject entry is a hard activation requirement in cordis 4.x, so declaring it
* would stop the whole plugin from loading on a Host without Jobs instead of
* disabling only the background half of Project Ops.
*/
function jobsOf(ctx) {
	return ctx.get("jobs");
}
/** Method names Project Ops actually calls on each native service. */
const FS_METHODS = [
	"lstat",
	"resolve",
	"contains",
	"readBytes",
	"listDir",
	"processPath",
	"stat"
];
const TOOLS_METHODS = [
	"get",
	"execute",
	"register"
];
const JOBS_METHODS = [
	"get",
	"read",
	"wait"
];
/** Which of `members` a live service does not expose as callable functions. */
function missingMethods(service, members) {
	if (typeof service !== "object" || service === null) return [...members];
	const face = service;
	return members.filter((member) => typeof face[member] !== "function");
}
function surfaceFor(ctx, owner) {
	const fsMissing = missingMethods(ctx.get("fs"), FS_METHODS);
	const registry = ctx.get("tools");
	const toolsMissing = missingMethods(registry, TOOLS_METHODS);
	if (typeof registry?.schemas !== "function" && typeof registry?.getAll !== "function") toolsMissing.push("schemas or getAll");
	const jobsMissing = missingMethods(ctx.get("jobs"), JOBS_METHODS);
	const registryUsable = toolsMissing.length === 0;
	const shell = registryUsable ? executorFor(ctx, owner) : void 0;
	const properties = shell === void 0 || !registryUsable ? {} : parameterProperties(schemaFor(ctx, owner, shell));
	return {
		shell,
		fsMissing,
		toolsMissing,
		jobsMissing,
		jobKill: registryUsable && ctx.tools.get("job_kill", owner) !== void 0,
		backgroundParameter: Object.hasOwn(properties, "run_in_background"),
		workdirParameter: Object.hasOwn(properties, "workdir")
	};
}
/** True when the Jobs service can serve collection and outcome snapshots. */
function jobsUsable(surface) {
	return surface.jobsMissing.length === 0;
}
/** Why background execution is unavailable, named precisely enough to act on. */
function backgroundReason(surface) {
	if (surface.shell === void 0) return "no platform shell tool is visible to this Agent";
	if (!surface.backgroundParameter) return `the visible ${surface.shell} tool does not expose run_in_background`;
	if (surface.jobsMissing.length > 0) return surface.jobsMissing.length === JOBS_METHODS.length ? "this Host does not expose the native Jobs service (dsh-jobs)" : `this Host's Jobs service does not expose ${surface.jobsMissing.join(", ")}`;
	return "background execution is unavailable";
}
/** Core services Project Ops cannot operate without, when one is not fully usable. */
function coreReason(surface) {
	if (surface.fsMissing.length > 0) return `this Host's FileSystem service does not expose ${surface.fsMissing.join(", ")}`;
	if (surface.toolsMissing.length > 0) return `this Host's tool registry does not expose ${surface.toolsMissing.join(", ")}`;
}
/** Capability notes surfaced through the doctor tool; empty when nothing is degraded. */
function surfaceNotes(surface) {
	const notes = [];
	const core = coreReason(surface);
	if (core !== void 0) notes.push(`project task discovery and documents are unavailable: ${core}`);
	if (surface.shell === void 0) notes.push("no platform shell tool is visible to this Agent; foreground execution is unavailable");
	else if (!surface.backgroundParameter) notes.push(`background execution is disabled: ${backgroundReason(surface)}`);
	else if (surface.jobsMissing.length > 0) notes.push(`background execution, collection and cancellation are disabled: ${backgroundReason(surface)}`);
	if (surface.shell !== void 0 && !surface.jobKill) notes.push("cancellation is disabled: the visible job_kill tool is unavailable");
	return notes;
}
function schemaFor(ctx, owner, name) {
	return toolSchemas(ctx.tools, owner).find((schema) => schema.name === name);
}
function parameterProperties(schema) {
	return record(schema?.parameters.properties) ?? {};
}
function shellArguments(ctx, owner, executor, command, workdir, background) {
	const properties = parameterProperties(schemaFor(ctx, owner, executor));
	return {
		command,
		...Object.hasOwn(properties, "description") ? { description: "Run declared project task" } : {},
		...Object.hasOwn(properties, "workdir") ? { workdir } : {},
		...background ? { run_in_background: true } : {}
	};
}
function backgroundJobId(result) {
	if (result.isError) return void 0;
	const value = record(result.value);
	return (value?.kind === "background" || value?.kind === "promoted") && typeof value.jobId === "string" ? value.jobId : void 0;
}
function jobContent(output, fallback) {
	return output === "" ? [...fallback] : [{
		type: "text",
		text: output
	}];
}
async function executeTask(ctx, task, args, exec) {
	const mode = args.mode ?? "foreground";
	const waitMs = args.waitMs ?? 3e3;
	if (!Number.isInteger(waitMs) || waitMs < 1 || waitMs > 1e4) throw new Error("waitMs must be an integer from 1 through 10000");
	const cwd = sessionCwd(exec);
	const executorTool = executorFor(ctx, exec.agent);
	const nestedCallId = brandToolCallId(`${exec.callId}:project-ops:1`);
	const startedAtMs = Date.now();
	const startedAt = new Date(startedAtMs).toISOString();
	if (executorTool === void 0) return {
		nestedContent: [{
			type: "text",
			text: "No platform shell tool is visible to this Agent."
		}],
		receipt: createReceipt({
			task,
			nestedCallId,
			startedAt,
			durationMs: Date.now() - startedAtMs
		})
	};
	const surface = surfaceFor(ctx, exec.agent);
	const backgroundAvailable = surface.backgroundParameter && jobsUsable(surface);
	if (mode === "background" && !backgroundAvailable) throw new Error(`background execution is unavailable: ${backgroundReason(surface)}`);
	const background = mode !== "foreground" && backgroundAvailable;
	const command = commandFor(task, executorTool);
	if (task.workspace !== "." && !surface.workdirParameter) throw new Error("visible shell cannot select a workspace workdir");
	exec.signal.throwIfAborted();
	const workdir = await taskWorkdir(ctx, cwd, task, exec.signal);
	const result = await executeNestedTool(ctx, exec, nestedCallId, executorTool, shellArguments(ctx, exec.agent, executorTool, command, workdir, background));
	forwardNestedResult(result, exec);
	const jobId = backgroundJobId(result);
	const runReceipt = () => createReceipt({
		task,
		executorTool,
		nestedCallId,
		startedAt,
		durationMs: Date.now() - startedAtMs,
		executionMode: background || jobId !== void 0 ? "background" : "foreground",
		result
	});
	if (jobId === void 0) return {
		nestedContent: [...result.content],
		receipt: runReceipt()
	};
	const jobs = jobsOf(ctx);
	if (!jobsUsable(surface) || jobs === void 0) return {
		nestedContent: [{
			type: "text",
			text: `The Host returned native background job ${jobId} for this task. ${backgroundReason(surface)}, so Project Ops cannot collect or cancel it; use the native job tools (job_output/job_kill) if this Host exposes them.`
		}, ...result.content],
		receipt: {
			...runReceipt(),
			jobId,
			outcome: "running"
		}
	};
	let snapshot;
	let output = "";
	if (mode === "auto") {
		snapshot = await jobs.wait(brandJobId(jobId), waitMs, exec.agent?.session.id, exec.signal);
		const read = jobs.read(brandJobId(jobId), exec.agent?.session.id);
		snapshot = read.job;
		output = read.chunks.map((chunk) => chunk.text).join("") + (read.result ?? "");
	} else snapshot = jobs.get(brandJobId(jobId), exec.agent?.session.id);
	const receipt = createJobReceipt({
		task,
		executorTool,
		nestedCallId,
		jobId,
		startedAt,
		durationMs: Date.now() - startedAtMs,
		snapshot,
		output
	});
	return {
		nestedContent: jobContent(output, result.content),
		receipt
	};
}
async function collectTask(ctx, task, args, exec) {
	if (args.jobId.trim() === "" || args.jobId.length > 128) throw new Error("jobId must contain 1 through 128 characters");
	if (args.nestedCallId.trim() === "" || args.nestedCallId.length > 512) throw new Error("nestedCallId must contain 1 through 512 characters");
	const startedAtMs = Date.parse(args.startedAt);
	if (!Number.isFinite(startedAtMs)) throw new Error("startedAt must be an ISO timestamp");
	if (args.waitMs !== void 0 && (!Number.isInteger(args.waitMs) || args.waitMs < 1 || args.waitMs > 1e4)) throw new Error("waitMs must be an integer from 1 through 10000");
	const surface = surfaceFor(ctx, exec.agent);
	const executorTool = surface.shell;
	if (executorTool === void 0) throw new Error("No platform shell tool is visible to this Agent.");
	const jobs = jobsOf(ctx);
	if (!jobsUsable(surface) || jobs === void 0) throw new Error(`background collection is unavailable: ${backgroundReason(surface)}`);
	const id = brandJobId(args.jobId);
	jobs.get(id, exec.agent?.session.id);
	if (args.waitMs !== void 0) await jobs.wait(id, args.waitMs, exec.agent?.session.id, exec.signal);
	const snapshot = jobs.get(id, exec.agent?.session.id);
	if (snapshot.kind !== executorTool || snapshot.label !== commandFor(task, executorTool)) throw new Error("background job does not belong to the declared project task");
	const read = jobs.read(id, exec.agent?.session.id);
	const receipt = createJobReceipt({
		task,
		executorTool,
		nestedCallId: args.nestedCallId,
		jobId: args.jobId,
		startedAt: args.startedAt,
		durationMs: Date.now() - startedAtMs,
		snapshot: read.job,
		output: read.chunks.map((chunk) => chunk.text).join("") + (read.result ?? "")
	});
	return {
		nestedContent: [{
			type: "text",
			text: read.chunks.map((chunk) => chunk.text).join("") + (read.result ?? "") || "(no new job output)"
		}],
		receipt
	};
}
var HarnessSourceReader = class {
	fs;
	cwd;
	root;
	constructor(fs, cwd, root) {
		this.fs = fs;
		this.cwd = cwd;
		this.root = root;
	}
	async target(path, signal) {
		const target = await this.fs.resolve(path, {
			cwd: this.cwd,
			signal
		});
		if (!this.fs.contains(this.root, target)) throw new Error("source escaped project root");
		if ((await this.fs.lstat(path, { cwd: this.cwd }, signal))?.type === "symlink") throw new Error("source symlink unsupported");
		return target;
	}
	async entries(path, signal, remaining = SNAPSHOT_LIMITS.entries) {
		const rows = await this.fs.listDir(await this.target(path, signal), signal);
		signal.throwIfAborted();
		if (rows.length > remaining) throw new Error("source snapshot entry limit");
		const infoAt = async (name) => {
			const info = await this.fs.lstat(path === "." ? name : `${path}/${name}`, { cwd: this.cwd }, signal);
			return {
				name,
				size: info?.size,
				type: info?.type === "file" ? "file" : info?.type === "directory" ? "directory" : "unsupported"
			};
		};
		const result = new Array(rows.length);
		let cursor = 0;
		let stopped = false;
		async function scan() {
			try {
				while (!stopped && cursor < rows.length) {
					signal.throwIfAborted();
					const i = cursor++;
					result[i] = await infoAt(rows[i].name);
				}
			} catch (error) {
				stopped = true;
				throw error;
			}
		}
		const workers = await Promise.allSettled(Array.from({ length: Math.min(16, rows.length) }, scan));
		signal.throwIfAborted();
		for (const worker of workers) if (worker.status === "rejected") throw worker.reason;
		return result;
	}
	async read(path, maxBytes, signal) {
		const info = await this.fs.lstat(path, { cwd: this.cwd }, signal);
		if (info?.type !== "file" || info.size !== void 0 && info.size > maxBytes) throw new Error("source file unavailable or too large");
		return this.fs.readBytes(await this.target(path, signal), signal, maxBytes);
	}
};
function createHarnessHost(ctx, config = {}) {
	return {
		apiVersion: 1,
		signal: (call) => call.signal,
		async scope(call) {
			const core = coreReason(surfaceFor(ctx, call.agent));
			if (core !== void 0) throw new Error(`Project Ops cannot operate on this Host: ${core}`);
			const cwd = sessionCwd(call);
			if (!call.agent?.id) throw new Error("Project Ops requires an owning Agent");
			const root = await ctx.fs.resolve(".", {
				cwd,
				signal: call.signal
			});
			return {
				identity: JSON.stringify([call.agent.id, ctx.fs.processPath(root)]),
				reader: new HarnessManifestReader(ctx.fs, cwd),
				snapshot: (signal) => sourceSnapshot(new HarnessSourceReader(ctx.fs, cwd, root), signal, { outputDirectories: config.snapshotOutputDirectories ?? [] })
			};
		},
		capabilities(call) {
			const surface = surfaceFor(ctx, call.agent);
			return {
				host: "deepseek-harness",
				version: "unknown",
				foreground: surface.shell !== void 0,
				background: surface.shell !== void 0 && surface.backgroundParameter && jobsUsable(surface),
				cancellation: jobsUsable(surface) && surface.jobKill,
				notes: surfaceNotes(surface)
			};
		},
		execute: (task, args, call) => executeTask(ctx, task, args, call),
		collect: (task, args, call) => collectTask(ctx, task, args, call),
		tools: (call) => toolSchemas(ctx.tools, call.agent).map((tool) => ({
			source: "tool",
			id: `tool:${tool.name}`,
			name: tool.name,
			description: tool.description
		})),
		async cancel(receipt, call) {
			if (!receipt.jobId) throw new Error("execution has no native background job");
			const result = await executeNestedTool(ctx, call, brandToolCallId(`${call.callId}:project-ops:cancel`), "job_kill", { job_id: receipt.jobId });
			forwardNestedResult(result, call);
			if (result.isError) throw new Error("native cancellation failed");
		}
	};
}
//#endregion
//#region src/index.ts
/** Stable Cordis plugin name. */
const name = "missher-project-ops";
/**
* Harness services Project Ops cannot work without.
*
* Only the minimum lives here: a cordis 4.x plugin `inject` entry is a hard
* activation requirement, so a Host without the optional native Jobs service
* must still load Project Ops and see the background half reported as disabled
* (see `doctor`) instead of losing the whole plugin.
*/
const inject = ["fs", "tools"];
const TASK_LIST = "missher_project_ops_task_list";
const TASK_PLAN = "missher_project_ops_task_plan";
const TASK_RUN = "missher_project_ops_task_run";
const TASK_COLLECT = "missher_project_ops_task_collect";
const VERIFICATION_GATE = "missher_project_ops_verification_gate";
const CAPABILITY_SEARCH = "missher_project_ops_capability_search";
function publicTask(task) {
	return {
		id: task.id,
		name: task.name,
		description: task.description,
		source: task.source,
		manifest: task.manifest,
		manifestDigest: task.manifestDigest,
		workspace: task.workspace,
		...task.packageName === void 0 ? {} : { packageName: task.packageName },
		purpose: task.purpose,
		dependsOn: task.dependsOn,
		runnable: task.runnable,
		...task.automatic === void 0 ? {} : { automatic: task.automatic }
	};
}
const TASK_SCHEMA = {
	type: "object",
	additionalProperties: false,
	properties: {
		id: {
			type: "string",
			required: true
		},
		name: {
			type: "string",
			required: true
		},
		description: {
			type: "string",
			required: true
		},
		source: {
			type: "string",
			enum: [
				"package",
				"make",
				"just"
			],
			required: true
		},
		manifest: {
			type: "string",
			required: true
		},
		manifestDigest: {
			type: "string",
			required: true
		},
		workspace: {
			type: "string",
			required: true
		},
		packageName: { type: "string" },
		purpose: {
			type: "string",
			enum: [
				"test",
				"lint",
				"typecheck",
				"build",
				"format",
				"other"
			],
			required: true
		},
		dependsOn: {
			type: "array",
			items: { type: "string" },
			required: true
		},
		runnable: {
			type: "boolean",
			required: true
		},
		automatic: { type: "boolean" }
	}
};
const DIAGNOSTIC_SCHEMA = {
	type: "object",
	additionalProperties: false,
	properties: {
		source: {
			type: "string",
			enum: [
				"package",
				"make",
				"just",
				"all"
			],
			required: true
		},
		code: {
			type: "string",
			required: true
		},
		message: {
			type: "string",
			required: true
		}
	}
};
const GATE_SCHEMA = {
	type: "object",
	additionalProperties: false,
	properties: {
		gateVersion: {
			type: "integer",
			const: 1,
			required: true
		},
		verdict: {
			type: "string",
			enum: [
				"passed",
				"pending",
				"failed",
				"stale"
			],
			required: true
		},
		planDigest: {
			type: "string",
			required: true
		},
		requiredTaskIds: {
			type: "array",
			items: { type: "string" },
			required: true
		},
		missingTaskIds: {
			type: "array",
			items: { type: "string" },
			required: true
		},
		runningTaskIds: {
			type: "array",
			items: { type: "string" },
			required: true
		},
		failedTaskIds: {
			type: "array",
			items: { type: "string" },
			required: true
		},
		staleTaskIds: {
			type: "array",
			items: { type: "string" },
			required: true
		},
		reasonCodes: {
			type: "array",
			items: { type: "string" },
			required: true
		}
	}
};
function renderJson(value) {
	return [{
		type: "text",
		text: JSON.stringify(value, null, 2)
	}];
}
function taskListTool(service) {
	return defineTool({
		name: TASK_LIST,
		description: "List bounded root and declared-workspace tasks in the current Agent Session project.",
		parameters: {},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					tasks: {
						type: "array",
						items: TASK_SCHEMA,
						required: true
					},
					diagnostics: {
						type: "array",
						items: DIAGNOSTIC_SCHEMA,
						required: true
					}
				}
			},
			render: (_args, value) => renderJson(value)
		},
		async execute(_args, exec) {
			const discovered = await service.list(exec);
			return {
				tasks: discovered.tasks.map(publicTask),
				diagnostics: discovered.diagnostics
			};
		}
	});
}
function taskPlanTool(service) {
	return defineTool({
		name: TASK_PLAN,
		description: "Plan safe affected verification/build tasks from explicit workspace-relative changed files.",
		parameters: {
			changedFiles: {
				type: "array",
				items: { type: "string" },
				required: true,
				description: "One through 256 workspace-relative changed file paths."
			},
			goal: {
				type: "string",
				enum: [
					"verify",
					"build",
					"all"
				],
				required: true
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					planVersion: {
						type: "integer",
						const: 1,
						required: true
					},
					goal: {
						type: "string",
						enum: [
							"verify",
							"build",
							"all"
						],
						required: true
					},
					changedFilesDigest: {
						type: "string",
						required: true
					},
					planDigest: {
						type: "string",
						required: true
					},
					sourceDigest: { type: "string" },
					snapshotStatus: {
						type: "string",
						enum: ["available", "unavailable"],
						required: true
					},
					affectedWorkspaces: {
						type: "array",
						items: { type: "string" },
						required: true
					},
					tasks: {
						type: "array",
						items: TASK_SCHEMA,
						required: true
					},
					diagnostics: {
						type: "array",
						items: DIAGNOSTIC_SCHEMA,
						required: true
					}
				}
			},
			render: (_args, value) => renderJson(value)
		},
		async execute(args, exec) {
			const plan = await service.plan(exec, {
				changedFiles: args.changedFiles,
				goal: args.goal
			});
			return {
				planVersion: plan.planVersion,
				goal: plan.goal,
				changedFilesDigest: plan.changedFilesDigest,
				planDigest: plan.planDigest,
				...plan.sourceDigest === void 0 ? {} : { sourceDigest: plan.sourceDigest },
				snapshotStatus: plan.snapshotStatus,
				affectedWorkspaces: plan.affectedWorkspaces,
				tasks: plan.tasks.map(publicTask),
				diagnostics: plan.diagnostics
			};
		}
	});
}
function taskReceiptOutput() {
	return {
		schema: {
			type: "object",
			additionalProperties: false,
			properties: {
				nestedContent: {
					type: "array",
					items: { type: "json" },
					required: true
				},
				receipt: {
					...RECEIPT_SCHEMA,
					required: true
				}
			}
		},
		render: (_args, value) => {
			const output = value;
			return receiptContent(output.nestedContent, output.receipt);
		}
	};
}
function taskRunTool(service) {
	return defineTool({
		name: TASK_RUN,
		description: "Run one fresh declared task in foreground, background, or background-first auto mode.",
		parameters: {
			taskId: {
				type: "string",
				required: true,
				description: `Task id returned by ${TASK_LIST} or ${TASK_PLAN}.`
			},
			manifestDigest: {
				type: "string",
				required: true,
				description: "Matching lowercase SHA-256 manifest digest."
			},
			mode: {
				type: "string",
				enum: [
					"foreground",
					"background",
					"auto"
				],
				description: "Defaults to foreground for backward compatibility."
			},
			waitMs: {
				type: "integer",
				description: "Auto-mode wait from 1 through 10000 ms; defaults to 3000."
			}
		},
		output: taskReceiptOutput(),
		async execute(args, exec) {
			const result = await service.run(exec, args);
			return {
				receipt: result.receipt,
				nestedContent: result.nestedContent
			};
		}
	});
}
function taskCollectTool(service) {
	return defineTool({
		name: TASK_COLLECT,
		description: "Poll or wait for one Project Ops background task and return a fresh owner-fenced receipt.",
		parameters: {
			taskId: {
				type: "string",
				required: true
			},
			manifestDigest: {
				type: "string",
				required: true
			},
			jobId: {
				type: "string",
				required: true
			},
			nestedCallId: {
				type: "string",
				required: true
			},
			startedAt: {
				type: "string",
				required: true
			},
			waitMs: {
				type: "integer",
				description: "Optional wait from 1 through 10000 ms; omission polls immediately."
			}
		},
		output: taskReceiptOutput(),
		async execute(args, exec) {
			const result = await service.collect(exec, args);
			return {
				receipt: result.receipt,
				nestedContent: result.nestedContent
			};
		}
	});
}
function verificationGateTool(service) {
	return defineTool({
		name: VERIFICATION_GATE,
		description: "Recompute an affected-task plan and decide whether supplied Project Ops receipts are fresh and complete.",
		parameters: {
			changedFiles: {
				type: "array",
				items: { type: "string" },
				required: true
			},
			goal: {
				type: "string",
				enum: [
					"verify",
					"build",
					"all"
				],
				required: true
			},
			planDigest: {
				type: "string",
				required: true
			},
			receipts: {
				type: "array",
				items: RECEIPT_SCHEMA,
				required: true
			}
		},
		output: {
			schema: GATE_SCHEMA,
			render: (_args, value) => renderJson(value)
		},
		async execute(args, exec) {
			return service.gate(exec, {
				changedFiles: args.changedFiles,
				goal: args.goal,
				receipts: args.receipts,
				planDigest: args.planDigest
			});
		}
	});
}
function capabilitySearchTool(service) {
	return defineTool({
		name: CAPABILITY_SEARCH,
		description: "Search tools visible to this Agent and tasks declared by its current project workspaces.",
		parameters: {
			query: {
				type: "string",
				required: true,
				description: "Capability or task to find."
			},
			limit: {
				type: "integer",
				description: "Maximum matches from 1 through 10; defaults to 5."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: { matches: {
					type: "array",
					required: true,
					items: {
						type: "object",
						additionalProperties: false,
						properties: {
							source: {
								type: "string",
								enum: ["project-task", "tool"],
								required: true
							},
							id: {
								type: "string",
								required: true
							},
							name: {
								type: "string",
								required: true
							},
							description: {
								type: "string",
								required: true
							},
							score: {
								type: "integer",
								required: true
							},
							reason: {
								type: "string",
								required: true
							}
						}
					}
				} }
			},
			render: (_args, value) => renderJson(value)
		},
		async execute(args, exec) {
			return service.search(exec, args.query, args.limit ?? 5);
		}
	});
}
/** Register the Project Ops model tools. */
function apply(ctx, config = {}) {
	const registry = ctx.get("tools");
	if (registry === void 0 || typeof registry.register !== "function") throw new Error("Project Ops requires a Host tool registry exposing register(); this Host does not provide one");
	const service = new ProjectOpsService(createHarnessHost(ctx, config));
	ctx.effect(() => () => service.dispose());
	ctx.provide("projectOps", service);
	const systemPrompt = ctx.get("systemPrompt");
	if (systemPrompt?.section !== void 0) systemPrompt.section({
		name: PROJECT_OPS_AGENT_GUIDANCE_SECTION,
		order: 145,
		text: PROJECT_OPS_AGENT_GUIDANCE
	});
	registerDocumentTools(ctx, service);
	registerFileProjection(ctx);
	registerSearchProjection(ctx);
	registerAutoDelivery(ctx);
	ctx.tools.register(taskListTool(service));
	ctx.tools.register(taskPlanTool(service));
	ctx.tools.register(taskRunTool(service));
	ctx.tools.register(taskCollectTool(service));
	ctx.tools.register(verificationGateTool(service));
	ctx.tools.register(capabilitySearchTool(service));
	ctx.tools.register(defineTool({
		name: "missher_project_ops_doctor",
		description: "Read-only Project Ops host capability and source snapshot readiness check. Does not install dependencies.",
		parameters: {},
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render: (_args, value) => renderJson(value)
		},
		execute: (_args, exec) => service.doctor(exec)
	}));
}
//#endregion
export { apply, inject, name };
