// Cross-origin isolation, so that the model's runtime can use several threads
// (docs/designs/model-stage.md, goal G26). With the embedder policy, every script and worker the
// page loads must come from our own origin or say it may be embedded.
export const isolationHeaders = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

/**
 * The content security policy and the isolation headers, sent on every response that serves the
 * built app. `modelHost` is the origin the model's pieces come from when it is not our own; the
 * engine's model settings name it, and server code may not import them. `formAction` is the one
 * origin a form may post to: only the hand-off page has one, Razorpay's checkout.
 */
export function securityHeaders(modelHost?: string, formAction?: string): Record<string, string> {
  // Scripts, workers, fonts and connections come only from our own origin; WebAssembly
  // needs 'wasm-unsafe-eval'. Sent as a header so the engine worker gets it too:
  // a worker does not inherit a <meta> policy from the page.
  const contentSecurityPolicy = [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self'",
    modelHost === undefined ? "connect-src 'self'" : `connect-src 'self' ${modelHost}`,
    "img-src 'self'",
    "font-src 'self'",
    "style-src 'self'",
    "base-uri 'none'",
    formAction === undefined ? "form-action 'none'" : `form-action ${formAction}`,
    "frame-ancestors 'none'",
  ].join("; ");
  return { "Content-Security-Policy": contentSecurityPolicy, ...isolationHeaders };
}
