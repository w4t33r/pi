import { spawn } from "node:child_process";
import fs from "node:fs";

const task = process.argv.find((arg) => arg.startsWith("Task: "))?.slice(6) ?? "success";
const requestedModelIndex = process.argv.indexOf("--model");
const requestedModel = requestedModelIndex >= 0 ? process.argv[requestedModelIndex + 1] : "fixture-model";

const zeroUsage = () => ({
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
});

const assistant = (text, options = {}) => ({
	role: "assistant",
	content: options.toolCall
		? [
				{ type: "text", text },
				{ type: "toolCall", id: "call-1", name: "read", arguments: { path: "README.md" } },
			]
		: [{ type: "text", text }],
	api: "anthropic-messages",
	provider: "fixture",
	model: options.model ?? requestedModel,
	usage: options.usage ?? zeroUsage(),
	stopReason: options.stopReason ?? "stop",
	...(options.errorMessage ? { errorMessage: options.errorMessage } : {}),
	timestamp: Date.now(),
});

const emit = (event, onWritten) => process.stdout.write(`${JSON.stringify(event)}\n`, onWritten);
const emitMessage = (message, onWritten) => emit({ type: "message_end", message }, onWritten);

if (task.startsWith("record-argv:")) {
	fs.writeFileSync(task.slice("record-argv:".length), JSON.stringify(process.argv));
	emitMessage(assistant("done"));
} else if (task.startsWith("record-invocation:")) {
	fs.writeFileSync(
		task.slice("record-invocation:".length),
		JSON.stringify({ argv: process.argv, cwd: process.cwd() }),
	);
	emitMessage(assistant("done"));
} else if (task.startsWith("echo:")) {
	emitMessage(assistant(task.slice("echo:".length)));
} else if (task === "split-utf8") {
	// Both streams pause after the first byte of the two-byte "é".
	const writeSplit = (stream, text) => {
		const bytes = Buffer.from(text);
		const middle = bytes.indexOf(Buffer.from("é")) + 1;
		stream.write(bytes.subarray(0, middle));
		setTimeout(() => stream.write(bytes.subarray(middle)), 100);
	};
	writeSplit(process.stdout, `${JSON.stringify({ type: "message_end", message: assistant("café") })}\n`);
	writeSplit(process.stderr, "résumé\n");
} else if (task.startsWith("run-command:")) {
	// Through a shell, as pi runs commands: on Windows, Node ends its direct children when it dies,
	// but not what a shell started.
	const script = "require('node:fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)";
	spawn(`"${process.execPath}" -e "${script}" "${task.slice("run-command:".length)}"`, { shell: true, stdio: "ignore" });
	setInterval(() => {}, 1000);
} else if (task === "tool-then-final") {
	emitMessage(assistant("working", { stopReason: "toolUse", toolCall: true }));
	setTimeout(() => emitMessage(assistant("finished")), 150);
} else if (task.startsWith("tool-wait:")) {
	const releaseFile = task.slice("tool-wait:".length);
	emitMessage(assistant("working", { stopReason: "toolUse", toolCall: true }));
	const timer = setInterval(() => {
		if (!fs.existsSync(releaseFile)) return;
		clearInterval(timer);
		emitMessage(assistant("finished"));
	}, 10);
} else if (task === "signal") {
	process.kill(process.pid, "SIGTERM");
} else if (task === "error" || task === "model-error") {
	process.stderr.write("stderr evidence\n");
	emitMessage(
		assistant("assistant evidence", {
			stopReason: "error",
			errorMessage: "provider evidence",
		}),
	);
	if (task === "error") process.exitCode = 1;
} else if (task.startsWith("large")) {
	emitMessage(assistant(`${"x".repeat(60 * 1024)}\n${"line\n".repeat(2100)}`));
} else if (task.startsWith("ignore-sigterm:")) {
	process.on("SIGTERM", () => {});
	// The pid file tells the test to abort, so write it only once SIGTERM is ignored and the partial
	// message has reached the pipe. Earlier, a signal could kill the child before it sent the message.
	emitMessage(assistant("partial", { stopReason: "toolUse" }), () => {
		fs.writeFileSync(task.slice("ignore-sigterm:".length), String(process.pid));
	});
	setInterval(() => {}, 1000);
} else if (task.startsWith("hold:")) {
	fs.appendFileSync(task.slice("hold:".length), `${process.pid}\n`);
	setInterval(() => {}, 1000);
} else {
	process.stderr.write(`Unknown fixture task: ${task}\n`);
	process.exitCode = 2;
}
