import { escapeHtml } from './http.mjs';
import { pageResponse } from './page.mjs';

export const AUTHENTICATOR_SETTINGS_PATH = '/auth/settings/authenticator';

const codeField = '<label for="authenticator-code">Authenticator code</label>'
  + '<input id="authenticator-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>';
const invalidCodeNotice = '<p class="notice" role="alert">That code did not work. Try the latest code from your authenticator app.</p>';

export function authenticatorSettingsPage(branding, state, { method, error }) {
  const { enabled, setupKey, email } = state;
  let content = '<p>Use an authenticator app to add a second step to your email-link sign-in.</p>'
    + `<form method="post" action="${AUTHENTICATOR_SETTINGS_PATH}/start"><button>Set up authenticator</button></form>`;
  if (enabled) content = '<p role="status">Authenticator codes are on. After opening a sign-in email link, enter a new code from your app.</p>';
  else if (error === 'step_up_required') content = '<p class="notice" role="alert">Confirm your identity by email before setting up an authenticator.</p>'
    + `<form method="post" action="/auth/step-up"><input type="hidden" name="action" value="authenticator:enroll"><input type="hidden" name="returnTo" value="${AUTHENTICATOR_SETTINGS_PATH}"><button>Email a confirmation link</button></form>`;
  else if (setupKey) content = (error === 'invalid_authenticator_code' ? invalidCodeNotice : '')
    + `<p>Add a time-based account for ${escapeHtml(branding.productName)} (${escapeHtml(email)}) in your authenticator app. Enter this setup key manually and keep it private.</p>
    <p><code aria-label="Setup key">${escapeHtml(setupKey)}</code></p>
    <form method="post" action="${AUTHENTICATOR_SETTINGS_PATH}">${codeField}<button>Enable authenticator</button></form>`;
  return pageResponse({
    branding, heading: 'Account security',
    content: content + '<p class="secondary-link"><a href="/app">Back to Coffer</a></p>',
    status: error === 'step_up_required' ? 403 : error ? 400 : 200, method, referrer: 'strict-origin',
  });
}

export function authenticatorConfirmationPage(branding, token, invalidCode) {
  return pageResponse({
    branding, heading: 'Enter your authenticator code',
    content: (invalidCode ? invalidCodeNotice : '') + '<p>Enter the six-digit code from your authenticator app to finish signing in.</p>'
      + `<form method="post" action="/auth/confirm"><input type="hidden" name="token" value="${escapeHtml(token)}">${codeField}<button>Sign in</button></form>`,
    status: invalidCode ? 400 : 200, referrer: 'strict-origin',
  });
}
