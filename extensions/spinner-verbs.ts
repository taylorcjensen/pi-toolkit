/**
 * Spinner verbs + elapsed timer
 *
 * Replaces "Working..." with a random verb and an elapsed time counter:
 *   ⠋ Noodling... (12s)
 *   ⠋ Spelunking... (1m 05s)
 *
 * New verb picked each turn. Merges work-timer functionality.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const VERBS = [
  "Accomplishing", "Actioning", "Actualizing", "Baking", "Booping",
  "Brewing", "Calculating", "Cerebrating", "Channelling", "Churning",
  "Coalescing", "Cogitating", "Combobulating", "Computing", "Concocting",
  "Conjuring", "Considering", "Contemplating", "Cooking", "Crafting",
  "Creating", "Crunching", "Deciphering", "Deliberating", "Determining",
  "Discombobulating", "Divining", "Doing", "Effecting", "Elucidating",
  "Enchanting", "Envisioning", "Finagling", "Flibbertigibbeting",
  "Forging", "Forming", "Frolicking", "Generating", "Germinating",
  "Hatching", "Herding", "Honking", "Hustling", "Ideating", "Imagining",
  "Incubating", "Inferring", "Jiving", "Manifesting", "Marinating",
  "Meandering", "Moseying", "Mulling", "Mustering", "Musing", "Noodling",
  "Percolating", "Perusing", "Philosophising", "Pondering", "Pontificating",
  "Processing", "Puttering", "Puzzling", "Reticulating", "Ruminating",
  "Scheming", "Schlepping", "Shimmying", "Shucking", "Simmering",
  "Smooshing", "Spelunking", "Spinning", "Stewing", "Sussing",
  "Synthesizing", "Thinking", "Tinkering", "Transmuting", "Unfurling",
  "Unravelling", "Vibing", "Wandering", "Whirring", "Wibbling",
  "Wizarding", "Working", "Wrangling",
];

function pick(): string {
  return VERBS[Math.floor(Math.random() * VERBS.length)];
}

function formatElapsed(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}m ${sec.toString().padStart(2, "0")}s`;
}

function isPrintMode() {
  return process.argv.includes("--print") || process.argv.includes("-p");
}

export default function (pi: ExtensionAPI) {
  if (isPrintMode()) return;

  let verb = pick();
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let startTime = 0;

  function stop() {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  pi.on("before_agent_start", async (_event, ctx) => {
    stop();
    verb = pick();
    startTime = Date.now();
    ctx.ui.setWorkingMessage(`${verb}...`);

    intervalId = setInterval(() => {
      const elapsed = formatElapsed(Date.now() - startTime);
      ctx.ui.setWorkingMessage(`${verb}... (${elapsed})`);
    }, 1000);
  });

  pi.on("turn_start", async (_event, ctx) => {
    verb = pick();
    const elapsed = formatElapsed(Date.now() - startTime);
    ctx.ui.setWorkingMessage(`${verb}... (${elapsed})`);
  });

  pi.on("agent_end", async (_event, ctx) => {
    stop();
    ctx.ui.setWorkingMessage(" ");
  });
  pi.on("session_start", async (_event, ctx) => {
    ctx.ui.setWorkingMessage(" ");
  });
  pi.on("session_shutdown", async () => stop());
}
