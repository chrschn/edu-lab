import { t } from '@edulab/i18n';
import type { MemberCard } from '@edulab/protocol';
import { formatClassCode } from '@edulab/protocol';
import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import { PICTURE_URLS } from './pictures.js';
import './account.css';

/** The address a card's QR code opens, which logs the member into their group. */
export function joinUrl(classCode: string): string {
  return `${window.location.origin}/join/${formatClassCode(classCode)}`;
}

/** A QR code as an SVG path, one square per dark module. */
function QrCode({ text }: { text: string }): ReactElement {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    let d = '';
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) d += `M${col + 2} ${row + 2}h1v1h-1z`;
      }
    }
    // Two modules of quiet zone on each side.
    return { size: count + 4, path: d };
  }, [text]);
  return (
    <svg className="edu-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={text}>
      <path d={path} fill="currentColor" shapeRendering="crispEdges" />
    </svg>
  );
}

interface LoginCardsProps {
  groupName: string;
  classCode: string;
  cards: readonly MemberCard[];
}

/** One login card per member: QR code, class code, nickname and picture password. */
export function LoginCardSheet({ groupName, classCode, cards }: LoginCardsProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const url = joinUrl(classCode);
  return (
    <div className="edu-cards-sheet">
      {cards.map((card) => (
        <div key={card.memberId} className="edu-login-card">
          <QrCode text={url} />
          <div className="edu-login-card-text">
            <span className="edu-login-card-site">
              {groupName} · {window.location.host}
            </span>
            <span className="edu-login-card-code">{formatClassCode(classCode)}</span>
            <strong>{card.nickname}</strong>
            <div className="edu-login-card-pictures">
              {card.pictures.map((picture, i) => (
                <img
                  key={i}
                  src={PICTURE_URLS[picture]}
                  alt={t(`PICTURE_${picture}`, undefined, locale)}
                />
              ))}
            </div>
            <span className="edu-login-card-credit">{t('CARDS_CREDIT', undefined, locale)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** New cards on screen, with a copy only the printer sees. */
export function CardsDialog(
  props: LoginCardsProps & { missing: readonly string[]; onClose: () => void },
): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const { onClose, missing, ...sheet } = props;
  return createPortal(
    <>
      <div className="edu-modal-backdrop" onClick={onClose}>
        <div className="edu-modal edu-cards-dialog" onClick={(e) => e.stopPropagation()}>
          <div className="edu-modal-header">
            <span>{t('CARDS_TITLE', { count: sheet.cards.length }, locale)}</span>
          </div>
          <div className="edu-modal-body">
            {missing.length > 0 && (
              <div className="edu-modal-warning">
                <Icon name="statusWarning" />
                <p>{t('CARDS_MISSING', { names: missing.join(', ') }, locale)}</p>
              </div>
            )}
            <LoginCardSheet {...sheet} />
          </div>
          <div className="edu-modal-footer">
            <button type="button" className="edu-modal-btn" onClick={onClose}>
              {t('BUTTON_CLOSE', undefined, locale)}
            </button>
            <button type="button" className="edu-modal-btn primary" onClick={() => window.print()}>
              <Icon name="print" />
              {t('CARDS_PRINT', undefined, locale)}
            </button>
          </div>
        </div>
      </div>
      <div className="edu-cards-print">
        <LoginCardSheet {...sheet} />
      </div>
    </>,
    document.body,
  );
}
