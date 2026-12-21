import { t } from '@edulab/i18n';
import type { PictureId, SessionUser } from '@edulab/protocol';
import {
  ClassLookupResponseSchema,
  OkResponseSchema,
  PICTURE_IDS,
  PICTURE_PASSWORD_LENGTH,
  SessionResponseSchema,
  formatClassCode,
  normalizeClassCode,
} from '@edulab/protocol';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactElement, ReactNode } from 'react';
import { apiErrorKey, apiRequest } from '../api/api_client.js';
import { refreshSession } from '../api/cloud_programs.js';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import { PictureCredit } from './picture_credit.js';
import { PICTURE_URLS } from './pictures.js';
import { forgetGroup, recentGroups, rememberGroup } from './recent_groups.js';
import './account.css';

/** What the account tab shows: logging in, signing up, or setting a new password. */
type AccountMode = 'login' | 'signup' | 'forgot' | 'code';

/** The login dialog: an own account, or a group's member with class code and pictures. */
export function LoginDialog(): ReactElement | null {
  const dialog = useLabStore((s) => s.accountDialog);
  const classCode = useLabStore((s) => s.loginClassCode);
  const locale = useLabStore((s) => s.locale);
  const [tab, setTab] = useState<'account' | 'group'>(classCode ? 'group' : 'account');
  if (!dialog) return null;
  const close = () => useLabStore.getState().setAccountDialog(null);
  const shownTab = classCode ? 'group' : tab;

  return (
    <div className="edu-modal-backdrop" onClick={close}>
      <div
        className="edu-modal edu-account-dialog"
        role="dialog"
        aria-label={t('MENU_LOGIN', undefined, locale)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="edu-account-tabs" role="tablist">
          {(['account', 'group'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={shownTab === id}
              className={shownTab === id ? 'active' : ''}
              onClick={() => {
                setTab(id);
                useLabStore.setState({ loginClassCode: null });
              }}
            >
              <Icon name={id === 'account' ? 'account' : 'group'} />
              {t(id === 'account' ? 'LOGIN_TAB_ACCOUNT' : 'LOGIN_TAB_GROUP', undefined, locale)}
            </button>
          ))}
          <button
            type="button"
            className="edu-icon-btn edu-account-close"
            onClick={close}
            aria-label={t('BUTTON_CLOSE', undefined, locale)}
          >
            <Icon name="close" />
          </button>
        </div>
        {dialog === 'save' && (
          <p className="edu-account-notice edu-login-reason">
            <Icon name="fileSave" />
            {t('LOGIN_TO_SAVE', undefined, locale)}
          </p>
        )}
        {shownTab === 'account' ? (
          <AccountTab initialMode={dialog === 'signup' ? 'signup' : 'login'} onDone={close} />
        ) : (
          <GroupTab initialCode={classCode ?? ''} onDone={close} />
        )}
      </div>
    </div>
  );
}

/** Greets the user who just logged in, and asks for the program's name if they log in to save. */
function welcome(user: SessionUser | null): void {
  const { showToast, locale, setSessionUser, accountDialog, setProgramDialog } =
    useLabStore.getState();
  setSessionUser(user);
  if (!user) return;
  showToast('success', t('LOGIN_WELCOME', { name: user.account }, locale));
  if (accountDialog === 'save') setProgramDialog('save');
}

/** A labelled text field, with an optional link beside the label. */
function Field(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  hint?: string;
  inputMode?: 'numeric' | 'email' | 'text';
  maxLength?: number;
  action?: ReactNode;
}): ReactElement {
  const id = useId();
  return (
    <div className="edu-account-field">
      <span className="edu-account-field-head">
        <label htmlFor={id}>{props.label}</label>
        {props.action}
      </span>
      <input
        id={id}
        type={props.type ?? 'text'}
        value={props.value}
        autoComplete={props.autoComplete}
        autoFocus={props.autoFocus}
        inputMode={props.inputMode}
        maxLength={props.maxLength}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.hint && <span className="edu-account-hint">{props.hint}</span>}
    </div>
  );
}

function AccountTab(props: { initialMode: AccountMode; onDone: () => void }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [mode, setMode] = useState<AccountMode>(props.initialMode);
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [passwordRepeat, setPasswordRepeat] = useState('');
  const [remember, setRemember] = useState(true);
  const [adult, setAdult] = useState(false);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(t(apiErrorKey(e), undefined, locale));
    } finally {
      setBusy(false);
    }
  };

  const switchTo = (next: AccountMode) => {
    setMode(next);
    setPasswordRepeat('');
    setError(null);
    setNotice(null);
  };

  const sendCode = async () => {
    await apiRequest(OkResponseSchema, 'POST', '/api/account/forgot', { account });
    setNotice(t('FORGOT_SENT', undefined, locale));
    setPassword('');
    setMode('code');
  };

  const passwordMismatch =
    mode === 'signup' && Boolean(passwordRepeat) && password !== passwordRepeat;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'signup' && password !== passwordRepeat) {
      setError(t('PASSWORD_MISMATCH', undefined, locale));
      return;
    }
    void run(async () => {
      if (mode === 'login') {
        const { user } = await apiRequest(SessionResponseSchema, 'POST', '/api/account/login', {
          account,
          password,
          remember,
        });
        welcome(user);
        props.onDone();
      } else if (mode === 'signup') {
        const { user } = await apiRequest(SessionResponseSchema, 'POST', '/api/account/signup', {
          account,
          password,
          ageConfirmed16: adult,
          ...(email.trim() ? { email: email.trim() } : {}),
        });
        welcome(user);
        if (email.trim()) {
          const key = adult ? 'SIGNUP_CHECK_MAIL' : 'SIGNUP_CHECK_PARENTS_MAIL';
          useLabStore.getState().showToast('info', t(key, undefined, locale));
        }
        props.onDone();
      } else if (mode === 'forgot') {
        await sendCode();
      } else {
        // The lab's program stays: the code is typed here, and this tab is logged in.
        await apiRequest(OkResponseSchema, 'POST', '/api/account/reset', {
          account,
          code: code.trim(),
          password,
        });
        welcome(await refreshSession());
        props.onDone();
      }
    });
  };

  const passwordHint =
    mode === 'signup' || mode === 'code'
      ? t(password.length >= 12 ? 'PASSWORD_STRONG' : 'PASSWORD_MIN_LENGTH', undefined, locale)
      : undefined;
  const titleKey = {
    login: 'LOGIN_TITLE',
    signup: 'SIGNUP_TITLE',
    forgot: 'FORGOT_TITLE',
    code: 'RESET_CODE_TITLE',
  }[mode];

  return (
    <form className="edu-modal-body edu-account-form" onSubmit={submit}>
      <h2 className="edu-account-title">{t(titleKey, undefined, locale)}</h2>
      {mode === 'forgot' && (
        <p className="edu-account-hint">{t('FORGOT_HINT', undefined, locale)}</p>
      )}
      {notice && mode === 'code' && <p className="edu-account-notice">{notice}</p>}
      <Field
        label={t('ACCOUNT_NAME', undefined, locale)}
        value={account}
        onChange={setAccount}
        autoComplete="username"
        autoFocus={mode !== 'code'}
      />
      {mode === 'code' && (
        <Field
          label={t('RESET_CODE', undefined, locale)}
          value={code}
          onChange={setCode}
          inputMode="numeric"
          maxLength={6}
          autoComplete="one-time-code"
          autoFocus
        />
      )}
      {mode !== 'forgot' && (
        <Field
          label={t(mode === 'code' ? 'PASSWORD_NEW' : 'PASSWORD', undefined, locale)}
          value={password}
          onChange={setPassword}
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          hint={passwordHint}
          action={
            mode === 'login' && (
              <button type="button" className="edu-link-btn" onClick={() => switchTo('forgot')}>
                {t('LOGIN_FORGOT', undefined, locale)}
              </button>
            )
          }
        />
      )}
      {mode === 'signup' && (
        <Field
          label={t('PASSWORD_REPEAT', undefined, locale)}
          value={passwordRepeat}
          onChange={setPasswordRepeat}
          type="password"
          autoComplete="new-password"
        />
      )}
      {mode === 'login' && (
        <label className="edu-account-check">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          {t('LOGIN_REMEMBER', undefined, locale)}
        </label>
      )}
      {mode === 'signup' && (
        <>
          <label className="edu-account-check">
            <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
            {t('SIGNUP_AGE_16', undefined, locale)}
          </label>
          {/* Under 16, the address is the parents'. */}
          <Field
            label={t(
              adult ? 'SIGNUP_EMAIL_OPTIONAL' : 'SIGNUP_PARENTS_EMAIL_OPTIONAL',
              undefined,
              locale,
            )}
            value={email}
            onChange={setEmail}
            type="email"
            inputMode="email"
            autoComplete={adult ? 'email' : 'off'}
            hint={t(adult ? 'SIGNUP_EMAIL_HINT' : 'SIGNUP_PARENTS_EMAIL_HINT', undefined, locale)}
          />
          <p className="edu-account-hint">
            {t('SIGNUP_PRIVACY_NOTE', undefined, locale)}{' '}
            <a href="/privacy" target="_blank" rel="noopener">
              {t('PRIVACY_TITLE', undefined, locale)}
            </a>
          </p>
        </>
      )}
      {(error || passwordMismatch) && (
        <p className="edu-account-error" role="alert">
          {error ?? t('PASSWORD_MISMATCH', undefined, locale)}
        </p>
      )}
      <button
        type="submit"
        className="edu-modal-btn primary edu-account-submit"
        disabled={
          busy ||
          !account.trim() ||
          (mode !== 'forgot' && !password) ||
          (mode === 'signup' && password !== passwordRepeat)
        }
      >
        {t(
          {
            login: 'MENU_LOGIN',
            signup: 'SIGNUP_SUBMIT',
            forgot: 'FORGOT_SUBMIT',
            code: 'RESET_SUBMIT',
          }[mode],
          undefined,
          locale,
        )}
      </button>
      {mode === 'login' || mode === 'signup' ? (
        <>
          <p className="edu-account-divider">
            <span>
              {t(mode === 'login' ? 'LOGIN_NEW_HERE' : 'SIGNUP_HAVE_ACCOUNT', undefined, locale)}
            </span>
          </p>
          <button
            type="button"
            className="edu-modal-btn secondary edu-account-submit"
            onClick={() => switchTo(mode === 'login' ? 'signup' : 'login')}
          >
            {t(mode === 'login' ? 'LOGIN_CREATE_ACCOUNT' : 'MENU_LOGIN', undefined, locale)}
          </button>
        </>
      ) : (
        <>
          {mode === 'forgot' ? (
            <p className="edu-account-hint">{t('FORGOT_NO_EMAIL', undefined, locale)}</p>
          ) : (
            <p className="edu-account-hint">
              {t('RESET_NO_CODE', undefined, locale)}{' '}
              <button
                type="button"
                className="edu-link-btn"
                disabled={busy}
                onClick={() => void run(sendCode)}
              >
                {t('RESET_RESEND', undefined, locale)}
              </button>
            </p>
          )}
          <div className="edu-account-links">
            <button type="button" onClick={() => switchTo('login')}>
              {t('LOGIN_BACK_TO_LOGIN', undefined, locale)}
            </button>
          </div>
        </>
      )}
    </form>
  );
}

/** The group member's login: class code, then their nickname, then their pictures. */
function GroupTab(props: { initialCode: string; onDone: () => void }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const initial = normalizeClassCode(props.initialCode);
  const [letters, setLetters] = useState(initial.slice(0, 3));
  const [digits, setDigits] = useState(initial.slice(3, 6));
  const [group, setGroup] = useState<{ name: string; classCode: string } | null>(null);
  const [members, setMembers] = useState<string[]>([]);
  const [nickname, setNickname] = useState<string | null>(null);
  const [pictures, setPictures] = useState<PictureId[]>([]);
  const [recent, setRecent] = useState(recentGroups);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lookUp = async (code: string) => {
    setBusy(true);
    setError(null);
    try {
      const found = await apiRequest(
        ClassLookupResponseSchema,
        'GET',
        `/api/class/${encodeURIComponent(code)}`,
      );
      setGroup(found.group);
      setMembers(found.members);
    } catch (e) {
      if (apiErrorKey(e) === 'ACCOUNT_ERROR_not_found') setRecent(forgetGroup(code));
      setError(
        t(
          apiErrorKey(e) === 'ACCOUNT_ERROR_not_found' ? 'GROUP_CODE_UNKNOWN' : apiErrorKey(e),
          undefined,
          locale,
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  // A code from the card's QR link is looked up right away.
  const lookUpRef = useRef(lookUp);
  lookUpRef.current = lookUp;
  useEffect(() => {
    if (initial.length === 6) void lookUpRef.current(initial);
  }, [initial]);

  const pick = async (picture: PictureId) => {
    if (!group || !nickname) return;
    const next = [...pictures, picture];
    setPictures(next);
    if (next.length < PICTURE_PASSWORD_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      const { user } = await apiRequest(SessionResponseSchema, 'POST', '/api/class/login', {
        classCode: group.classCode,
        nickname,
        pictures: next,
      });
      useLabStore.setState({ loginClassCode: null });
      rememberGroup(group.classCode);
      welcome(user);
      props.onDone();
    } catch (e) {
      setPictures([]);
      setError(
        t(
          apiErrorKey(e) === 'ACCOUNT_ERROR_invalid_credentials'
            ? 'GROUP_PICTURES_WRONG'
            : apiErrorKey(e),
          undefined,
          locale,
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  if (!group) {
    const code = normalizeClassCode(letters + digits);
    return (
      <form
        className="edu-modal-body edu-account-form"
        onSubmit={(e) => {
          e.preventDefault();
          void lookUp(code);
        }}
      >
        <h2 className="edu-account-title">{t('GROUP_CODE_TITLE', undefined, locale)}</h2>
        <p className="edu-account-hint">{t('GROUP_CODE_HINT', undefined, locale)}</p>
        <div className="edu-class-code" aria-label={t('GROUP_CODE', undefined, locale)}>
          <input
            aria-label={t('GROUP_CODE_LETTERS', undefined, locale)}
            value={letters}
            maxLength={3}
            autoFocus
            autoCapitalize="characters"
            autoComplete="off"
            onChange={(e) => {
              // A whole pasted code fills both parts.
              const typed = normalizeClassCode(e.target.value);
              setLetters(typed.slice(0, 3));
              if (typed.length > 3) setDigits(typed.slice(3, 6));
              if (typed.length >= 3) document.getElementById('edu-class-code-digits')?.focus();
            }}
          />
          <span aria-hidden="true">–</span>
          <input
            id="edu-class-code-digits"
            aria-label={t('GROUP_CODE_DIGITS', undefined, locale)}
            value={digits}
            maxLength={3}
            inputMode="numeric"
            autoComplete="off"
            onChange={(e) => setDigits(e.target.value.replace(/\D/g, ''))}
          />
        </div>
        {error && (
          <p className="edu-account-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="edu-modal-btn primary edu-account-submit"
          disabled={busy || code.length !== 6}
        >
          {t('BUTTON_CONTINUE', undefined, locale)}
        </button>
        {recent.length > 0 && (
          <div className="edu-recent-groups">
            <span className="edu-account-hint">{t('GROUP_RECENT', undefined, locale)}</span>
            <ul>
              {recent.map((recentCode) => (
                <li key={recentCode}>
                  <button
                    type="button"
                    className="edu-recent-group"
                    disabled={busy}
                    onClick={() => {
                      setLetters(recentCode.slice(0, 3));
                      setDigits(recentCode.slice(3, 6));
                      void lookUp(recentCode);
                    }}
                  >
                    {formatClassCode(recentCode)}
                  </button>
                  <button
                    type="button"
                    className="edu-icon-btn"
                    aria-label={t(
                      'GROUP_RECENT_FORGET',
                      { code: formatClassCode(recentCode) },
                      locale,
                    )}
                    onClick={() => setRecent(forgetGroup(recentCode))}
                  >
                    <Icon name="close" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
    );
  }

  if (!nickname) {
    return (
      <div className="edu-modal-body edu-account-form">
        <h2 className="edu-account-title">
          {group.name} · {formatClassCode(group.classCode)}
        </h2>
        <p className="edu-account-hint">{t('GROUP_PICK_NAME', undefined, locale)}</p>
        <div className="edu-member-grid">
          {members.map((name) => (
            <button key={name} type="button" onClick={() => setNickname(name)}>
              {name}
            </button>
          ))}
        </div>
        <div className="edu-account-links">
          <button type="button" onClick={() => setGroup(null)}>
            {t('LOGIN_BACK', undefined, locale)}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="edu-modal-body edu-account-form">
      <h2 className="edu-account-title">{t('GROUP_PICK_PICTURES', { name: nickname }, locale)}</h2>
      <div className="edu-picture-slots" aria-live="polite">
        {Array.from({ length: PICTURE_PASSWORD_LENGTH }, (_, i) => (
          <span key={i} className={i < pictures.length ? 'filled' : ''} />
        ))}
      </div>
      <div className="edu-picture-pad">
        {PICTURE_IDS.map((id) => (
          <button
            key={id}
            type="button"
            disabled={busy}
            aria-label={t(`PICTURE_${id}`, undefined, locale)}
            onClick={() => void pick(id)}
          >
            <img src={PICTURE_URLS[id]} alt="" />
          </button>
        ))}
      </div>
      <PictureCredit />
      {error && (
        <p className="edu-account-error" role="alert">
          {error}
        </p>
      )}
      <div className="edu-account-links">
        <button type="button" onClick={() => setPictures(pictures.slice(0, -1))}>
          {t('GROUP_PICTURE_UNDO', undefined, locale)}
        </button>
        <button
          type="button"
          onClick={() => {
            setNickname(null);
            setPictures([]);
          }}
        >
          {t('LOGIN_BACK', undefined, locale)}
        </button>
      </div>
    </div>
  );
}
