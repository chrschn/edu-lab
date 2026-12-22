import { t } from '@edulab/i18n';
import { OkResponseSchema } from '@edulab/protocol';
import { useState } from 'react';
import type { FormEvent, ReactElement, ReactNode } from 'react';
import { apiErrorKey, apiRequest } from '../api/api_client.js';
import { useLabStore } from '../store/use_lab_store.js';
import './account.css';

/** A page outside the lab, e.g. opened from a link in a mail. */
function StandalonePage({ children }: { children: ReactNode }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  return (
    <div className="edu-standalone-page">
      <div className="edu-card">
        {children}
        <p>
          <a href="/">{t('PAGE_TO_LAB', undefined, locale)}</a>
        </p>
      </div>
    </div>
  );
}

/** What is stored about whom; the text is to be completed by the operator. */
export function PrivacyPage(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const todo = <p className="edu-placeholder">{t('PRIVACY_TODO', undefined, locale)}</p>;
  return (
    <StandalonePage>
      <h1>{t('PRIVACY_TITLE', undefined, locale)}</h1>
      <h2>{t('PRIVACY_CONTROLLER', undefined, locale)}</h2>
      {todo}
      <h2>{t('PRIVACY_DATA', undefined, locale)}</h2>
      <ul>
        <li>{t('PRIVACY_DATA_ACCOUNT', undefined, locale)}</li>
        <li>{t('PRIVACY_DATA_PROGRAMS', undefined, locale)}</li>
        <li>{t('PRIVACY_DATA_GROUPS', undefined, locale)}</li>
        <li>{t('PRIVACY_DATA_COOKIE', undefined, locale)}</li>
        <li>{t('PRIVACY_DATA_BROWSER', undefined, locale)}</li>
        <li>{t('PRIVACY_DATA_STATISTICS', undefined, locale)}</li>
      </ul>
      <h2>{t('PRIVACY_RETENTION', undefined, locale)}</h2>
      {todo}
      <h2>{t('PRIVACY_RIGHTS', undefined, locale)}</h2>
      {todo}
    </StandalonePage>
  );
}

/** Confirms an email address with the token from the link in the mail after a user click. */
export function VerifyPage({ token }: { token: string }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [verified, setVerified] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    if (pending || verified) return;
    setPending(true);
    setError(null);
    apiRequest(OkResponseSchema, 'POST', '/api/account/verify', { token })
      .then(() => setVerified(true))
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)))
      .finally(() => setPending(false));
  };

  return (
    <StandalonePage>
      <h1>{t('VERIFY_TITLE', undefined, locale)}</h1>
      {error ? (
        <p className="edu-account-error">{error}</p>
      ) : verified ? (
        <p className="edu-verified">{t('VERIFY_DONE', undefined, locale)}</p>
      ) : (
        <div className="edu-account-actions">
          <button
            type="button"
            className="edu-modal-btn primary"
            onClick={confirm}
            disabled={pending || !token}
          >
            {t(pending ? 'LOADING' : 'VERIFY_CONFIRM', undefined, locale)}
          </button>
        </div>
      )}
    </StandalonePage>
  );
}

/** Sets a new password with the token from the link in the mail, without opening the lab. */
export function ResetPage({ token }: { token: string }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    apiRequest(OkResponseSchema, 'POST', '/api/account/reset', { token, password })
      .then(() => setDone(true))
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  return (
    <StandalonePage>
      <h1>{t('RESET_TITLE', undefined, locale)}</h1>
      {done ? (
        <p className="edu-verified">{t('RESET_DONE', undefined, locale)}</p>
      ) : (
        <form className="edu-account-form" onSubmit={submit}>
          <label className="edu-account-field">
            {t('PASSWORD_NEW', undefined, locale)}
            <input
              type="password"
              value={password}
              minLength={8}
              autoComplete="new-password"
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
          </label>
          <p className="edu-account-hint">{t('PASSWORD_MIN_LENGTH', undefined, locale)}</p>
          {error && (
            <p className="edu-account-error" role="alert">
              {error}
            </p>
          )}
          <div className="edu-account-actions">
            <button type="submit" className="edu-modal-btn primary" disabled={password.length < 8}>
              {t('RESET_SUBMIT', undefined, locale)}
            </button>
          </div>
        </form>
      )}
    </StandalonePage>
  );
}
