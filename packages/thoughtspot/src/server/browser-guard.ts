/**
 * Resolved instead of the server entry when a bundler targets browsers (the `browser` export
 * condition). Importing it fails loudly so server code never ships to a client.
 */
throw new Error(
  "@chartpatch/thoughtspot/server is server-only and cannot be imported in a browser bundle. " +
    "Call it from your application server and send only normalized datasets to the browser.",
);

export {};
