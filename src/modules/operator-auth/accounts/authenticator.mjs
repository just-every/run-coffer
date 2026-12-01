import { deny } from '../errors.mjs';
import { requirePost } from '../http.mjs';
import { matchingTotpStep, newTotpSecret, openTotpSecret, sealTotpSecret, totpSetupKey } from '../identity/totp.mjs';

const enrollmentMs = 10 * 60 * 1000;

export function authenticatorSettings({ config, store, clock, authenticate, limit, requireFreshProof }) {
  async function current(request) {
    const actor = await authenticate(request);
    if (!actor) deny('unauthenticated', 401);
    return actor;
  }
  async function pending(actor, now) {
    return store.first(`SELECT sealed_secret FROM oa_authenticators
      WHERE operator_id=? AND pending_session_id=? AND pending_expires_at>?`, [actor.operator.id, actor.id, now]);
  }

  return {
    async authenticatorSettings(request) {
      const actor = await current(request);
      if (await store.authenticator(actor.operator.id)) return { enabled: true };
      const setup = await pending(actor, clock());
      return setup
        ? { enabled: false, setupKey: totpSetupKey(await openTotpSecret(config.SESSION_SECRET, actor.operator.id, setup.sealed_secret)), email: actor.operator.email }
        : { enabled: false };
    },
    async startAuthenticator(request) {
      requirePost(request, config);
      const actor = await current(request);
      await requireFreshProof(actor);
      const secret = await sealTotpSecret(config.SESSION_SECRET, actor.operator.id, newTotpSecret());
      const now = clock(), fence = store.actorFence(actor, now);
      const started = await store.first(`INSERT INTO oa_authenticators(operator_id,sealed_secret,pending_session_id,pending_expires_at)
        SELECT ?,?,?,? WHERE ${fence.sql} ON CONFLICT(operator_id) DO UPDATE SET sealed_secret=excluded.sealed_secret,
        pending_session_id=excluded.pending_session_id,pending_expires_at=excluded.pending_expires_at
        WHERE oa_authenticators.last_used_step IS NULL RETURNING operator_id`,
      [actor.operator.id, secret, actor.id, now + enrollmentMs, ...fence.args]);
      if (!started) deny('authenticator_setup_unavailable', 409);
    },
    async enableAuthenticator(request, { code }) {
      requirePost(request, config);
      const actor = await current(request);
      const setup = await pending(actor, clock());
      if (!setup) deny('authenticator_setup_unavailable', 409);
      await limit(request, actor.operator.email, 'authenticator-enrollment');
      const secret = await openTotpSecret(config.SESSION_SECRET, actor.operator.id, setup.sealed_secret);
      const step = await matchingTotpStep(secret, code, clock());
      if (step === null) deny('invalid_authenticator_code', 400);
      const now = clock(), fence = store.actorFence(actor, now);
      const enabled = await store.first(`UPDATE oa_authenticators SET last_used_step=?,pending_session_id=NULL,pending_expires_at=NULL
        WHERE operator_id=? AND sealed_secret=? AND pending_session_id=? AND pending_expires_at>? AND ${fence.sql} RETURNING operator_id`,
      [step, actor.operator.id, setup.sealed_secret, actor.id, now, ...fence.args]);
      if (!enabled) deny('authenticator_setup_unavailable', 409);
    },
  };
}
