import "server-only";
import type { LiveIdentityResolver } from "./identity";

/**
 * Live-mode identity (SPEC.md §13.5, §15.2). Replace this with your application's own
 * authentication. It runs on the server for every `/api/chartpatch/*` request in
 * `CHARTPATCH_MODE=thoughtspot`.
 *
 * Return the signed-in user's `subjectId` (a key of `subjects` in CHARTPATCH_LIVE_CONFIG, which
 * maps it to a ThoughtSpot username), their `tenantKey`, and their `authorizationScopeKey`, all
 * derived from your server-side session — never from request bodies, query strings, or headers
 * the browser controls. Return null when the request is not authenticated; the route then
 * answers 401 AUTH_REQUIRED without minting a token or calling ThoughtSpot.
 *
 * Example with a session library:
 *
 *   export const resolveLiveIdentity: LiveIdentityResolver = async (request) => {
 *     const session = await getSession(request);          // your auth library
 *     if (!session?.user) return null;
 *     const account = await accounts.lookup(session.user.id); // your user directory
 *     return {
 *       subjectId: account.chartpatchSubject,
 *       tenantKey: account.tenant,
 *       authorizationScopeKey: account.analyticsScope,
 *     };
 *   };
 *
 * The reference app ships no implementation that authenticates anyone, so live mode refuses
 * every request until you wire this in.
 */
export const resolveLiveIdentity: LiveIdentityResolver = () => null;
