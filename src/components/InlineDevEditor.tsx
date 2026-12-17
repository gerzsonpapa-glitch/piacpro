import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Save, X } from 'lucide-react';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import { useNotification } from '../contexts/NotificationContext';
import {
  getConfigValueByEditKey,
  setConfigValueByEditKey,
} from '../lib/piacEdit';

/**
 * Csak olyan mező szerkeszthető helyben, amelyet a jelenlegi élő
 * felület valóban megjelenít. A régi főoldal-/negyed-/oldalháttér-
 * kulcsokat szándékosan figyelmen kívül hagyjuk, különben a mentés
 * sikeresnek látszana, miközben a látogató semmit sem látna belőle.
 */
const LIVE_EDIT_FIELDS: Record<string, { label: string; type: 'text' | 'textarea'; hint: string }> = {
  'announcement.text': {
    label: 'Bejelentő sáv szövege',
    type: 'text',
    hint: 'Üresen hagyva a bejelentő sáv nem jelenik meg, akkor sem, ha be van kapcsolva.',
  },
  'footer.tagline': {
    label: 'Lábléc bemutatkozó szövege',
    type: 'textarea',
    hint: 'A láblécben minden oldalon megjelenik.',
  },
};

export default function InlineDevEditor() {
  const {
    devModeActive,
    persistedConfig,
    setDevPreviewConfig,
    saveConfig,
  } = useSiteCustomization();
  const { showToast } = useNotification();
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const close = useCallback(() => {
    setDevPreviewConfig(null);
    document
      .querySelectorAll('.piac-editable-selected')
      .forEach((node) => node.classList.remove('piac-editable-selected'));
    setActiveKey(null);
    setDraft('');
    setSaveError('');
  }, [setDevPreviewConfig]);

  useEffect(() => {
    if (!devModeActive) {
      close();
      document.body.classList.remove('piac-dev-edit-active');
      return;
    }
    document.body.classList.add('piac-dev-edit-active');

    function onClick(event: MouseEvent) {
      const target = event.target as HTMLElement;
      if (target.closest('.piac-inline-editor, .piac-dev-top-bar')) return;
      if (target.closest('input, textarea, select, option, [contenteditable="true"]')) return;
      const element = target.closest('[data-piac-edit]') as HTMLElement | null;
      if (!element) return;
      const key = element.getAttribute('data-piac-edit');
      if (!key || !LIVE_EDIT_FIELDS[key]) return;
      event.preventDefault();
      event.stopPropagation();
      document
        .querySelectorAll('.piac-editable-selected')
        .forEach((node) => node.classList.remove('piac-editable-selected'));
      element.classList.add('piac-editable-selected');
      setDraft(getConfigValueByEditKey(persistedConfig, key));
      setSaveError('');
      setActiveKey(key);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') close();
    }

    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove('piac-dev-edit-active');
    };
  }, [close, devModeActive, persistedConfig]);

  useEffect(() => {
    if (!devModeActive || !activeKey) {
      setDevPreviewConfig(null);
      return;
    }
    setDevPreviewConfig(setConfigValueByEditKey(persistedConfig, activeKey, draft));
  }, [activeKey, devModeActive, draft, persistedConfig, setDevPreviewConfig]);

  async function handleSave() {
    if (!activeKey) return;
    if (activeKey === 'footer.tagline' && !draft.trim()) {
      const message = 'A lábléc szövege nem lehet üres.';
      setSaveError(message);
      showToast('error', 'Mentés sikertelen', message);
      return;
    }
    setSaving(true);
    setSaveError('');
    const next = setConfigValueByEditKey(persistedConfig, activeKey, draft);
    const { error, usedLocalFallback } = await saveConfig(next);
    setSaving(false);
    if (error) {
      setSaveError(error);
      showToast('error', 'Mentés sikertelen', error);
      return;
    }
    if (usedLocalFallback) {
      showToast(
        'info',
        'Csak helyben mentve',
        'Az adatbázis-mentés nem sikerült, ezért a változást a látogatók nem látják.',
        12000,
      );
    } else {
      showToast('success', 'Mentve', 'A változás az élő oldalon is megjelent.');
    }
    close();
  }

  if (!devModeActive || !activeKey) return null;
  const field = LIVE_EDIT_FIELDS[activeKey];
  if (!field) return null;

  return createPortal(
    <div className="piac-inline-editor pointer-events-none fixed right-3 top-24 z-[9985] w-[min(100vw-1.5rem,22rem)] sm:right-4 sm:top-[7.5rem]">
      <div
        role="dialog"
        aria-label={field.label}
        className="pointer-events-auto w-full space-y-3 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="font-serif text-sm font-bold text-[#211d1a]">{field.label}</p>
          <button
            type="button"
            onClick={close}
            aria-label="Szerkesztő bezárása"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#6b5f52] hover:bg-[#f7f1e7] hover:text-[#7a1f2b]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {field.type === 'textarea' ? (
          <textarea
            aria-label={field.label}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={4}
            className="w-full resize-none rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-3 py-2 text-sm text-[#211d1a] focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]/35"
          />
        ) : (
          <input
            aria-label={field.label}
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="w-full rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-3 py-2 text-sm text-[#211d1a] focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]/35"
          />
        )}

        <p className="text-[11px] leading-relaxed text-[#6b5f52]">
          {field.hint} Az előnézet azonnal látszik; élővé a mentés teszi.
        </p>
        {saveError && (
          <p role="alert" className="rounded-xl border border-[#7a1f2b]/35 bg-[#f7f1e7] px-3 py-2 text-xs font-semibold text-[#7a1f2b]">
            {saveError}
          </p>
        )}

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#7a1f2b] py-2.5 text-sm font-bold text-white disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Mentés…' : 'Mentés az élő oldalra'}
        </button>
      </div>
    </div>,
    document.body,
  );
}
