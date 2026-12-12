// Isolated HTML extraction: no page scripts, resource loading or async network extractors.
import { readFile } from "node:fs/promises";
import { Defuddle } from "defuddle/node";
import { JSDOM, VirtualConsole } from "jsdom";

const warnings = [];
const capture = (...args) => {
	if (warnings.length < 5) warnings.push(args.map(value => String(value)).join(" ").replace(/\s+/g, " ").slice(0, 300));
};
console.error = capture;
console.warn = capture;
console.log = capture;
const [file, url] = process.argv.slice(2);
const virtualConsole = new VirtualConsole();
virtualConsole.on("jsdomError", error => { if (error.type !== "css-parsing") capture(error.message); });
const dom = new JSDOM(await readFile(file, "utf8"), { url, virtualConsole });
try {
	for (const prototype of [dom.window.Document.prototype, dom.window.Element.prototype]) {
		for (const method of ["querySelector", "querySelectorAll", "closest", "matches"]) {
			const original = prototype[method]; if (typeof original !== "function") continue;
			prototype[method] = function (selector, ...args) {
				try { return original.call(this, selector, ...args); }
				catch (error) {
					if (typeof selector !== "string" || !/Unknown pseudo-class|not a valid selector|SyntaxError/i.test(String(error))) throw error;
					const fixed = /^#[^\s,>+~]+:\d[^\s,>+~]*$/.test(selector) ? `[id=${JSON.stringify(selector.slice(1))}]` : selector.replace(/([#.][^\s>+~,[\]()]*?):(?=\d)/g, "$1\\:");
					if (fixed === selector) throw error;
					return original.call(this, fixed, ...args);
				}
			};
		}
	}
	const result = await Defuddle(dom.window.document, url, { markdown: true, removeImages: true, useAsync: false });
	const content = String(result.content || "").trim();
	if (!content) throw new Error("HTML extraction returned no usable text. Use read to inspect the raw page or explicitly request rendered retrieval.");
	process.stdout.write(JSON.stringify({ title: result.title || url, byline: result.author || null, siteName: result.site || null, excerpt: result.description || null, content, raw: false, length: content.length, wordCount: result.wordCount || content.split(/\s+/).length, extractorType: result.extractorType, warnings }));
} finally { dom.window.close(); }
