import { loadLocale, t } from '@edulab/i18n';
import { OkResponseSchema } from '@edulab/protocol';
import { useEffect, useState } from 'react';
import type { FormEvent, ReactElement, ReactNode } from 'react';
import imprintMarkdown from '../../../../docs/legal/impressum.md?raw';
import privacyMarkdown from '../../../../docs/legal/datenschutzerklaerung.md?raw';
import { apiErrorKey, apiRequest } from '../api/api_client.js';
import { refreshSession } from '../api/cloud_programs.js';
import { SimpleMarkdown } from '../components/simple_markdown.js';
import { useLabStore } from '../store/use_lab_store.js';
import './account.css';

/** A page outside the lab, e.g. opened from a link in a mail. */
function StandalonePage({
  wide = false,
  children,
}: {
  wide?: boolean;
  children: ReactNode;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  return (
    <div className={`edu-standalone-page${wide ? ' wide' : ''}`}>
      <div className="edu-card">
        {children}
        <p className="edu-standalone-back">
          <a href="/">{t('PAGE_TO_LAB', undefined, locale)}</a>
        </p>
      </div>
    </div>
  );
}

/** The German privacy policy, built directly from `docs/legal/datenschutzerklaerung.md`. */
export function PrivacyPage(): ReactElement {
  const chatDebug = useLabStore((s) => s.chatDebug);
  const productionUrl = useLabStore((s) => s.productionUrl);
  const [deLoaded, setDeLoaded] = useState(false);
  useEffect(() => {
    void refreshSession();
    let cancelled = false;
    void loadLocale('de').then(() => {
      if (!cancelled) setDeLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <StandalonePage wide>
      {chatDebug && deLoaded && (
        <div className="edu-legal-doc edu-legal-dev-notice" role="note">
          <SimpleMarkdown
            text={t('PRIVACY_DEV_ADDENDUM', { productionUrl }, 'de')}
            allowDocumentSyntax
          />
        </div>
      )}
      <div className="edu-legal-doc">
        <SimpleMarkdown text={privacyMarkdown} allowDocumentSyntax />
      </div>
    </StandalonePage>
  );
}

/** The German imprint, built directly from `docs/legal/impressum.md`. */
export function ImprintPage(): ReactElement {
  return (
    <StandalonePage wide>
      <div className="edu-legal-doc">
        <SimpleMarkdown text={imprintMarkdown} allowDocumentSyntax />
      </div>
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
