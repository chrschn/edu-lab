import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import { getVisiblePlatforms } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import { useLabStore } from '../store/use_lab_store.js';
import { SiteFooter } from './site_footer.js';
import './catalog_view.css';

interface CatalogViewProps {
  icon: IconName;
  titleKey: MessageKey;
  leadKey: MessageKey;
  emptyKey: MessageKey;
}

/** A page listing programs to open, with filters by title and robot; empty until there is content. */
function CatalogView({ icon, titleKey, leadKey, emptyKey }: CatalogViewProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [title, setTitle] = useState('');
  // Null for all robots.
  const [robot, setRobot] = useState<RobotId | null>(null);
  const platforms = getVisiblePlatforms();

  return (
    <div className="edu-catalog">
      <header className="edu-catalog-header">
        <h1>
          <Icon name={icon} />
          {t(titleKey, undefined, locale)}
        </h1>
        <p>{t(leadKey, undefined, locale)}</p>
      </header>

      <div className="edu-catalog-filters">
        <label className="edu-catalog-search">
          <Icon name="search" />
          <input
            type="search"
            value={title}
            placeholder={t('CATALOG_SEARCH_TITLE', undefined, locale)}
            aria-label={t('CATALOG_SEARCH_TITLE', undefined, locale)}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <select
          className="edu-catalog-robot"
          value={robot ?? ''}
          aria-label={t('CATALOG_ROBOT_FILTER', undefined, locale)}
          onChange={(e) => setRobot(platforms.find((p) => p.id === e.target.value)?.id ?? null)}
        >
          <option value="">{t('CATALOG_ALL_ROBOTS', undefined, locale)}</option>
          {platforms.map((p) => (
            <option key={p.id} value={p.id}>
              {p.displayName}
            </option>
          ))}
        </select>
      </div>

      <div className="edu-catalog-empty">
        <Icon name={icon} />
        <p>{t(emptyKey, undefined, locale)}</p>
      </div>
      <SiteFooter />
    </div>
  );
}

/** The tutorials, in their own view. */
export function TutorialsView(): ReactElement {
  return (
    <CatalogView
      icon="tutorials"
      titleKey="MENU_TUTORIALS"
      leadKey="TUTORIALS_LEAD"
      emptyKey="TUTORIALS_EMPTY"
    />
  );
}

/** The programs that users have published, in their own view. */
export function GalleryView(): ReactElement {
  return (
    <CatalogView
      icon="gallery"
      titleKey="MENU_GALLERY"
      leadKey="GALLERY_LEAD"
      emptyKey="GALLERY_EMPTY"
    />
  );
}
