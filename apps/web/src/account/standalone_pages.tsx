import { loadLocale, t } from '@edulab/i18n';
import { OkResponseSchema } from '@edulab/protocol';
import { useEffect, useState } from 'react';
import type { FormEvent, ReactElement, ReactNode } from 'react';
import { apiErrorKey, apiRequest } from '../api/api_client.js';
import { refreshSession } from '../api/cloud_programs.js';
import { SimpleMarkdown } from '../components/simple_markdown.js';
import { useLabStore } from '../store/use_lab_store.js';
import './account.css';

type LegalDocumentFile = 'privacy.md' | 'imprint.md';
type LegalTitleKey = 'PRIVACY_TITLE' | 'IMPRINT_TITLE';

const MAX_LEGAL_MARKDOWN_CHARS = 200_000;

/** Fetches an operator-mounted legal markdown file, or returns `null` when unconfigured. */
async function fetchLegalMarkdown(fileName: LegalDocumentFile): Promise<string | null> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${fileName}`, {
      cache: 'no-cache',
    });
    if (!response.ok) return null;
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    // Guard against SPA HTML fallbacks or JSON mocks when no markdown file is mounted.
    if (contentType.includes('text/html') || contentType.includes('application/json')) {
      return null;
    }
    const text = (await response.text()).slice(0, MAX_LEGAL_MARKDOWN_CHARS).trim();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

/** Renders an operator-mounted legal markdown document or a neutral placeholder when absent. */
function LegalDocumentBody({
  fileName,
  titleKey,
}: {
  fileName: LegalDocumentFile;
  titleKey: LegalTitleKey;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [markdown, setMarkdown] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setMarkdown(undefined);
    void fetchLegalMarkdown(fileName).then((text) => {
      if (!cancelled) setMarkdown(text);
    });
    return () => {
      cancelled = true;
    };
  }, [fileName]);

  if (markdown === undefined) {
    return <p>{t('LOADING', undefined, locale)}</p>;
  }
  if (markdown === null) {
    return (
      <div className="edu-legal-doc">
        <h1>{t(titleKey, undefined, locale)}</h1>
        <p>{t('PRIVACY_TODO', undefined, locale)}</p>
      </div>
    );
  }
  return (
    <div className="edu-legal-doc">
      <SimpleMarkdown text={markdown} allowDocumentSyntax />
    </div>
  );
}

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

/** The privacy policy page, loaded at runtime from `/privacy.md`. */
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
      <LegalDocumentBody fileName="privacy.md" titleKey="PRIVACY_TITLE" />
    </StandalonePage>
  );
}

/** The imprint page, loaded at runtime from `/imprint.md`. */
export function ImprintPage(): ReactElement {
  return (
    <StandalonePage wide>
      <LegalDocumentBody fileName="imprint.md" titleKey="IMPRINT_TITLE" />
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
