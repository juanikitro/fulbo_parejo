# Restore Fulbo Parejo branding and web app install guidance

T6A / S10 restores the public page title, icons, install manifest link and social-card markup lost between `c901dbd` and `5379a68`. It adds the signed-in install button back to the current header without changing the wordmark, roster startup, OAuth redirects or hosting configuration.

## Behavior

| Surface | Contract |
| --- | --- |
| Install button | Available in the signed-in header, including after dismissing a reminder. Hidden in standalone mode or after the browser confirms installation. No automatic prompt on sign-in. |
| Install dialog | A [native modal](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal) with keyboard focus and Escape dismissal. It shows the [browser's optional install prompt](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event) only on a click; otherwise it offers Safari, Android or desktop instructions. |
| Dismissal | The existing versioned browser key stores a 30-day reminder deferral, with an in-memory fallback when storage is blocked. It contains only a timestamp. The manual entry point remains available. |
| Service worker | The existing root worker registers after load in secure contexts. It has no fetch listener, cache operations or offline fallback. Registration failure does not block the application. |
| Social metadata | Uses Vite's build base for the canonical and image URLs; the default build contains `/` and `/og-image.png`. No current page URL, invite token or legacy hosting origin is used. |

## Integration seams

- Keep the `useInstallPrompt(userId)` hook, conditional header button and dialog when reconciling `App.tsx`. T6B may call `installPrompt.remindAfterMilestone({ kind: 'first-roster-saved' })` only after the first explicitly created roster is successfully persisted and the initiating account is still current. Do not invoke it on account initialization, auto-provision, invite acceptance, a rename or a failed save. This lane deliberately has no caller for the milestone.
- Crawlers that require absolute URLs should be tested against a build using an explicitly verified public frontend origin. The existing Vite build supports `npm run build -- --base=https://<verified-public-origin>/`; this also makes bundle asset URLs absolute, so use only the frontend's own origin. No public origin was verified here, and no deployment settings were changed.

## Local verification

- Docker: `npm test -- src/lib/pwaInstall.test.ts` failed against the missing behavior, then passed 4/4; `npm test` passed 55/55 and `npm run build` passed.
- Built HTML and copied assets were checked with the default base and with a synthetic absolute build base. Local Caddy using the unchanged web config served the manifest, worker and icons/image with their expected MIME types and `nosniff`; a synthetic invite query did not appear in the HTML.
- Orca exercised the built app with a synthetic loopback session and roster. No dialog opened on sign-in; the desktop manual dialog opened with Enter and closed with Escape, restored focus and wrote the expected expiry. An emulated iPhone showed the Safari steps with no horizontal overflow. The worker controlled the loopback origin, auth/API fixture requests returned 200 and Cache Storage stayed empty.
- Native OS installation, real Safari/Android, public social crawler previews and message-app cache behavior were not verified.
