import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const [sdkDir, file] = process.argv.slice(2);
// Resolve the running Pi SDK's package entry, not a second installation in the toolkit.
const sdkPath = createRequire(import.meta.url).resolve(sdkDir);
const { createReadToolDefinition, detectSupportedImageMimeTypeFromFile } = await import(pathToFileURL(sdkPath).href);
const require = createRequire(sdkPath);
const { getImageDimensions } = await import(pathToFileURL(require.resolve("@earendil-works/pi-tui")).href);
const info = await stat(file);
if (!info.isFile() || info.size > 32 * 1024 * 1024) throw new Error("Image input exceeds the regular-file/byte limit");
const buffer = await readFile(file), mime = await detectSupportedImageMimeTypeFromFile(file);
let dimensions;
if (mime === "image/bmp" && buffer.length >= 30) {
	const dib = buffer.readUInt32LE(14);
	dimensions = dib === 12 ? { widthPx: buffer.readUInt16LE(18), heightPx: buffer.readUInt16LE(20) } : { widthPx: Math.abs(buffer.readInt32LE(18)), heightPx: Math.abs(buffer.readInt32LE(22)) };
} else if (mime) dimensions = getImageDimensions(buffer.toString("base64"), mime);
if (!dimensions || !Number.isSafeInteger(dimensions.widthPx) || !Number.isSafeInteger(dimensions.heightPx) || dimensions.widthPx < 1 || dimensions.heightPx < 1 || dimensions.widthPx > 32768 || dimensions.heightPx > 32768 || dimensions.widthPx * dimensions.heightPx > 40_000_000) throw new Error("Image dimensions are invalid or exceed the 40-megapixel / 32768-axis decode limit. Downscale with an image tool first.");
const result = await createReadToolDefinition(process.cwd()).execute("image", { path: file }, undefined);
process.stdout.write(JSON.stringify(result));
