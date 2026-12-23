/**
 * Starting pnpm, npm, and npx from Node on Windows.
 *
 * There they are `.cmd` shims, which Node refuses to start directly and only runs through
 * cmd.exe. `shellLine` builds the command line for that shell. On other platforms nothing here
 * applies: callers pass the command and its arguments as usual.
 *
 * Plain JavaScript, so `build-site.mjs` can import it without a TypeScript loader.
 */
export const WINDOWS = process.platform === "win32";

const SHIMS = new Set(["pnpm", "npm", "npx"]);

/**
 * True when `command` must go through cmd.exe on this platform.
 * @param {string} command
 * @param {boolean} [windows]
 * @returns {boolean}
 */
export const isShim = (command, windows = WINDOWS) => windows && SHIMS.has(command);

/**
 * One cmd.exe command line. Every argument is quoted, because cmd.exe drops an unquoted `^` and
 * splits on spaces. The command name is not: a quoted name found on PATH makes the shim's
 * `%~dp0` resolve to the current directory, and it then looks for Node's files there.
 *
 * Backslashes before the closing quote are doubled, or the program would read `\"` as a literal
 * quote. Refuse embedded quotes, environment expansion (% or !), and line breaks to keep
 * each argument intact through the shell and the shim.
 * @param {string} command
 * @param {readonly string[]} args
 * @returns {string}
 */
export function shellLine(command, args) {
  if (!SHIMS.has(command)) throw new Error("Expected a pnpm, npm, or npx shim.");
  const quoted = args.map((arg) => {
    if (/["%!\r\n]/.test(arg) || arg.includes("\0"))
      throw new Error(`Cannot pass ${JSON.stringify(arg)} to ${command} through cmd.exe.`);
    return `"${arg.replace(/\\+$/, (tail) => tail + tail)}"`;
  });
  return [command, ...quoted].join(" ");
}
